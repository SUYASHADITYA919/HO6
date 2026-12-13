import json
import shutil
import subprocess
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from app.config import settings
from app.github_service import list_repo_files
from app.models import CommunitySummary


def normalize_github_repo_url(raw_url: str) -> tuple[str, str, str]:
    """
    Normalize a GitHub repository URL into:
    (canonical_url, repo_id, repo_name)
    Strips query parameters (?utm_source=...), fragments (#...), trailing slashes, and .git.
    """
    cleaned = (raw_url or "").strip()
    if not cleaned:
        raise ValueError("Repository URL cannot be empty.")

    if not cleaned.startswith(("http://", "https://")):
        cleaned = f"https://{cleaned}"

    parsed = urlparse(cleaned)
    host = parsed.netloc.lower()
    if host.startswith("www."):
        host = host[4:]

    if host != "github.com":
        raise ValueError(f"Only github.com repository URLs are supported, got: '{raw_url}'")

    parts = [p for p in parsed.path.strip("/").split("/") if p]
    if len(parts) < 2:
        raise ValueError(f"Invalid GitHub repository URL: '{raw_url}'")

    owner = parts[0]
    repo = parts[1].removesuffix(".git")
    if not owner or not repo:
        raise ValueError(f"Invalid GitHub repository owner/name in URL: '{raw_url}'")

    canonical_url = f"https://github.com/{owner}/{repo}"
    repo_id = f"{owner}__{repo}"
    repo_name = f"{owner}/{repo}"
    return canonical_url, repo_id, repo_name


def _cache_file(repo_id: str) -> Path:
    folder = settings.cache_dir / repo_id
    folder.mkdir(parents=True, exist_ok=True)
    return folder / "graph_snapshot.json"


def _find_graph_json(repo_path: Path) -> Path | None:
    candidates = [
        repo_path / "graphify-out" / "graph.json",
        repo_path / "graph.json",
    ]
    for c in candidates:
        if c.exists():
            return c
    matches = list(repo_path.rglob("graph.json"))
    return matches[0] if matches else None


def _run_graphify_cli(repo_path: Path) -> Path | None:
    cmd_bin = shutil.which(settings.graphify_cmd)
    if not cmd_bin:
        return None

    # Try standard non-interactive Graphify build/update invocations
    attempts = [
        [cmd_bin, str(repo_path)],
        [cmd_bin, "build", str(repo_path)],
        [cmd_bin, "index", str(repo_path)],
    ]
    for cmd in attempts:
        try:
            res = subprocess.run(
                cmd,
                cwd=str(repo_path),
                capture_output=True,
                text=True,
                timeout=240,
            )
            graph_file = _find_graph_json(repo_path)
            if res.returncode == 0 and graph_file:
                return graph_file
        except (subprocess.TimeoutExpired, OSError):
            continue
    return _find_graph_json(repo_path)


