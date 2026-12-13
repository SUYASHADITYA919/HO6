
import {
  GitCompare,
  Brain,
  Network,
  FileCode2,
  AlertCircle
} from "lucide-react";

function AnalysisComparison({ traceData }) {
  if (!traceData) return null;

  const plain = traceData.plain_llm_comparison || {};

  const comparisonData = [
    {
      id: "plain",
      title: "Plain LLM Analysis",
      subtitle: "Issue description without graph",
      icon: Brain,
      tag: "WITHOUT GRAPH",
      summary:
        plain.reasoning_summary || "No plain LLM summary was returned.",
      files: plain.predicted_files || [],
      steps: [],
      limitation:
        "Without repository dependency relationships, relevant connections may be missed."
    },
    {
      id: "graph",
      title: "Graphify-Informed Analysis",
      subtitle: "Issue + repository relationships",
      icon: Network,
      tag: "WITH GRAPH",
      summary:
        "Analysis informed by the repository graph and its connected files.",
      files: traceData.root_cause_files || [],
      steps: traceData.roadmap?.map(
        (step) => step.description || step.title || String(step)
      ) || [],
      limitation:
        "Results depend on the accuracy and completeness of the repository graph."
    }
  ];

  return (
    <section className="dashboard-card comparison-card">
      <div className="comparison-header">
        <div>
          <h2>Analysis Comparison</h2>
          <p>
            Compare plain LLM analysis with graph-informed analysis.
          </p>
        </div>
        <GitCompare size={25} />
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

                {item.files.length > 0 ? (
                  <ul>
                    {item.files.map((file) => (
                      <li key={file}>{file}</li>
                    ))}
                  </ul>
                ) : (
                  <p>No files were returned by the analysis.</p>
                )}
              </div>

              <div className="comparison-section">
                <h4>Suggested Approach</h4>

                {item.steps.length > 0 ? (
                  <ol>
                    {item.steps.map((step, index) => (
                      <li key={index}>{step}</li>
                    ))}
                  </ol>
                ) : (
                  <p>No suggested steps were returned.</p>
                )}
              </div>

              {item.id === "plain" && (
                <div className="comparison-section">
                  <h4>Ground Truth Score</h4>
                  <p>{plain.ground_truth_score ?? "Not available"}</p>
                </div>
              )}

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
