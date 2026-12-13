from typing import Literal, Optional
from pydantic import BaseModel, Field


class AnalyzeRepoRequest(BaseModel):
    repo_url: str = Field(..., examples=["https://github.com/tiangolo/fastapi"])
    force_reindex: bool = False


class IssueSummary(BaseModel):
    number: int
    title: str
    body: str = ""
    labels: list[str] = Field(default_factory=list)
    html_url: str


class CommunitySummary(BaseModel):
    id: str
    name: str
    node_count: int
    sample_files: list[str] = Field(default_factory=list)


class AnalyzeRepoResponse(BaseModel):
    repo_id: str
    repo_name: str
    repo_url: str
    cached: bool
    node_count: int
    edge_count: int
    extracted_edge_count: int
    inferred_edge_count: int
    god_nodes: list[str] = Field(default_factory=list)
    communities: list[CommunitySummary] = Field(default_factory=list)
    issues: list[IssueSummary] = Field(default_factory=list)


class TraceIssueRequest(BaseModel):
    repo_id: str
    issue_number: int
    max_hops: int = Field(default=2, ge=1, le=4)


class GraphNodeDTO(BaseModel):
    id: str
    label: str
    file_path: str
    node_type: str = "symbol"
    role: Literal["entry", "modify", "impact", "context"] = "context"
    hop: int = 0
    degree: int = 0
    line_start: Optional[int] = None
    line_end: Optional[int] = None
    snippet: Optional[str] = None


class GraphEdgeDTO(BaseModel):
    id: str
    source: str
    target: str
    relation: str = "relates_to"
    evidence_type: str = "EXTRACTED"


class RoadmapStep(BaseModel):
    order: int
    title: str
    file_path: str
    symbol: Optional[str] = None
    action: str
    rationale: str


class PlainLLMComparison(BaseModel):
    predicted_files: list[str] = Field(default_factory=list)
    verified_existing_files: list[str] = Field(default_factory=list)
    hallucinated_files: list[str] = Field(default_factory=list)
    missed_graph_files: list[str] = Field(default_factory=list)
    ground_truth_score: int = 0
    reasoning_summary: str = ""
    roadmap_source: Literal["llm", "deterministic_fallback"] = "deterministic_fallback"
    baseline_source: Literal["llm", "heuristic_fallback"] = "heuristic_fallback"


class BlastRadiusMetrics(BaseModel):
    difficulty: Literal["Low", "Medium", "High"]
    total_impacted_nodes: int
    files_touched: int
    extracted_edge_ratio: float


class TraceIssueResponse(BaseModel):
    repo_id: str
    issue: IssueSummary
    matched_keywords: list[str] = Field(default_factory=list)
    blast_radius: BlastRadiusMetrics
    nodes: list[GraphNodeDTO] = Field(default_factory=list)
    edges: list[GraphEdgeDTO] = Field(default_factory=list)
    root_cause_files: list[str] = Field(default_factory=list)
    files_to_modify: list[str] = Field(default_factory=list)
    dependent_files_to_test: list[str] = Field(default_factory=list)
    roadmap: list[RoadmapStep] = Field(default_factory=list)
    plain_llm_comparison: PlainLLMComparison


class ImpactRequest(BaseModel):
    repo_id: str
    target: str = Field(..., description="File path, symbol label, or exact node ID")
    connect_to: Optional[str] = Field(
        default=None,
        description="Optional second file, symbol label, or node ID to compute shortest path",
    )
    max_hops: int = Field(default=2, ge=1, le=4)


class ImpactGraphNodeDTO(BaseModel):
    id: str
    label: str
    file_path: str
    node_type: str = "symbol"
    role: Literal["target", "upstream", "downstream", "path"] = "downstream"
    hop: int = 0
    degree: int = 0
    community: Optional[str] = None
    line_start: Optional[int] = None
    line_end: Optional[int] = None
    snippet: Optional[str] = None


class ImpactGraphEdgeDTO(BaseModel):
    id: str
    source: str
    target: str
    relation: str = "relates_to"
    evidence_type: str = "EXTRACTED"
    on_shortest_path: bool = False


class ImpactResponse(BaseModel):
    repo_id: str
    target_node: ImpactGraphNodeDTO
    is_god_node: bool = False
    blast_radius: BlastRadiusMetrics
    communities_touched: list[str] = Field(default_factory=list)
    direct_dependents: list[str] = Field(default_factory=list)
    transitive_dependents: list[str] = Field(default_factory=list)
    upstream_dependencies: list[str] = Field(default_factory=list)
    suggested_test_files: list[str] = Field(default_factory=list)
    shortest_path_node_ids: list[str] = Field(default_factory=list)
    nodes: list[ImpactGraphNodeDTO] = Field(default_factory=list)
    edges: list[ImpactGraphEdgeDTO] = Field(default_factory=list)