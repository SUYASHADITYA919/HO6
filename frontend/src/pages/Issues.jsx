
import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import {
  GitBranch,
  ArrowLeft,
  Search,
  CircleDot,
  Tag,
  ArrowRight,
  RefreshCw
} from "lucide-react";

import "../App.css";

function Issues() {
  const location = useLocation();
  const navigate = useNavigate();

  const repoUrl = location.state?.repoUrl || "";
  const repoId = location.state?.repoId || "";

  const [search, setSearch] = useState("");
  const [issues, setIssues] = useState([]);
  const [selectedIssue, setSelectedIssue] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Extract repository owner and name from GitHub URL
  const getRepoDetails = (url) => {
    const match = url.match(
      /github\.com\/([^/]+)\/([^/#?]+)/
    );

    if (!match) {
      throw new Error("Please enter a valid GitHub repository URL.");
    }

    return {
      owner: match[1],
      repo: match[2].replace(/\.git$/, "")
    };
  };

  // Fetch actual open issues from GitHub
  const fetchIssues = async () => {
    setLoading(true);
    setError("");
    setSelectedIssue(null);

    try {
      const { owner, repo } = getRepoDetails(repoUrl);

      const response = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues?state=open&per_page=100`
      );

      if (!response.ok) {
        if (response.status === 404) {
          throw new Error(
            "Repository not found or it is private."
          );
        }

        if (response.status === 403 || response.status === 429) {
          throw new Error(
            "GitHub API rate limit reached. Please try again later."
          );
        }

        throw new Error(
          `GitHub API error: ${response.status}`
        );
      }

      const data = await response.json();

      // GitHub's issues endpoint also returns pull requests.
      // Remove pull requests from the issue list.
      const actualIssues = data
        .filter((item) => !item.pull_request)
        .map((item) => ({
          id: item.id,
          number: item.number,
          title: item.title,
          description:
            item.body || "No description provided.",
          labels: item.labels.map((label) => label.name),
          difficulty: "Open",
          url: item.html_url,
          state: item.state,
          createdAt: item.created_at,
          user: item.user?.login || "Unknown"
        }));

      setIssues(actualIssues);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (repoUrl) {
      fetchIssues();
    } else {
      setLoading(false);
      setError("No repository URL provided. Please return to Home.");
    }
  }, [repoUrl]);

  const filteredIssues = issues.filter((issue) =>
    issue.title.toLowerCase().includes(search.toLowerCase())
  );

 const handleAnalyze = () => {
  if (!selectedIssue) {
    alert("Please select an issue first.");
    return;
  }

  if (!repoId) {
    alert("Repository ID is missing. Please analyze the repository again.");
    return;
  }

  navigate("/dashboard", {
    state: {
      issue: selectedIssue,
      repoUrl: repoUrl,
      repoId: repoId
    }
  });
};

  return (
    <div className="issues-page">
      <nav className="navbar">
       <div className="brand">
  <img src="/favicon-32x32.png" alt="TrueTrace Logo" />
  <span>TrueTrace</span>
</div>

        <button
          className="back-button"
          onClick={() => navigate("/")}
        >
          <ArrowLeft size={17} />
          Back to Home
        </button>
      </nav>

      <main className="issues-container">
        <div className="repo-details">
          <span className="section-label">
            REPOSITORY ANALYSIS
          </span>

          <h1>Select an issue to explore</h1>

          <p>
            Choose an open issue and let RepoGuide help you
            understand the codebase.
          </p>

          <div className="repo-name">
            <GitBranch size={17} />
            {repoUrl || "No repository selected"}
          </div>
        </div>

        <div className="issues-heading">
          <div>
            <h2>
              <CircleDot size={21} />
              Open Issues
            </h2>

            <p>
              {loading
                ? "Fetching GitHub issues..."
                : `${filteredIssues.length} issues found`}
            </p>
          </div>

          <div className="issue-search">
            <Search size={18} />

            <input
              type="text"
              placeholder="Search issues..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {loading && (
          <div className="empty-state">
            <RefreshCw size={20} />
            <p>Loading real GitHub issues...</p>
          </div>
        )}

        {!loading && error && (
          <div className="empty-state">
            <p>{error}</p>

            <button
              className="analyze-issue-button"
              onClick={fetchIssues}
              style={{ marginTop: "15px" }}
            >
              <RefreshCw size={16} />
              Try Again
            </button>
          </div>
        )}

        {!loading && !error && (
          <>
            <div className="issue-list">
              {filteredIssues.map((issue) => (
                <div
                  key={issue.id}
                  className={`issue-card ${
                    selectedIssue?.id === issue.id
                      ? "selected"
                      : ""
                  }`}
                  onClick={() => setSelectedIssue(issue)}
                >
                  <div className="issue-top">
                    <div className="issue-title">
                      <CircleDot size={18} />
                      <h3>{issue.title}</h3>
                    </div>

                    <span className="issue-number">
                      #{issue.number}
                    </span>
                  </div>

                  <p className="issue-description">
  {issue.description.length > 180
    ? issue.description.substring(0, 180) + "..."
    : issue.description}
</p>

                  <div className="issue-bottom">
                    <div className="issue-labels">
                      {issue.labels.map((label) => (
                        <span
                          className="issue-label"
                          key={label}
                        >
                          <Tag size={12} />
                          {label}
                        </span>
                      ))}
                    </div>

                    <span className="difficulty">
                      {issue.difficulty}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {filteredIssues.length === 0 && (
              <div className="empty-state">
                No open issues match your search.
              </div>
            )}
          </>
        )}

        <div className="analyze-footer">
          <p>
            {selectedIssue
              ? `Selected issue #${selectedIssue.number}`
              : "Select an issue to continue"}
          </p>

          <button
            className="analyze-issue-button"
            onClick={handleAnalyze}
            disabled={!selectedIssue || loading || !!error}
          >
            Analyze Issue <ArrowRight size={17} />
          </button>
        </div>

        <p className="demo-note">
          Issues are fetched directly from the GitHub REST API.
        </p>
      </main>
    </div>
  );
}

export default Issues;
