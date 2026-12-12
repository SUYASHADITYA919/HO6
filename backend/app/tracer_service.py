import re
from collections import defaultdict, deque
from pathlib import Path
from typing import Any

from app.github_service import read_code_snippet
from app.models import BlastRadiusMetrics, GraphEdgeDTO, GraphNodeDTO, IssueSummary


STOPWORDS = {
    "the", "and", "for", "with", "when", "that", "this", "from", "into",
    "have", "does", "not", "error", "issue", "bug", "feature", "should",
    "would", "could", "using", "after", "before", "while", "where", "which",
}


def extract_issue_keywords(issue: IssueSummary) -> list[str]:
    text = f"{issue.title}\n{issue.body}"
    keywords: list[str] = []

    # 1. High-signal backticked code identifiers or paths
    backticked = re.findall(r"`([^`\n]{2,80})`", text)
    for token in backticked:
        cleaned = token.strip()
        if cleaned and cleaned not in keywords:
            keywords.append(cleaned)

    # 2. File paths or module-like identifiers
    paths = re.findall(r"[A-Za-z0-9_./-]+\.(?:py|js|jsx|ts|tsx|go|rs|java)", text)
    for p in paths:
        if p not in keywords:
            keywords.append(p)

    # 3. CamelCase / snake_case identifiers & meaningful words
    tokens = re.findall(r"[A-Za-z_][A-Za-z0-9_]{2,40}", text)
    for tok in tokens:
        low = tok.lower()
        if low in STOPWORDS:
            continue
        is_code_like = ("_" in tok) or any(c.isupper() for c in tok[1:])
        if (is_code_like or len(tok) >= 5) and tok not in keywords:
            keywords.append(tok)
        if len(keywords) >= 20:
            break

    return keywords


def trace_issue_subgraph(
    snapshot: dict[str, Any],
    repo_path: Path,
    issue: IssueSummary,
    max_hops: int = 2,
    max_nodes: int = 32,
) -> tuple[list[str], list[GraphNodeDTO], list[GraphEdgeDTO], BlastRadiusMetrics]:
    keywords = extract_issue_keywords(issue)
    lowered_kw = [k.lower() for k in keywords]

    all_nodes: list[dict[str, Any]] = snapshot.get("nodes", [])
    all_edges: list[dict[str, Any]] = snapshot.get("edges", [])
    node_map = {n["id"]: n for n in all_nodes}

    # Score candidate entry nodes
    scored: list[tuple[int, dict[str, Any]]] = []
    for node in all_nodes:
        label_l = node["label"].lower()
        path_l = node.get("file_path", "").lower()
        score = 0
        for kw in lowered_kw:
            if kw == label_l:
                score += 10
            elif kw in label_l:
                score += 5
            if kw in path_l:
                score += 4
        if score > 0:
            scored.append((score, node))

    scored.sort(key=lambda pair: (pair[0], pair[1].get("degree", 0)), reverse=True)
    entry_nodes = [n for _, n in scored[:4]]

    # Fallback to top god nodes if issue text has zero direct symbol overlap
    if not entry_nodes:
        entry_nodes = sorted(all_nodes, key=lambda n: n.get("degree", 0), reverse=True)[:3]

    entry_ids = {n["id"] for n in entry_nodes}

    # Build bidirectional adjacency for upstream callers & downstream dependencies
    adj: dict[str, list[tuple[str, dict[str, Any]]]] = defaultdict(list)
    for edge in all_edges:
        adj[edge["source"]].append((edge["target"], edge))
        adj[edge["target"]].append((edge["source"], edge))

    visited_hop: dict[str, int] = {nid: 0 for nid in entry_ids}
    queue: deque[tuple[str, int]] = deque((nid, 0) for nid in entry_ids)

    while queue and len(visited_hop) < max_nodes:
        curr_id, hop = queue.popleft()
        if hop >= max_hops:
            continue
        # Prioritize EXTRACTED edges first
        neighbors = sorted(
            adj.get(curr_id, []),
            key=lambda item: 0 if item[1].get("evidence_type") == "EXTRACTED" else 1,
        )
        for nxt_id, _ in neighbors:
            if nxt_id not in visited_hop:
                visited_hop[nxt_id] = hop + 1
                queue.append((nxt_id, hop + 1))
                if len(visited_hop) >= max_nodes:
                    break

    selected_ids = set(visited_hop.keys())
    sub_edges_raw = [
        e for e in all_edges if e["source"] in selected_ids and e["target"] in selected_ids
    ]

    sub_nodes: list[GraphNodeDTO] = []
    for nid, hop in sorted(visited_hop.items(), key=lambda kv: kv[1]):
        raw_n = node_map[nid]
        if nid in entry_ids:
            role = "entry"
        elif hop == 1:
            role = "modify"
        else:
            role = "impact"

        snippet = read_code_snippet(
            repo_path=repo_path,
            rel_path=raw_n.get("file_path", ""),
            line_start=raw_n.get("line_start"),
            line_end=raw_n.get("line_end"),
        )
        sub_nodes.append(
            GraphNodeDTO(
                id=raw_n["id"],
                label=raw_n["label"],
                file_path=raw_n.get("file_path", ""),
                node_type=raw_n.get("node_type", "symbol"),
                role=role,
                hop=hop,
                degree=raw_n.get("degree", 0),
                line_start=raw_n.get("line_start"),
                line_end=raw_n.get("line_end"),
                snippet=snippet,
            )
        )

    sub_edges = [
        GraphEdgeDTO(
            id=e["id"],
            source=e["source"],
            target=e["target"],
            relation=e.get("relation", "relates_to"),
            evidence_type=e.get("evidence_type", "EXTRACTED"),
        )
        for e in sub_edges_raw
    ]

    unique_files = {n.file_path for n in sub_nodes if n.file_path}
    extracted_sub = sum(1 for e in sub_edges if e.evidence_type == "EXTRACTED")
    ratio = round(extracted_sub / len(sub_edges), 2) if sub_edges else 1.0
    difficulty = "Low" if len(unique_files) <= 3 else ("Medium" if len(unique_files) <= 7 else "High")

    blast_radius = BlastRadiusMetrics(
        difficulty=difficulty,
        total_impacted_nodes=len(sub_nodes),
        files_touched=len(unique_files),
        extracted_edge_ratio=ratio,
    )
    return keywords, sub_nodes, sub_edges, blast_radius