def _normalize_graph_payload(raw: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    raw_nodes = raw.get("nodes") or raw.get("entities") or []
    raw_links = raw.get("links") or raw.get("edges") or raw.get("relationships") or []

    nodes: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for idx, item in enumerate(raw_nodes):
        node_id = str(item.get("id") or item.get("node_id") or f"node_{idx}")
        if node_id in seen_ids:
            continue
        seen_ids.add(node_id)

        file_path = (
            item.get("file_path")
            or item.get("file")
            or item.get("path")
            or item.get("source_file")
            or ""
        )
        file_path = str(file_path).replace("\\", "/").lstrip("./")

        label = str(
            item.get("label")
            or item.get("name")
            or item.get("symbol")
            or Path(file_path).name
            or node_id
        )
        node_type = str(item.get("type") or item.get("kind") or "symbol")
        line_start = item.get("line_start") or item.get("lineno") or item.get("start_line")
        line_end = item.get("line_end") or item.get("end_lineno") or item.get("end_line")
        community = str(
            item.get("community")
            or item.get("cluster")
            or Path(file_path).parent.as_posix()
            or "root"
        )

        nodes.append(
            {
                "id": node_id,
                "label": label,
                "file_path": file_path,
                "node_type": node_type,
                "line_start": int(line_start) if isinstance(line_start, int) else None,
                "line_end": int(line_end) if isinstance(line_end, int) else None,
                "community": community,
            }
        )

    edges: list[dict[str, Any]] = []
    for idx, link in enumerate(raw_links):
        src = str(link.get("source") or link.get("from") or "")
        tgt = str(link.get("target") or link.get("to") or "")
        if not src or not tgt or src not in seen_ids or tgt not in seen_ids:
            continue
        relation = str(link.get("relation") or link.get("type") or link.get("label") or "relates_to")
        evidence = str(link.get("evidence") or link.get("confidence_type") or "EXTRACTED").upper()
        if evidence not in {"EXTRACTED", "INFERRED"}:
            evidence = "EXTRACTED"

        edges.append(
            {
                "id": str(link.get("id") or f"edge_{idx}"),
                "source": src,
                "target": tgt,
                "relation": relation,
                "evidence_type": evidence,
            }
        )

    return nodes, edges


def _build_ast_fallback_graph(repo_path: Path) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Lightweight structural fallback if graphify CLI is unavailable in local dev,
    ensuring the pipeline still indexes files & Python/JS import relationships.
    """
    import ast
    import re

    files = list_repo_files(repo_path, max_files=300)
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    file_to_id: dict[str, str] = {}

    for rel in files:
        nid = f"file:{rel}"
        file_to_id[rel] = nid
        nodes.append(
            {
                "id": nid,
                "label": Path(rel).name,
                "file_path": rel,
                "node_type": "file",
                "line_start": 1,
                "line_end": None,
                "community": Path(rel).parent.as_posix() or "root",
            }
        )

    edge_idx = 0
    for rel in files:
        full = repo_path / rel
        if rel.endswith(".py"):
            try:
                tree = ast.parse(full.read_text(encoding="utf-8", errors="ignore"))
            except SyntaxError:
                continue
            for node in ast.walk(tree):
                if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                    sym_id = f"sym:{rel}:{node.name}"
                    nodes.append(
                        {
                            "id": sym_id,
                            "label": node.name,
                            "file_path": rel,
                            "node_type": "class" if isinstance(node, ast.ClassDef) else "function",
                            "line_start": getattr(node, "lineno", None),
                            "line_end": getattr(node, "end_lineno", None),
                            "community": Path(rel).parent.as_posix() or "root",
                        }
                    )
                    edges.append(
                        {
                            "id": f"edge_{edge_idx}",
                            "source": file_to_id[rel],
                            "target": sym_id,
                            "relation": "DEFINES",
                            "evidence_type": "EXTRACTED",
                        }
                    )
                    edge_idx += 1
                elif isinstance(node, (ast.Import, ast.ImportFrom)):
                    mod = getattr(node, "module", None) or ""
                    mod_path = mod.replace(".", "/")
                    for candidate_rel, target_id in file_to_id.items():
                        if mod_path and candidate_rel.startswith(mod_path) and candidate_rel != rel:
                            edges.append(
                                {
                                    "id": f"edge_{edge_idx}",
                                    "source": file_to_id[rel],
                                    "target": target_id,
                                    "relation": "IMPORTS",
                                    "evidence_type": "EXTRACTED",
                                }
                            )
                            edge_idx += 1
        elif rel.endswith((".js", ".jsx", ".ts", ".tsx")):
            text = full.read_text(encoding="utf-8", errors="ignore")
            for imp in re.findall(r"""from\s+['"]([^'"]+)['"]""", text):
                if imp.startswith("."):
                    resolved = (Path(rel).parent / imp).as_posix()
                    for ext in ("", ".js", ".jsx", ".ts", ".tsx", "/index.js", "/index.tsx"):
                        cand = resolved + ext
                        if cand in file_to_id and cand != rel:
                            edges.append(
                                {
                                    "id": f"edge_{edge_idx}",
                                    "source": file_to_id[rel],
                                    "target": file_to_id[cand],
                                    "relation": "IMPORTS",
                                    "evidence_type": "EXTRACTED",
                                }
                            )
                            edge_idx += 1

    return nodes, edges


def build_or_load_graph(
    repo_id: str,
    repo_url: str,
    repo_name: str,
    repo_path: Path,
    force_reindex: bool = False,
) -> dict[str, Any]:
    canonical_url, normalized_repo_id, normalized_repo_name = normalize_github_repo_url(repo_url)
    effective_repo_id = repo_id or normalized_repo_id
    effective_repo_name = repo_name or normalized_repo_name

    cache_path = _cache_file(effective_repo_id)
    if cache_path.exists() and not force_reindex:
        snapshot = json.loads(cache_path.read_text(encoding="utf-8"))
        snapshot["cached"] = True
        snapshot["repo_url"] = canonical_url
        snapshot["repo_name"] = effective_repo_name
        return snapshot

    graph_json_path = _run_graphify_cli(repo_path)
    engine_used = "graphify"
    if graph_json_path and graph_json_path.exists():
        raw_graph = json.loads(graph_json_path.read_text(encoding="utf-8"))
        nodes, edges = _normalize_graph_payload(raw_graph)
    else:
        nodes, edges = _build_ast_fallback_graph(repo_path)
        engine_used = "ast_fallback"

    degree_counter: Counter[str] = Counter()
    for e in edges:
        degree_counter[e["source"]] += 1
        degree_counter[e["target"]] += 1

    for n in nodes:
        n["degree"] = degree_counter[n["id"]]

    god_nodes = [
        f"{n['label']} ({n['file_path']})" if n["file_path"] else n["label"]
        for n in sorted(nodes, key=lambda x: x["degree"], reverse=True)[:5]
    ]

    comm_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for n in nodes:
        comm_groups[n.get("community", "root")].append(n)

    communities = [
        CommunitySummary(
            id=f"comm_{idx}",
            name=comm_name,
            node_count=len(members),
            sample_files=sorted({m["file_path"] for m in members if m["file_path"]})[:4],
        ).model_dump()
        for idx, (comm_name, members) in enumerate(
            sorted(comm_groups.items(), key=lambda kv: len(kv[1]), reverse=True)[:8]
        )
    ]

    extracted_count = sum(1 for e in edges if e.get("evidence_type") == "EXTRACTED")
    inferred_count = len(edges) - extracted_count

    snapshot = {
        "repo_id": effective_repo_id,
        "repo_name": effective_repo_name,
        "repo_url": canonical_url,
        "engine": engine_used,
        "cached": False,
        "node_count": len(nodes),
        "edge_count": len(edges),
        "extracted_edge_count": extracted_count,
        "inferred_edge_count": inferred_count,
        "god_nodes": god_nodes,
        "communities": communities,
        "nodes": nodes,
        "edges": edges,
        "all_files": list_repo_files(repo_path, max_files=500),
    }
    cache_path.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
    return snapshot