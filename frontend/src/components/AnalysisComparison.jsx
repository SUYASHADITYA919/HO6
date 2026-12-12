
import {
  GitCompare,
  Brain,
  Network,
  FileCode2,
  AlertCircle
} from "lucide-react";

const comparisonData = [
  {
    id: "plain",
    title: "Plain LLM Analysis",
    subtitle: "Issue description only",
    icon: Brain,
    tag: "WITHOUT GRAPH",
    summary:
      "The issue description is analyzed without exploring the repository's internal dependencies.",
    files: [
      "main.py (possible entry point)",
      "Related files need manual investigation"
    ],
    steps: [
      "Understand the issue description",
      "Search for potentially related code",
      "Investigate dependencies manually",
      "Implement and test the changes"
    ],
    limitation:
      "May overlook important connections between files."
  },
  {
    id: "graph",
    title: "Graphify-Informed Analysis",
    subtitle: "Issue + repository relationships",
    icon: Network,
    tag: "WITH GRAPH",
    summary:
      "The issue is considered alongside connected files, modules and their dependencies.",
    files: [
      "main.py",
      "auth.py",
      "database.py",
      "User model"
    ],
    steps: [
      "Understand the issue",
      "Identify relevant files through the graph",
      "Trace connected functions and modules",
      "Plan changes with dependency context",
      "Test affected functionality"
    ],
    limitation:
      "Results depend on the accuracy and completeness of the repository graph."
  }
];

function AnalysisComparison() {
  return (
    <section className="dashboard-card comparison-card">
      <div className="comparison-header">
        <div>
          <h2>Analysis Comparison</h2>
          <p>
            Compare two approaches to understanding a GitHub issue.
          </p>
        </div>
        <GitCompare size={25} />
      </div>

      <div className="comparison-demo-notice">
        <AlertCircle size={16} />
        Demo comparison — illustrative results, not actual AI output.
      </div>

      <div className="comparison-grid">
        {comparisonData.map((item) => {
          const Icon = item.icon;

          return (
            <div className="comparison-panel" key={item.id}>
              <div className="comparison-panel-heading">
                <div className="comparison-icon">
                  <Icon size={22} />
                </div>

                <div>
                  <h3>{item.title}</h3>
                  <p>{item.subtitle}</p>
                </div>
              </div>

              <span className="comparison-tag">{item.tag}</span>

              <div className="comparison-section">
                <h4>Analysis Summary</h4>
                <p>{item.summary}</p>
              </div>

              <div className="comparison-section">
                <h4>
                  <FileCode2 size={15} />
                  Relevant Files
                </h4>

                <ul>
                  {item.files.map((file) => (
                    <li key={file}>{file}</li>
                  ))}
                </ul>
              </div>

              <div className="comparison-section">
                <h4>Suggested Approach</h4>

                <ol>
                  {item.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>

              <div className="comparison-limitation">
                <strong>Limitation:</strong> {item.limitation}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default AnalysisComparison;
