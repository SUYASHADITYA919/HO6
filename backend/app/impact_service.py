from collections import deque
import json
from pathlib import Path
from typing import Optional

from app.config import settings
from app.models import (
    BlastRadiusMetrics,
    ImpactGraphEdgeDTO,
    ImpactGraphNodeDTO,
    ImpactResponse,
)


def _resolve_cache_dir(cache_dir: Optional[Path] = None) -> Path:
    if cache_dir is not None:
        return Path(cache_dir)

    for attr in ("CACHE_DIR", "cache_dir", "CACHE_PATH", "cache_path"):
        val = getattr(settings, attr, None)
        if val:
            return Path(val)

    for storage_attr in ("STORAGE_DIR", "storage_dir"):
        sval = getattr(settings, storage_attr, None)
        if sval:
            return Path(sval) / "cache"

    return Path(__file__).resolve().parent.parent / "storage" / "cache"


def _resolve_repo_dir(repo_id: str) -> Optional[Path]:
    for attr in ("REPOS_DIR", "repos_dir"):
        val = getattr(settings, attr, None)
        if val:
            candidate = Path(val) / repo_id
            if candidate.exists():
                return candidate

    for storage_attr in ("STORAGE_DIR", "storage_dir"):
        sval = getattr(settings, storage_attr, None)
        if sval:
            candidate = Path(sval) / "repos" / repo_id
            if candidate.exists():
                return candidate

    fallback = Path(__file__).resolve().parent.parent / "storage" / "repos" / repo_id
    return fallback if fallback.exists() else None


def _read_snippet(
    repo_dir: Optional[Path],
    file_path: str,
    line_start: Optional[int],
    line_end: Optional[int],
    context_lines: int = 12,
) -> Optional[str]:
    if not repo_dir or not file_path or line_start is None:
        return None

    target_file = repo_dir / file_path
    if not target_file.exists() or not target_file.is_file():
        return None

    try:
        lines = target_file.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return None

    start_idx = max(0, int(line_start) - 1)
    if line_end is not None:
        end_idx = min(len(lines), int(line_end))
    else:
        end_idx = min(len(lines), start_idx + context_lines)

    if start_idx >= len(lines):
        return None

    return "\n".join(f"{i + 1:4d} | {lines[i]}" for i in range(start_idx, end_idx))


def _load_snapshot(repo_id: str, cache_dir: Optional[Path] = None) -> dict:
    base_cache = _resolve_cache_dir(cache_dir)
    snapshot_path = base_cache / repo_id / "graph_snapshot.json"
    if not snapshot_path.exists():
        raise FileNotFoundError(
            f"Cached graph not found for repo_id '{repo_id}' at '{snapshot_path}'. Run POST /api/analyze-repo first."
        )
    with snapshot_path.open("r", encoding="utf-8") as f:
        return json.load(f)


def _normalize_nodes_edges(snapshot: dict) -> tuple[dict[str, dict], list[dict]]:
    raw_nodes = snapshot.get("nodes", {})
    if isinstance(raw_nodes, dict):
        nodes_by_id = {
            str(nid): {"id": str(nid), **(ndata if isinstance(ndata, dict) else {})}
            for nid, ndata in raw_nodes.items()
        }
    elif isinstance(raw_nodes, list):
        nodes_by_id = {
            str(n["id"]): {**n, "id": str(n["id"])}
            for n in raw_nodes
            if isinstance(n, dict) and n.get("id") is not None
        }
    else:
        nodes_by_id = {}

    raw_edges = snapshot.get("edges", [])
    edges = [e for e in raw_edges if isinstance(e, dict)] if isinstance(raw_edges, list) else []
    return nodes_by_id, edges


def _resolve_node(nodes_by_id: dict[str, dict], query: str) -> Optional[dict]:
    q = query.strip().lower()
    if not q:
        return None

    for nid, n in nodes_by_id.items():
        if nid.lower() == q:
            return n

    for n in nodes_by_id.values():
        label = str(n.get("label", "")).lower()
        fpath = str(n.get("file_path", "")).lower()
        if label == q or fpath == q:
            return n

    candidates: list[tuple[int, int, dict]] = []
    for n in nodes_by_id.values():
        label = str(n.get("label", "")).lower()
        fpath = str(n.get("file_path", "")).lower()
        if q in label or q in fpath:
            is_test = "test" in fpath
            deg = int(n.get("degree", 0) or 0)
            candidates.append((1 if is_test else 0, -deg, n))

    if not candidates:
        return None

    candidates.sort(key=lambda item: (item[0], item[1]))
    return candidates[0][2]


