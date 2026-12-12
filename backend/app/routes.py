from fastapi import APIRouter, HTTPException

from app.config import settings
from app.impact_service import analyze_impact
from app.models import (
    AnalyzeRepoRequest,
    AnalyzeRepoResponse,
    ImpactRequest,
    ImpactResponse,
    TraceIssueRequest,
    TraceIssueResponse,
)

router = APIRouter()


@router.get("/health")
def health_check():
    return {
        "status": "ok",
        "github_token_configured": bool(getattr(settings, "GITHUB_TOKEN", None)),
        "llm_configured": bool(getattr(settings, "LLM_API_KEY", None)),
    }


@router.post("/analyze-repo", response_model=AnalyzeRepoResponse)
def post_analyze_repo(payload: AnalyzeRepoRequest):
    from app.graphify_service import analyze_repository

    try:
        return analyze_repository(
            repo_url=payload.repo_url,
            force_reindex=payload.force_reindex,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post("/trace-issue", response_model=TraceIssueResponse)
def post_trace_issue(payload: TraceIssueRequest):
    from app.tracer_service import trace_issue_subgraph

    try:
        return trace_issue_subgraph(
            repo_id=payload.repo_id,
            issue_number=payload.issue_number,
            max_hops=payload.max_hops,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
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