
import { useState } from "react";
import {
  CheckCircle2,
  Circle,
  ClipboardList,
  FileSearch,
  GitBranch,
  Code2,
  FlaskConical
} from "lucide-react";

const roadmapSteps = [
  {
    id: 1,
    title: "Understand the issue",
    description:
      "Read the issue carefully and identify the actual problem.",
    tasks: [
      "Understand the expected behaviour",
      "Identify the current problem",
      "Note the requirements and constraints"
    ],
    icon: ClipboardList
  },
  {
    id: 2,
    title: "Identify relevant files",
    description:
      "Find the files and modules that are connected to this issue.",
    tasks: [
      "Locate the main application file",
      "Identify related modules",
      "Find the functions involved"
    ],
    icon: FileSearch
  },
  {
    id: 3,
    title: "Trace dependencies",
    description:
      "Understand how the relevant files interact with each other.",
    tasks: [
      "Explore connected files",
      "Understand function calls",
      "Identify possible side effects"
    ],
    icon: GitBranch
  },
  {
    id: 4,
    title: "Plan code changes",
    description:
      "Decide what needs to be modified to solve the issue.",
    tasks: [
      "Identify functions to modify",
      "Plan the required changes",
      "Consider edge cases"
    ],
    icon: Code2
  },
  {
    id: 5,
    title: "Test the solution",
    description:
      "Verify that the changes solve the issue without breaking existing features.",
    tasks: [
      "Run the relevant tests",
      "Check expected behaviour",
      "Verify that existing features still work"
    ],
    icon: FlaskConical
  }
];

function ImplementationRoadmap() {
  const [completedSteps, setCompletedSteps] = useState([]);

  const toggleStep = (id) => {
    setCompletedSteps((previous) =>
      previous.includes(id)
        ? previous.filter((step) => step !== id)
        : [...previous, id]
    );
  };

  const progress = Math.round(
    (completedSteps.length / roadmapSteps.length) * 100
  );

  return (
    <section className="dashboard-card roadmap-card">
      <div className="roadmap-header">
        <div>
          <h2>Implementation Roadmap</h2>
          <p>Follow these steps to approach the selected issue.</p>
        </div>

        <span className="roadmap-count">
          {completedSteps.length}/{roadmapSteps.length} completed
        </span>
      </div>

      <div className="roadmap-progress">
        <div
          className="roadmap-progress-fill"
          style={{ width: `${progress}%` }}
        />
      </div>

      <p className="roadmap-progress-text">
        {progress}% completed
      </p>

      <div className="roadmap-steps">
        {roadmapSteps.map((step, index) => {
          const Icon = step.icon;
          const isCompleted = completedSteps.includes(step.id);

          return (
            <div
              className={`roadmap-step ${
                isCompleted ? "completed" : ""
              }`}
              key={step.id}
            >
              <div className="roadmap-step-icon">
                <Icon size={20} />
              </div>

              <div className="roadmap-step-content">
                <div className="roadmap-step-title">
                  <h3>
                    {index + 1}. {step.title}
                  </h3>

                  <button
                    className="roadmap-check"
                    onClick={() => toggleStep(step.id)}
                    type="button"
                  >
                    {isCompleted ? (
                      <CheckCircle2 size={22} />
                    ) : (
                      <Circle size={22} />
                    )}
                    {isCompleted ? "Completed" : "Mark complete"}
                  </button>
                </div>

                <p>{step.description}</p>

                <ul>
                  {step.tasks.map((task) => (
                    <li key={task}>{task}</li>
                  ))}
                </ul>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default ImplementationRoadmap;
