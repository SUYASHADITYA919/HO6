
import AnalysisComparison from "../components/AnalysisComparison";
import ImplementationRoadmap from "../components/ImplementationRoadmap";
import GraphView from "../components/GraphView";
import { useLocation, useNavigate } from "react-router-dom";
import {
  GitBranch,
  ArrowLeft
} from "lucide-react";
import "../App.css";

function Dashboard() {
  const location = useLocation();
  const navigate = useNavigate();

  const issue = location.state?.issue;
  const repoUrl = location.state?.repoUrl || "";

  if (!issue) {
    return (
      <div className="dashboard-page">
        <h2>No issue selected.</h2>
        <button onClick={() => navigate("/")}>Go Home</button>
      </div>
    );
  }

  return (
    <div className="dashboard-page">
      <nav className="navbar">
       <div className="brand">
  <img src="/favicon-32x32.png" alt="TrueTrace Logo" />
  <span>TrueTrace</span>
</div>

        <button
          className="back-button"
          onClick={() => navigate("/issues")}
        >
          <ArrowLeft size={17} /> Back to Issues
        </button>
      </nav>

      <main className="dashboard-container">
        <span className="section-label">ISSUE ANALYSIS</span>

        <h1>{issue.title}</h1>

        <p className="dashboard-subtitle">
          {repoUrl} · Issue #{issue.number}
        </p>

        <div className="dashboard-grid">
          <section className="dashboard-card graph-dashboard-card">
            <GraphView
              repoUrl={repoUrl}
              issue={issue}
            />
          </section>

          <ImplementationRoadmap />

          <AnalysisComparison />
        </div>
      </main>
    </div>
  );
}

export default Dashboard;
