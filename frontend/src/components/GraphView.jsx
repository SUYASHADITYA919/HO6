import { analyzeFunctions } from "../services/functionAnalyzer";
import { useEffect, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap
} from "@xyflow/react";

import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus } from "react-syntax-highlighter/dist/esm/styles/prism";

import "@xyflow/react/dist/style.css";

function getRepoDetails(url) {
  const match = url.match(/github\.com\/([^/]+)\/([^/#?]+)/);

  if (!match) {
    throw new Error("Invalid GitHub repository URL.");
  }

  return {
    owner: match[1],
    repo: match[2].replace(/\.git$/, "")
  };
}

// Normalize paths such as ../lib/store.ts
function normalizePath(path) {
  const parts = [];

  path.split("/").forEach((part) => {
    if (part === "..") {
      parts.pop();
    } else if (part !== "." && part !== "") {
      parts.push(part);
    }
  });

  return parts.join("/");
}

// Find relative imports in JavaScript / TypeScript files
function getImports(code) {
  const imports = new Set();

  const patterns = [
    /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g,
    /require\(\s*["']([^"']+)["']\s*\)/g
  ];

  patterns.forEach((pattern) => {
    let match;

    while ((match = pattern.exec(code)) !== null) {
      const importPath = match[1];

      // Only resolve relative imports for now
      if (importPath.startsWith(".")) {
        imports.add(importPath);
      }
    }
  });

  return [...imports];
}

// Resolve an import to an actual file in the repository
function resolveImport(importerPath, importPath, allPaths) {
  const base = normalizePath(
    importerPath.split("/").slice(0, -1).join("/") +
      "/" +
      importPath
  );

  const extensions = [
    "",
    ".js",
    ".jsx",
    ".ts",
    ".tsx",
    ".py",
    ".java",
    ".css",
    "/index.js",
    "/index.jsx",
    "/index.ts",
    "/index.tsx"
  ];

  for (const extension of extensions) {
    const candidate = base + extension;

    if (allPaths.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

async function fetchSource(owner, repo, branch, path) {
  const url =
    `https://raw.githubusercontent.com/${owner}/${repo}/` +
    `${encodeURIComponent(branch)}/` +
    path.split("/").map(encodeURIComponent).join("/");

  const response = await fetch(url);

  if (!response.ok) {
    return "";
  }

  return await response.text();
}

function getLanguage(path = "") {
  const extension = path.split(".").pop();

  const languages = {
    py: "python",
    js: "javascript",
    jsx: "jsx",
    ts: "typescript",
    tsx: "tsx",
    java: "java",
    cpp: "cpp",
    c: "c",
    h: "c",
    css: "css"
  };

  return languages[extension] || "text";
}

function getIssueKeywords(issue) {
  const title = issue?.title || "";
  const description = issue?.description || "";

  const text = `${title} ${description}`;

  const words = text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .match(/[a-zA-Z_$][a-zA-Z0-9_$]*/g) || [];

  const stopWords = new Set([
    "this", "that", "with", "from", "have",
    "when", "where", "what", "which", "there",
    "their", "they", "them", "then", "been",
    "being", "into", "does", "will", "would",
    "could", "should", "about", "after", "before",
    "error", "issue", "bug", "the", "and", "for"
  ]);

  return [...new Set(
    words
      .map(word => word.toLowerCase())
      .filter(word => word.length > 3 && !stopWords.has(word))
  )];
}

function calculateRelevance(path, code, keywords) {
  const searchableText = `${path} ${code}`.toLowerCase();

  return keywords.reduce((score, keyword) => {
    return score + (
      searchableText.includes(keyword) ? 1 : 0
    );
  }, 0);
}
function GraphView({ repoUrl,issue }) {
  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const [selectedNode, setSelectedNode] = useState(null);
  const [functionNodes, setFunctionNodes] = useState([]);
const [functionEdges, setFunctionEdges] = useState([]);
const [viewMode, setViewMode] = useState("files");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadRepository() {
      setLoading(true);
      setError("");
      setNodes([]);
      setEdges([]);
      setSelectedNode(null);

      try {
        const { owner, repo } = getRepoDetails(repoUrl);

        // Get repository information
        const repoResponse = await fetch(
          `https://api.github.com/repos/${owner}/${repo}`
        );

        if (!repoResponse.ok) {
          throw new Error("Unable to access this repository.");
        }

        const repoData = await repoResponse.json();
        const branch = repoData.default_branch;

        // Get repository file tree
        const treeResponse = await fetch(
          `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`
        );

        if (!treeResponse.ok) {
          throw new Error("Unable to fetch repository files.");
        }

        const treeData = await treeResponse.json();

        const files = treeData.tree.filter(
          (item) =>
            item.type === "blob" &&
            /\.(js|jsx|ts|tsx|py|java|cpp|c|h|css)$/.test(item.path)
        );

        if (files.length === 0) {
          throw new Error("No supported source files found.");
        }

        // Keep the initial graph manageable
        const issueKeywords = getIssueKeywords(issue);

const rankedFiles = [...files].sort((a, b) => {
  const scoreA = calculateRelevance(
    a.path,
    "",
    issueKeywords
  );

  const scoreB = calculateRelevance(
    b.path,
    "",
    issueKeywords
  );

  return scoreB - scoreA;
});

const initialFiles = rankedFiles.slice(0, 30);
        const allPaths = new Set(files.map((file) => file.path));

        // Fetch source code for initial files
        const initialResults = await Promise.all(
          initialFiles.map(async (file) => ({
            path: file.path,
            code: await fetchSource(owner, repo, branch, file.path)
          }))
        );

        const sourceMap = new Map(
          initialResults.map((item) => [item.path, item.code])
        );

        // Analyze functions in every fetched source file
const functionAnalysis = new Map();

initialResults.forEach(({ path, code }) => {
  if (!code) return;

  const analysis = analyzeFunctions(code, path);

  if (analysis.success) {
    functionAnalysis.set(path, analysis);
  }
});

console.log("FUNCTION ANALYSIS:", functionAnalysis);
console.log(
  "EXTRACTED FUNCTIONS:",
  [...functionAnalysis.values()].flatMap(
    (result) => result.functions
  )
);

console.log(
  "FUNCTION CALLS:",
  [...functionAnalysis.values()].flatMap(
    (result) => result.calls
  )
);

console.log(
  "FUNCTION RELATIONSHIPS:",
  [...functionAnalysis.values()].flatMap(
    (result) => result.functionEdges
  )
);

        // Find actual imported files
        const dependencyPaths = new Set();

        initialResults.forEach(({ path, code }) => {
          if (!code) return;

          const imports = getImports(code);

          imports.forEach((importPath) => {
            const resolvedPath = resolveImport(
              path,
              importPath,
              allPaths
            );

            if (resolvedPath && !sourceMap.has(resolvedPath)) {
              dependencyPaths.add(resolvedPath);
            }
          });
        });

        // Add up to 30 imported files to the graph
        const extraPaths = [...dependencyPaths].slice(0, 30);

        const extraResults = await Promise.all(
          extraPaths.map(async (path) => ({
            path,
            code: await fetchSource(owner, repo, branch, path)
          }))
        );

       extraResults.forEach(({ path, code }) => {
  sourceMap.set(path, code);

  if (code) {
    const analysis = analyzeFunctions(code, path);

    if (analysis.success) {
      functionAnalysis.set(path, analysis);
    }
  }
});
// Build nodes for the function-level graph
const allFunctions = [
  ...functionAnalysis.values()
].flatMap((result) =>
  result.functions.map((fn) => ({
    ...fn,
    code: sourceMap.get(fn.file) || ""
  }))
);

// Keep the graph manageable
const visibleFunctions = allFunctions.slice(0, 120);

const visibleFunctionIds = new Set(
  visibleFunctions.map((fn) => fn.id)
);

const newFunctionNodes = visibleFunctions.map((fn, index) => ({
  id: fn.id,

  position: {
    x: (index % 5) * 230,
    y: Math.floor(index / 5) * 150
  },

  data: {
    label: fn.name,
    path: fn.file,
    type: `Function · ${fn.type}`,
    code: fn.code,
    startLine: fn.startLine,
    endLine: fn.endLine
  },

  style: {
    background: "#164e63",
    color: "white",
    border: "1px solid #22d3ee",
    borderRadius: "10px",
    padding: "12px",
    width: 190
  }
}));

// Keep only relationships whose two functions are visible
const newFunctionEdges = [
  ...functionAnalysis.values()
].flatMap((result) => result.functionEdges)
  .filter((edge) =>
    visibleFunctionIds.has(edge.source) &&
    visibleFunctionIds.has(edge.target)
  )
  .map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: "calls",
    animated: true,
    style: {
      stroke: "#22d3ee",
      strokeWidth: 2
    },
    labelStyle: {
      fill: "#cbd5e1",
      fontSize: 10
    }
  }));

setFunctionNodes(newFunctionNodes);
setFunctionEdges(newFunctionEdges);

console.log("FUNCTION GRAPH NODES:", newFunctionNodes);
console.log("FUNCTION GRAPH EDGES:", newFunctionEdges);
        if (cancelled) return;

        const graphPaths = [
          ...initialFiles.map((file) => file.path),
          ...extraPaths
        ];

        const pathToId = new Map(
          graphPaths.map((path, index) => [path, String(index + 1)])
        );

        // Create graph nodes
       
// Calculate relevance scores for all graph files
const scoredFiles = graphPaths.map((path) => {
  const code = sourceMap.get(path) || "";

  const relevanceScore = calculateRelevance(
    path,
    code,
    issueKeywords
  );

  return {
    path,
    relevanceScore
  };
});

// Sort files by relevance, highest score first
scoredFiles.sort(
  (a, b) => b.relevanceScore - a.relevanceScore
);

// Highlight only the top 8 files with actual matches
const relevantPaths = new Set(
  scoredFiles
    .filter((file) => file.relevanceScore > 0)
    .slice(0, 8)
    .map((file) => file.path)
);

const newNodes = graphPaths.map((path, index) => {
  const code = sourceMap.get(path) || "";

  const relevanceScore = calculateRelevance(
    path,
    code,
    issueKeywords
  );

  const isRelevant = relevantPaths.has(path);

  return {
    id: String(index + 1),

    position: {
      x: (index % 4) * 240,
      y: Math.floor(index / 4) * 170
    },

    data: {
      label: path.split("/").pop(),
      path,
      description: path,
      type: isRelevant
        ? "Potentially issue-relevant file"
        : "Repository source file",
      code,
      owner,
      repo,
      branch,
      isRelevant,
      relevanceScore
    },

    style: {
      background: isRelevant ? "#713f12" : "#312e81",
      color: "white",
      border: isRelevant
        ? "2px solid #facc15"
        : "1px solid #818cf8",
      borderRadius: "10px",
      padding: "12px",
      width: 190
    }
  };
});


        // Create edges ONLY for verified relative imports
        const newEdges = [];
        const existingEdges = new Set();

        graphPaths.forEach((importerPath) => {
          const code = sourceMap.get(importerPath);

          if (!code) return;

          const imports = getImports(code);

          imports.forEach((importPath) => {
            const targetPath = resolveImport(
              importerPath,
              importPath,
              allPaths
            );

            if (!targetPath || !pathToId.has(targetPath)) {
              return;
            }

            const sourceId = pathToId.get(importerPath);
            const targetId = pathToId.get(targetPath);

            const edgeKey = `${sourceId}-${targetId}`;

            if (existingEdges.has(edgeKey)) return;

            existingEdges.add(edgeKey);

            newEdges.push({
              id: `edge-${edgeKey}`,
              source: sourceId,
              target: targetId,
              animated: true,
              label: "imports",
              style: {
                stroke: "#818cf8",
                strokeWidth: 2
              },
              labelStyle: {
                fill: "#cbd5e1",
                fontSize: 10
              }
            });
          });
        });

        setNodes(newNodes);
        setEdges(newEdges);

      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    if (repoUrl) {
      loadRepository();
    } else {
      setError("Repository URL is missing.");
      setLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [repoUrl, issue?.title, issue?.description]);

  // Select a file and display its already-fetched source code
  function handleNodeClick(node) {
    setSelectedNode(node);
  }

  return (
    <div className="graph-section">

      <div className="graph-heading">
        <div>
          <h2>Dependency Graph</h2>
          <p>
            Explore actual file dependencies in the connected repository
          </p>
        </div>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
  <button
    onClick={() => {
      setViewMode("files");
      setSelectedNode(null);
    }}
    style={{
      padding: "9px 14px",
      borderRadius: "8px",
      border: "1px solid #818cf8",
      background: viewMode === "files" ? "#4338ca" : "#1e293b",
      color: "white",
      cursor: "pointer"
    }}
  >
    File Dependencies
  </button>

  <button
    onClick={() => {
      setViewMode("functions");
      setSelectedNode(null);
    }}
    style={{
      padding: "9px 14px",
      borderRadius: "8px",
      border: "1px solid #22d3ee",
      background: viewMode === "functions" ? "#0e7490" : "#1e293b",
      color: "white",
      cursor: "pointer"
    }}
  >
    Function Dependencies
  </button>
</div>
        <span className="demo-tag">
          LIVE REPOSITORY
        </span>
      </div>

      {loading && (
        <p>Analyzing repository files and imports...</p>
      )}

      {error && (
        <p style={{ color: "#f87171" }}>{error}</p>
      )}

      {!loading && !error && (
        <>
          <p style={{ color: "#a5b4fc", fontSize: "13px" }}>
  {viewMode === "files"
    ? `Connections represent detected relative imports. ${edges.length} file dependencies found.`
    : `Connections represent detected function calls. ${functionEdges.length} function relationships found.`}
</p>

          <div className="graph-layout">

            <div className="graph-canvas">
              <ReactFlow
  nodes={viewMode === "files" ? nodes : functionNodes}
  edges={viewMode === "files" ? edges : functionEdges}
  fitView
  onNodeClick={(_, node) => handleNodeClick(node)}
>
                <Background color="#334155" gap={20} />
                <Controls />
                <MiniMap nodeColor="#818cf8" />
              </ReactFlow>
            </div>

            <aside className="node-inspector">
              <h3>
  {viewMode === "files" ? "File Inspector" : "Function Inspector"}
</h3>

              {selectedNode ? (
                <>
                  <span className="inspector-label">
                    SELECTED FILE
                  </span>

                  <h4>{selectedNode.data.label}</h4>

                  <p className="node-type">
                    {selectedNode.data.type}
                  </p>

                  <p>{selectedNode.data.path}</p>
                  {viewMode === "functions" && (
  <p style={{ color: "#22d3ee", fontSize: "13px" }}>
    Lines {selectedNode.data.startLine}–{selectedNode.data.endLine}
  </p>
)}

                  <div className="code-inspector">
                    <h3>Actual Source Code</h3>

                    <SyntaxHighlighter
                      language={getLanguage(selectedNode.data.path)}
                      style={vscDarkPlus}
                      customStyle={{
                        background: "#090d18",
                        fontSize: "12px",
                        borderRadius: "8px",
                        padding: "15px",
                        maxHeight: "350px",
                        overflow: "auto"
                      }}
                    >
                      {selectedNode.data.code ||
                        "Source code could not be loaded."}
                    </SyntaxHighlighter>
                  </div>
                </>
              ) : (
                <p className="inspector-empty">
                  Click any file in the graph to inspect its source code.
                </p>
              )}
            </aside>

          </div>
        </>
      )}

    </div>
  );
}

export default GraphView;
