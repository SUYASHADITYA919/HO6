import json
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.config import settings
from app.github_service import (
    clone_repository,
    fetch_open_issues,
    fetch_single_issue,
    parse_github_url,
)
from app.graphify_service import build_or_load_graph
from app.impact_service import analyze_impact
from app.models import (
    AnalyzeRepoRequest,
    AnalyzeRepoResponse,
    ImpactRequest,
    ImpactResponse,
    TraceIssueRequest,
    TraceIssueResponse,
)
from app.roadmap_service import generate_grounded_roadmap_and_comparison
from app.tracer_service import trace_issue_subgraph

router = APIRouter()


class NodeStatusUpdate(BaseModel):
    status: Literal["pending", "in_progress", "fixed"]


@router.get("/health")
def health_check():
    return {
        "status": "ok",
        "github_token_configured": bool(getattr(settings, "github_token", None)),
        "llm_configured": bool(getattr(settings, "llm_api_key", None)),
    }


@router.post("/analyze-repo", response_model=AnalyzeRepoResponse)
async def post_analyze_repo(payload: AnalyzeRepoRequest):
    try:
        owner, repo, repo_id = parse_github_url(payload.repo_url)
        canonical_url = f"https://github.com/{owner}/{repo}"
        repo_path = clone_repository(
            canonical_url=canonical_url,
            repo_id=repo_id,
            force=payload.force_reindex,
        )
        snapshot = build_or_load_graph(
            repo_id=repo_id,
            repo_url=canonical_url,
            repo_name=f"{owner}/{repo}",
            repo_path=repo_path,
            force_reindex=payload.force_reindex,
        )
        try:
            issues = await fetch_open_issues(owner=owner, repo=repo)
        except Exception:
            issues = []

        return AnalyzeRepoResponse(
            repo_id=snapshot["repo_id"],
            repo_name=snapshot["repo_name"],
            repo_url=snapshot["repo_url"],
            cached=snapshot["cached"],
            node_count=snapshot["node_count"],
            edge_count=snapshot["edge_count"],
            extracted_edge_count=snapshot["extracted_edge_count"],
            inferred_edge_count=snapshot["inferred_edge_count"],
            god_nodes=snapshot.get("god_nodes", []),
            communities=snapshot.get("communities", []),
            issues=issues,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post("/trace-issue", response_model=TraceIssueResponse)
async def post_trace_issue(payload: TraceIssueRequest):
    try:
        snapshot_path = settings.cache_dir / payload.repo_id / "graph_snapshot.json"
        if not snapshot_path.exists():
            raise FileNotFoundError(
                f"Cached graph not found for '{payload.repo_id}'. Index the repository first."
            )

        snapshot = json.loads(snapshot_path.read_text(encoding="utf-8"))
        owner, repo, _ = parse_github_url(snapshot["repo_url"])
        repo_path = settings.repos_dir / payload.repo_id
        if not repo_path.exists():
            repo_path = clone_repository(
                canonical_url=snapshot["repo_url"],
                repo_id=payload.repo_id,
            )

        issue = await fetch_single_issue(
            owner=owner,
            repo=repo,
            issue_number=payload.issue_number,
        )
        keywords, sub_nodes, sub_edges, blast_radius = trace_issue_subgraph(
            snapshot=snapshot,
            repo_path=repo_path,
            issue=issue,
            max_hops=payload.max_hops,
        )
        (
            root_files,
            mod_files,
            test_files,
            roadmap_steps,
            comparison,
        ) = await generate_grounded_roadmap_and_comparison(
            issue=issue,
            nodes=sub_nodes,
            edges=sub_edges,
            all_repo_files=snapshot.get("all_files", []),
        )

        return TraceIssueResponse(
            repo_id=payload.repo_id,
            issue=issue,
            matched_keywords=keywords,
            blast_radius=blast_radius,
            nodes=sub_nodes,
            edges=sub_edges,
            root_cause_files=root_files,
            files_to_modify=mod_files,
            dependent_files_to_test=test_files,
            roadmap=roadmap_steps,
            plain_llm_comparison=comparison,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post("/analyze-impact", response_model=ImpactResponse)
def post_analyze_impact(payload: ImpactRequest):
    try:
        return analyze_impact(
            repo_id=payload.repo_id,
            target=payload.target,
            connect_to=payload.connect_to,
            max_hops=payload.max_hops,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.put("/repos/{repo_id}/nodes/{node_id:path}")
def put_update_node_status(repo_id: str, node_id: str, payload: NodeStatusUpdate):
    snapshot_path = settings.cache_dir / repo_id / "graph_snapshot.json"
    if not snapshot_path.exists():
        raise HTTPException(status_code=404, detail=f"Snapshot not found for repo '{repo_id}'")

    snapshot = json.loads(snapshot_path.read_text(encoding="utf-8"))
    snapshot.setdefault("node_statuses", {})[node_id] = payload.status

    for node in snapshot.get("nodes", []):
        if str(node.get("id")) == node_id:
            node["status"] = payload.status
            break

    snapshot_path.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
    return {"repo_id": repo_id, "node_id": node_id, "status": payload.status}

@router.get("/repos/{repo_id}/statuses")
def get_repo_node_statuses(repo_id: str):
    snapshot_path = settings.cache_dir / repo_id / "graph_snapshot.json"
    if not snapshot_path.exists():
        return {"repo_id": repo_id, "node_statuses": {}}
    snapshot = json.loads(snapshot_path.read_text(encoding="utf-8"))
    return {
        "repo_id": repo_id,
        "node_statuses": snapshot.get("node_statuses", {}),
    }