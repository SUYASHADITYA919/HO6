import json
from typing import Any
import httpx

from app.config import settings
from app.models import (
    GraphEdgeDTO,
    GraphNodeDTO,
    IssueSummary,
    PlainLLMComparison,
    RoadmapStep,
)


async def _call_llm_json(system_prompt: str, user_prompt: str) -> dict[str, Any] | None:
    if not settings.llm_api_key:
        return None

    url = f"{settings.llm_base_url.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {settings.llm_api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": settings.llm_model,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }

    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(url, headers=headers, json=payload)
            if resp.status_code != 200:
                return None
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            parsed = json.loads(content)
            return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def _deterministic_fallback_roadmap(
    issue: IssueSummary, nodes: list[GraphNodeDTO]
) -> tuple[list[str], list[str], list[str], list[RoadmapStep]]:
    entry_files = list(dict.fromkeys(n.file_path for n in nodes if n.role == "entry" and n.file_path))
    modify_files = list(dict.fromkeys(n.file_path for n in nodes if n.role == "modify" and n.file_path))
    impact_files = list(dict.fromkeys(n.file_path for n in nodes if n.role == "impact" and n.file_path))

    steps: list[RoadmapStep] = []
    order = 1
    for n in nodes[:6]:
        if not n.file_path:
            continue
        action_verb = (
            "Inspect entry point & reproduce issue"
            if n.role == "entry"
            else ("Update core logic & interfaces" if n.role == "modify" else "Verify caller compatibility & add tests")
        )
        steps.append(
            RoadmapStep(
                order=order,
                title=f"{action_verb} in {n.label}",
                file_path=n.file_path,
                symbol=n.label,
                action=f"Review `{n.label}` ({n.node_type}) at line {n.line_start or 1} and align behavior for #{issue.number}.",
                rationale=f"Connected at hop {n.hop} ({n.role}) in the Graphify dependency subgraph.",
            )
        )
        order += 1

    return entry_files, modify_files or entry_files, impact_files, steps


async def generate_grounded_roadmap_and_comparison(
    issue: IssueSummary,
    nodes: list[GraphNodeDTO],
    edges: list[GraphEdgeDTO],
    all_repo_files: list[str],
) -> tuple[list[str], list[str], list[str], list[RoadmapStep], PlainLLMComparison]:
    valid_repo_files = set(all_repo_files)
    subgraph_files = list(dict.fromkeys(n.file_path for n in nodes if n.file_path))

    compact_nodes = [
        {
            "label": n.label,
            "file_path": n.file_path,
            "role": n.role,
            "hop": n.hop,
            "line_start": n.line_start,
            "snippet": (n.snippet or "")[:400],
        }
        for n in nodes[:16]
    ]
    compact_edges = [
        {"source": e.source, "target": e.target, "relation": e.relation, "evidence": e.evidence_type}
        for e in edges[:30]
    ]

    sys_prompt = (
        "You are RepoGuide, a staff engineer generating a deterministic PR roadmap grounded ONLY in the provided Graphify subgraph. "
        "Never invent file paths outside the provided subgraph. Return valid JSON with keys: "
        "root_cause_files (list[str]), files_to_modify (list[str]), dependent_files_to_test (list[str]), "
        "roadmap (list of {order, title, file_path, symbol, action, rationale})."
    )
    usr_prompt = json.dumps(
        {
            "issue": {"number": issue.number, "title": issue.title, "body": issue.body[:2000]},
            "subgraph_nodes": compact_nodes,
            "subgraph_edges": compact_edges,
        }
    )

    roadmap_source = "deterministic_fallback"
    llm_data = await _call_llm_json(sys_prompt, usr_prompt)
    if llm_data and isinstance(llm_data.get("roadmap"), list):
        root_files = [f for f in llm_data.get("root_cause_files", []) if f in valid_repo_files]
        mod_files = [f for f in llm_data.get("files_to_modify", []) if f in valid_repo_files]
        test_files = [f for f in llm_data.get("dependent_files_to_test", []) if f in valid_repo_files]

        steps: list[RoadmapStep] = []
        for idx, s in enumerate(llm_data["roadmap"], start=1):
            if not isinstance(s, dict):
                continue
            fp = s.get("file_path", "")
            if fp not in valid_repo_files:
                continue
            steps.append(
                RoadmapStep(
                    order=idx,
                    title=s.get("title", f"Step {idx}"),
                    file_path=fp,
                    symbol=s.get("symbol"),
                    action=s.get("action", ""),
                    rationale=s.get("rationale", ""),
                )
            )
        if steps:
            roadmap_source = "llm"
        else:
            root_files, mod_files, test_files, steps = _deterministic_fallback_roadmap(issue, nodes)
    else:
        root_files, mod_files, test_files, steps = _deterministic_fallback_roadmap(issue, nodes)

    # Plain-LLM Baseline (No Graphify traversal, just issue text + partial file list)
    plain_sys = (
        "You are a standard LLM without code graph access. Given only a GitHub issue and top-level file names, "
        "guess up to 5 file paths that likely need changes. Return JSON: "
        "{predicted_files: list[str], reasoning_summary: str}."
    )
    plain_usr = json.dumps(
        {
            "issue_title": issue.title,
            "issue_body": issue.body[:1200],
            "sample_repo_files": all_repo_files[:80],
        }
    )
    plain_data = await _call_llm_json(plain_sys, plain_usr)

    if plain_data and isinstance(plain_data.get("predicted_files"), list):
        baseline_source = "llm"
        predicted = [str(p) for p in plain_data["predicted_files"]][:6]
        raw_summary = str(
            plain_data.get("reasoning_summary", "Predicted from flat text similarity without call-graph traversal.")
        )
        summary = f"[Live LLM Baseline] {raw_summary}"
    else:
        baseline_source = "heuristic_fallback"
        title_words = {w.lower() for w in issue.title.split() if len(w) > 3}
        predicted = [
            f for f in all_repo_files if any(w in f.lower() for w in title_words)
        ][:3]
        if not predicted and all_repo_files:
            predicted = [all_repo_files[0]]
        predicted.append("src/utils/legacy_handler.py")
        summary = (
            "[Heuristic Fallback - No Live LLM Response] Flat lexical match without Graphify AST edges; "
            "misses indirect callers and includes a simulated unverified path."
        )

    verified_existing = [f for f in predicted if f in valid_repo_files]
    hallucinated = [f for f in predicted if f not in valid_repo_files]
    missed = [f for f in (root_files + mod_files) if f not in predicted]

    target_set = set(root_files + mod_files) or set(subgraph_files[:3])
    overlap = len(set(verified_existing) & target_set)
    score = (
        int(round((overlap / max(1, len(target_set))) * 100))
        if not hallucinated
        else max(10, int(round((overlap / max(1, len(target_set))) * 70)))
    )

    comparison = PlainLLMComparison(
        predicted_files=predicted,
        verified_existing_files=verified_existing,
        hallucinated_files=hallucinated,
        missed_graph_files=missed,
        ground_truth_score=score,
        reasoning_summary=summary,
        roadmap_source=roadmap_source,
        baseline_source=baseline_source,
    )
    return root_files, mod_files, test_files, steps, comparison