def _shortest_path(
    start_id: str,
    goal_id: str,
    adj_undirected: dict[str, list[str]],
) -> list[str]:
    if start_id == goal_id:
        return [start_id]

    queue = deque([(start_id, [start_id])])
    visited = {start_id}

    while queue:
        curr, path = queue.popleft()
        for nxt in adj_undirected.get(curr, []):
            if nxt in visited:
                continue
            next_path = path + [nxt]
            if nxt == goal_id:
                return next_path
            visited.add(nxt)
            queue.append((nxt, next_path))

    return []


def _compute_blast_radius(
    nodes: list[ImpactGraphNodeDTO],
    edges: list[ImpactGraphEdgeDTO],
) -> BlastRadiusMetrics:
    total_nodes = len(nodes)
    files = {n.file_path for n in nodes if n.file_path}
    files_touched = len(files)

    if edges:
        extracted_count = sum(
            1 for e in edges if (e.evidence_type or "").upper() == "EXTRACTED"
        )
        extracted_ratio = round(extracted_count / len(edges), 4)
    else:
        extracted_ratio = 1.0

    if total_nodes >= 25 or files_touched >= 6:
        difficulty = "High"
    elif total_nodes >= 10 or files_touched >= 3:
        difficulty = "Medium"
    else:
        difficulty = "Low"

    return BlastRadiusMetrics(
        difficulty=difficulty,
        total_impacted_nodes=total_nodes,
        files_touched=files_touched,
        extracted_edge_ratio=extracted_ratio,
    )


