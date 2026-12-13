import { analyzeRepo } from "../api";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { GitBranch, ArrowRight, Code2 } from "lucide-react";
import "../App.css";

function Home() {
  const navigate = useNavigate();
  const [repoUrl, setRepoUrl] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);


const handleAnalyze = async () => {
  if (!repoUrl.trim()) {
    alert("Please enter a GitHub repository URL.");
    return;
  }

  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/?$/.test(repoUrl.trim())) {
    alert("Please enter a valid GitHub repository URL.");
    return;
  }

  setIsAnalyzing(true);

  try {
    const result = await analyzeRepo(repoUrl.trim());

    navigate("/issues", {
      state: {
        repoUrl: repoUrl.trim(),
        repoId: result.repo_id
      }
    });
  } catch (error) {
    alert(error.message || "Repository analysis failed.");
  } finally {
    setIsAnalyzing(false);
  }
};


  return (
    <div className="home-page">
      <nav className="navbar">
        <div className="brand">
  <img src="/favicon-32x32.png" alt="TrueTrace Logo" />
  <span>TrueTrace</span>
</div>
        <span className="nav-label">Open Source Intelligence</span>
      </nav>

      <main className="hero-section">
        <div className="hero-badge">
          <GitBranch size={15} />
          AI-powered repository explorer
        </div>

        <h1>
          Understand any codebase.
          <br />
          <span>Start contributing.</span>
        </h1>

        <p className="hero-description">
          Explore repository issues, visualize code dependencies,
          and get an AI-powered roadmap to your first contribution.
        </p>

        <div className="repo-input-card">
          <label>GitHub Repository URL</label>

          <div className="input-wrapper">
            <GitBranch size={20} />

            <input
              type="text"
              placeholder="https://github.com/owner/repository"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
            />

           <button onClick={handleAnalyze} disabled={isAnalyzing}>
  {isAnalyzing ? "Analyzing..." : "Analyze"}
  {!isAnalyzing && <ArrowRight size={17} />}
</button>
          </div>

          <p className="input-hint">
            Enter a public GitHub repository to get started.
          </p>
        </div>

        <div className="feature-row">
          <div>01. Issue Discovery</div>
          <div>02. Dependency Graph</div>
          <div>03. AI Roadmap</div>
        </div>
      </main>
    </div>
  );
}

export default Home;
