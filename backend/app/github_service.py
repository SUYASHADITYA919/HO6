import re
import shutil
import subprocess
from pathlib import Path
from typing import Optional
import httpx

from app.config import settings
from app.models import IssueSummary


GITHUB_URL_PATTERN = re.compile(
    r"github\.com[:/](?P<owner>[^/]+)/(?P<repo>[^/]+?)(?:\.git|/.*)?$"
)


def parse_github_url(repo_url: str) -> tuple[str, str, str]:
    clean_url = repo_url.strip().rstrip("/")
    match = GITHUB_URL_PATTERN.search(clean_url)
    if not match:
        raise ValueError(f"Invalid GitHub repository URL: {repo_url}")
    owner = match.group("owner")
    repo = match.group("repo")
    repo_id = f"{owner}__{repo}"
    canonical_url = f"https://github.com/{owner}/{repo}"
    return owner, repo, repo_id if repo_id else canonical_url


def _github_headers() -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if settings.github_token:
        headers["Authorization"] = f"Bearer {settings.github_token}"
    return headers


def clone_repository(canonical_url: str, repo_id: str, force: bool = False) -> Path:
    target_dir = settings.repos_dir / repo_id
    if force and target_dir.exists():
        shutil.rmtree(target_dir, ignore_errors=True)

    if target_dir.exists() and (target_dir / ".git").exists():
        return target_dir

    cmd = ["git", "clone", "--depth", "1", f"{canonical_url}.git", str(target_dir)]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    if result.returncode != 0:
        raise RuntimeError(f"Git clone failed: {result.stderr.strip()}")
    return target_dir


async def fetch_open_issues(owner: str, repo: str, limit: int = 25) -> list[IssueSummary]:
    url = f"https://api.github.com/repos/{owner}/{repo}/issues"
    params = {"state": "open", "per_page": limit, "sort": "updated", "direction": "desc"}

    async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
        resp = await client.get(url, headers=_github_headers(), params=params)
        if resp.status_code != 200:
            raise RuntimeError(
                f"GitHub API error ({resp.status_code}): {resp.text[:300]}"
            )
        raw_items = resp.json()

    issues: list[IssueSummary] = []
    for item in raw_items:
        # GitHub's issues endpoint also includes pull requests; exclude them
        if "pull_request" in item:
            continue
        issues.append(
            IssueSummary(
                number=item["number"],
                title=item.get("title", ""),
                body=item.get("body") or "",
                labels=[lbl["name"] for lbl in item.get("labels", []) if "name" in lbl],
                html_url=item.get("html_url", ""),
            )
        )
    return issues


async def fetch_single_issue(owner: str, repo: str, issue_number: int) -> IssueSummary:
    url = f"https://api.github.com/repos/{owner}/{repo}/issues/{issue_number}"
    async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
        resp = await client.get(url, headers=_github_headers())
        if resp.status_code != 200:
            raise RuntimeError(
                f"Failed to fetch issue #{issue_number} ({resp.status_code})"
            )
        item = resp.json()

    return IssueSummary(
        number=item["number"],
        title=item.get("title", ""),
        body=item.get("body") or "",
        labels=[lbl["name"] for lbl in item.get("labels", []) if "name" in lbl],
        html_url=item.get("html_url", ""),
    )

def list_repo_files(repo_path: Path, max_files: int = 400) -> list[str]:
    ignored = {".git", "node_modules", "__pycache__", ".venv", "venv", "dist", "build", "graphify-out"}
    files: list[str] = []
    for path in repo_path.rglob("*"):
        if any(part in ignored for part in path.parts):
            continue
        if path.is_file():
            files.append(path.relative_to(repo_path).as_posix())
            if len(files) >= max_files:
                break
    return sorted(files)


def read_code_snippet(
    repo_path: Path,
    rel_path: str,
    line_start: Optional[int] = None,
    line_end: Optional[int] = None,
    context_lines: int = 12,
) -> Optional[str]:
    if not rel_path:
        return None
    target = (repo_path / rel_path).resolve()
    if not str(target).startswith(str(repo_path.resolve())) or not target.is_file():
        return None

    try:
        lines = target.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return None

    if not lines:
        return ""

    start = max(1, (line_start or 1) - 3)
    end = min(len(lines), (line_end or (start + context_lines * 2)) + 3)
    numbered = [f"{idx:>4} | {lines[idx - 1]}" for idx in range(start, end + 1)]
    return "\n".join(numbered)