def analyze_impact(
    repo_id: str,
    target: str,
    connect_to: Optional[str] = None,
    max_hops: int = 2,
    cache_dir: Optional[Path] = None,
) -> ImpactResponse:
    snapshot = _load_snapshot(repo_id=repo_id, cache_dir=cache_dir)
    nodes_by_id, edges = _normalize_nodes_edges(snapshot)
    repo_dir = _resolve_repo_dir(repo_id)

    target_raw = _resolve_node(nodes_by_id, target)
    if not target_raw:
        raise ValueError(f"Could not match target '{target}' in graph for repo '{repo_id}'.")

    target_id = str(target_raw["id"])

    outgoing: dict[str, list[str]] = {nid: [] for nid in nodes_by_id}
    incoming: dict[str, list[str]] = {nid: [] for nid in nodes_by_id}
    undirected: dict[str, list[str]] = {nid: [] for nid in nodes_by_id}

    for edge in edges:
        src = str(edge.get("source", ""))
        dst = str(edge.get("target", ""))
        if src in nodes_by_id and dst in nodes_by_id:
            outgoing[src].append(dst)
            incoming[dst].append(src)
            undirected[src].append(dst)
            undirected[dst].append(src)

    hop_map: dict[str, int] = {target_id: 0}
    role_map: dict[str, str] = {target_id: "target"}

    # Downstream traversal (nodes pointing into target)
    queue = deque([(target_id, 0)])
    while queue:
        curr, hop = queue.popleft()
        if hop >= max_hops:
            continue
        for caller_id in incoming.get(curr, []):
            if caller_id not in hop_map:
                hop_map[caller_id] = hop + 1
                role_map[caller_id] = "downstream"
                queue.append((caller_id, hop + 1))

    # 1-hop upstream dependencies (nodes target points to)
    upstream_ids: list[str] = []
    for dep_id in outgoing.get(target_id, []):
        if dep_id not in upstream_ids:
            upstream_ids.append(dep_id)
        if dep_id not in hop_map:
            hop_map[dep_id] = 1
            role_map[dep_id] = "upstream"

    # Optional shortest path between target and connect_to
    path_ids: list[str] = []
    if connect_to:
        goal_raw = _resolve_node(nodes_by_id, connect_to)
        if goal_raw:
            goal_id = str(goal_raw["id"])
            path_ids = _shortest_path(target_id, goal_id, undirected)
            for idx, pid in enumerate(path_ids):
                if pid not in hop_map:
                    hop_map[pid] = idx
                if pid != target_id:
                    role_map[pid] = "path"

    path_edges: set[tuple[str, str]] = set()
    for i in range(len(path_ids) - 1):
        a, b = path_ids[i], path_ids[i + 1]
        path_edges.add((a, b))
        path_edges.add((b, a))

    included_ids = set(hop_map.keys())

    def to_node_dto(nid: str) -> ImpactGraphNodeDTO:
        raw = nodes_by_id[nid]
        deg = raw.get("degree")
        computed_deg = int(deg) if deg is not None else len(set(undirected.get(nid, [])))
        community_val = raw.get("community")
        fpath = str(raw.get("file_path") or "")
        line_start = raw.get("line_start")
        line_end = raw.get("line_end")
        snippet = raw.get("snippet") or _read_snippet(
            repo_dir=repo_dir,
            file_path=fpath,
            line_start=line_start,
            line_end=line_end,
        )
        return ImpactGraphNodeDTO(
            id=nid,
            label=str(raw.get("label") or nid),
            file_path=fpath,
            node_type=str(raw.get("node_type") or raw.get("type") or "symbol"),
            role=role_map.get(nid, "downstream"),
            hop=hop_map.get(nid, 0),
            degree=computed_deg,
            community=str(community_val) if community_val is not None else None,
            line_start=line_start,
            line_end=line_end,
            snippet=snippet,
        )

    out_nodes = [to_node_dto(nid) for nid in included_ids]
    out_edges: list[ImpactGraphEdgeDTO] = []
    seen_edge_ids: set[str] = set()

    for idx, edge in enumerate(edges):
        src = str(edge.get("source", ""))
        dst = str(edge.get("target", ""))
        if src in included_ids and dst in included_ids:
            eid = str(edge.get("id") or f"edge_{idx}")
            if eid in seen_edge_ids:
                continue
            seen_edge_ids.add(eid)
            out_edges.append(
                ImpactGraphEdgeDTO(
                    id=eid,
                    source=src,
                    target=dst,
                    relation=str(edge.get("relation") or edge.get("type") or "relates_to"),
                    evidence_type=str(edge.get("evidence_type") or "EXTRACTED"),
                    on_shortest_path=(src, dst) in path_edges,
                )
            )

    direct_dependents = sorted(
        {
            nodes_by_id[nid].get("file_path") or nodes_by_id[nid].get("label") or nid
            for nid, h in hop_map.items()
            if h == 1 and role_map.get(nid) == "downstream"
        }
    )
    transitive_dependents = sorted(
        {
            nodes_by_id[nid].get("file_path") or nodes_by_id[nid].get("label") or nid
            for nid, h in hop_map.items()
            if h > 1 and role_map.get(nid) == "downstream"
        }
    )
    upstream_dependencies = sorted(
        {
            nodes_by_id[nid].get("file_path") or nodes_by_id[nid].get("label") or nid
            for nid in upstream_ids
        }
    )
    suggested_test_files = sorted(
        {
            str(nodes_by_id[nid].get("file_path"))
            for nid in included_ids
            if "test" in str(nodes_by_id[nid].get("file_path") or "").lower()
        }
    )
    communities_touched = sorted(
        {
            str(nodes_by_id[nid]["community"])
            for nid in included_ids
            if nodes_by_id[nid].get("community")
        }
    )

    target_dto = to_node_dto(target_id)
    blast_radius = _compute_blast_radius(out_nodes, out_edges)

    return ImpactResponse(
        repo_id=repo_id,
        target_node=target_dto,
        is_god_node=target_dto.degree >= 15,
        blast_radius=blast_radius,
        communities_touched=communities_touched,
        direct_dependents=direct_dependents,
        transitive_dependents=transitive_dependents,
        upstream_dependencies=upstream_dependencies,
        suggested_test_files=suggested_test_files,
        shortest_path_node_ids=path_ids,
        nodes=out_nodes,
        edges=out_edges,
    )