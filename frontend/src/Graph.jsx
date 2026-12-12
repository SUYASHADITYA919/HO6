import React, { useEffect, useState, useCallback } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  MarkerType,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import {
  getHealth,
  analyzeRepo,
  traceIssue,
  analyzeImpact,
  updateNodeStatus,
  getNodeStatuses,
} from './api';

const ROLE_STYLES = {
  entry: { bg: '#fef2f2', border: '#ef4444', badge: '#dc2626', label: 'Bug Entry' },
  target: { bg: '#fef2f2', border: '#ef4444', badge: '#dc2626', label: 'Target Node' },
  modify: { bg: '#fffbeb', border: '#f59e0b', badge: '#d97706', label: 'Modify' },
  upstream: { bg: '#fffbeb', border: '#f59e0b', badge: '#d97706', label: 'Upstream Dep' },
  impact: { bg: '#eff6ff', border: '#3b82f6', badge: '#2563eb', label: 'Downstream Impact' },
  downstream: { bg: '#eff6ff', border: '#3b82f6', badge: '#2563eb', label: 'Caller Impact' },
  path: { bg: '#ecfdf5', border: '#10b981', badge: '#059669', label: 'Shortest Path' },
  context: { bg: '#f8fafc', border: '#64748b', badge: '#475569', label: 'Context' },
};

const STATUS_BADGE = {
  pending: { text: 'Pending', color: '#64748b', bg: '#f1f5f9' },
  in_progress: { text: 'Inspecting', color: '#b45309', bg: '#fef3c7' },
  fixed: { text: 'Fixed ✓', color: '#15803d', bg: '#dcfce7' },
};

function layoutGraphData(rawNodes = [], rawEdges = [], statusMap = {}) {
  const hopGroups = {};
  rawNodes.forEach((n) => {
    const hop = Number.isFinite(n.hop) ? n.hop : 0;
    if (!hopGroups[hop]) hopGroups[hop] = [];
    hopGroups[hop].push(n);
  });

  const flowNodes = [];
  Object.keys(hopGroups)
    .sort((a, b) => Number(a) - Number(b))
    .forEach((hopKey) => {
      const group = hopGroups[hopKey];
      const colX = Number(hopKey) * 320 + 40;

      group.forEach((n, idx) => {
        const roleInfo = ROLE_STYLES[n.role] || ROLE_STYLES.context;
        const currentStatus = statusMap[n.id] || 'pending';
        const statusInfo = STATUS_BADGE[currentStatus] || STATUS_BADGE.pending;
        const isFixed = currentStatus === 'fixed';

        flowNodes.push({
          id: String(n.id),
          position: { x: colX, y: idx * 145 + 40 },
          data: {
            raw: n,
            status: currentStatus,
            label: (
              <div style={{ textAlign: 'left', fontSize: '12px', lineHeight: 1.35 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', marginBottom: '4px' }}>
                  <span
                    style={{
                      background: roleInfo.badge,
                      color: '#fff',
                      padding: '1px 6px',
                      borderRadius: '4px',
                      fontSize: '10px',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                    }}
                  >
                    {roleInfo.label}
                  </span>
                  <span
                    style={{
                      background: statusInfo.bg,
                      color: statusInfo.color,
                      padding: '1px 6px',
                      borderRadius: '4px',
                      fontSize: '10px',
                      fontWeight: 700,
                    }}
                  >
                    {statusInfo.text}
                  </span>
                </div>
                <div style={{ fontWeight: 700, fontSize: '13px', color: '#0f172a', wordBreak: 'break-word' }}>
                  {n.label}
                </div>
                {n.file_path && (
                  <div style={{ color: '#475569', fontSize: '11px', marginTop: '2px', wordBreak: 'break-all' }}>
                    {n.file_path}
                    {n.line_start ? `:${n.line_start}` : ''}
                  </div>
                )}
              </div>
            ),
          },
          style: {
            background: isFixed ? '#f0fdf4' : roleInfo.bg,
            border: `2px solid ${isFixed ? '#16a34a' : roleInfo.border}`,
            borderRadius: '10px',
            padding: '10px',
            width: 245,
            boxShadow: '0 4px 10px rgba(15, 23, 42, 0.08)',
          },
        });
      });
    });

  const flowEdges = rawEdges.map((e, index) => {
    const isInferred = (e.evidence_type || '').toUpperCase() === 'INFERRED';
    const isHighlight = Boolean(e.on_shortest_path);

    return {
      id: String(e.id || `edge-${index}`),
      source: String(e.source),
      target: String(e.target),
      label: e.relation || 'relates_to',
      animated: !isInferred || isHighlight,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: isHighlight ? '#10b981' : isInferred ? '#94a3b8' : '#334155',
      },
      style: {
        stroke: isHighlight ? '#10b981' : isInferred ? '#94a3b8' : '#334155',
        strokeWidth: isHighlight ? 3 : 1.8,
        strokeDasharray: isInferred ? '5 5' : undefined,
      },
      labelStyle: { fontSize: 10, fill: '#334155', fontWeight: 600 },
    };
  });

  return { flowNodes, flowEdges };
}

export default function Graph() {
  const [health, setHealth] = useState(null);

  const [repoUrl, setRepoUrl] = useState('https://github.com/tiangolo/fastapi');
  const [repoData, setRepoData] = useState(null);

  const [selectedIssue, setSelectedIssue] = useState('');
  const [maxHops, setMaxHops] = useState(2);
  const [connectToTarget, setConnectToTarget] = useState('');
  const [rawGraph, setRawGraph] = useState({ nodes: [], edges: [] });
  const [overviewGraph, setOverviewGraph] = useState({ nodes: [], edges: [] });
  const [analysisMeta, setAnalysisMeta] = useState(null);

  const [nodeStatuses, setNodeStatuses] = useState({});
  const [selectedNode, setSelectedNode] = useState(null);
  const [activeTab, setActiveTab] = useState('code');

  const [loading, setLoading] = useState(false);
  const [lastHttpBadge, setLastHttpBadge] = useState('Ready');
  const [error, setError] = useState('');

  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  const refreshHealth = useCallback(async () => {
    try {
      setLastHttpBadge('GET /health');
      const res = await getHealth();
      setHealth(res);
    } catch (err) {
      setHealth({ status: 'offline' });
      setError(`Backend unreachable: ${err.message}`);
    }
  }, []);

  useEffect(() => {
    refreshHealth();
  }, [refreshHealth]);

  useEffect(() => {
    const { flowNodes, flowEdges } = layoutGraphData(rawGraph.nodes, rawGraph.edges, nodeStatuses);
    setNodes(flowNodes);
    setEdges(flowEdges);
  }, [rawGraph, nodeStatuses, setNodes, setEdges]);

  async function handleAnalyzeRepo(e) {
    e.preventDefault();
    if (!repoUrl.trim()) return;
    setLoading(true);
    setError('');
    setLastHttpBadge('POST /analyze-repo');

    try {
      const data = await analyzeRepo(repoUrl.trim(), false);
      const saved = await getNodeStatuses(data.repo_id).catch(() => ({ node_statuses: {} }));
      setNodeStatuses(saved.node_statuses || {});
      setRepoData(data);
      setSelectedNode(null);
      setAnalysisMeta(null);

      if (data.issues?.length > 0) {
        setSelectedIssue(String(data.issues[0].number));
      }

      // Build an initial architectural overview graph from communities & god_nodes
      const overviewNodes = [
        {
          id: 'repo-root',
          label: data.repo_name,
          file_path: `${data.node_count} nodes · ${data.edge_count} edges`,
          role: 'entry',
          hop: 0,
          snippet: `Repository: ${data.repo_url}\nExtracted Edges: ${data.extracted_edge_count}\nInferred Edges: ${data.inferred_edge_count}`,
        },
        ...(data.communities || []).slice(0, 5).map((comm) => ({
          id: comm.id,
          label: `${comm.name} (${comm.node_count})`,
          file_path: (comm.sample_files || [])[0] || comm.name,
          role: 'modify',
          hop: 1,
          snippet: `Module / Folder: ${comm.name}\nSample files:\n${(comm.sample_files || []).join('\n')}`,
        })),
        ...(data.god_nodes || []).slice(0, 4).map((gn, idx) => ({
          id: `god-${idx}`,
          label: gn.split(' (')[0],
          file_path: gn,
          role: 'impact',
          hop: 2,
          snippet: `High-degree architectural hub:\n${gn}`,
        })),
      ];

      const overviewEdges = [
        ...(data.communities || []).slice(0, 5).map((comm, idx) => ({
          id: `e-root-${idx}`,
          source: 'repo-root',
          target: comm.id,
          relation: 'CONTAINS',
          evidence_type: 'EXTRACTED',
        })),
        ...(data.god_nodes || []).slice(0, 4).map((_, idx) => ({
          id: `e-god-${idx}`,
          source: (data.communities || [])[idx % Math.max(1, Math.min(5, (data.communities || []).length))]?.id || 'repo-root',
          target: `god-${idx}`,
          relation: 'HUB_SYMBOL',
          evidence_type: 'INFERRED',
        })),
      ];

      const initialOverview = { nodes: overviewNodes, edges: overviewEdges };
      setOverviewGraph(initialOverview);
      setRawGraph(initialOverview);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleTraceIssue() {
    if (!repoData?.repo_id || !selectedIssue) return;
    setLoading(true);
    setError('');
    setLastHttpBadge('POST /trace-issue');

    try {
      const data = await traceIssue(repoData.repo_id, selectedIssue, maxHops);
      setRawGraph({ nodes: data.nodes || [], edges: data.edges || [] });
      setAnalysisMeta({
        mode: 'issue',
        blast_radius: data.blast_radius,
        keywords: data.matched_keywords || [],
        roadmap: data.roadmap || [],
        comparison: data.plain_llm_comparison || null,
      });
      setSelectedNode((data.nodes || [])[0] || null);
      setActiveTab('roadmap');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRunImpact(targetNodeObj) {
    const targetName = targetNodeObj?.file_path || targetNodeObj?.label;
    if (!repoData?.repo_id || !targetName) return;

    setLoading(true);
    setError('');
    setLastHttpBadge('POST /analyze-impact');

    try {
      const data = await analyzeImpact(
        repoData.repo_id,
        targetName,
        connectToTarget.trim() || null,
        maxHops
      );
      setRawGraph({ nodes: data.nodes || [], edges: data.edges || [] });
      setAnalysisMeta((prev) => ({
        ...prev,
        mode: 'impact',
        blast_radius: data.blast_radius,
        is_god_node: data.is_god_node,
        suggested_test_files: data.suggested_test_files || [],
      }));
      setSelectedNode(data.target_node || null);
      setActiveTab('code');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleStatusChange(nodeId, newStatus) {
    setLastHttpBadge(`PUT /nodes/${nodeId}`);
    setNodeStatuses((prev) => ({ ...prev, [nodeId]: newStatus }));

    if (repoData?.repo_id) {
      try {
        await updateNodeStatus(repoData.repo_id, nodeId, newStatus);
      } catch (err) {
        setError(err.message);
      }
    }
  }

  function handleResetOverview() {
    setRawGraph(overviewGraph);
    setAnalysisMeta(null);
    setSelectedNode(null);
  }

  const onNodeClick = useCallback((_, flowNode) => {
    if (flowNode?.data?.raw) {
      setSelectedNode(flowNode.data.raw);
      setActiveTab('code');
    }
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', fontFamily: 'system-ui, sans-serif', background: '#f8fafc', color: '#0f172a' }}>
      <header style={{ padding: '12px 18px', background: '#0f172a', color: '#f8fafc', display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <strong style={{ fontSize: '16px' }}>RepoGuide Graph Explorer</strong>
          <span
            onClick={refreshHealth}
            title="Click to re-run GET /health"
            style={{
              cursor: 'pointer',
              fontSize: '11px',
              padding: '3px 8px',
              borderRadius: '999px',
              background: health?.status === 'ok' ? '#14532d' : '#7f1d1d',
              color: health?.status === 'ok' ? '#86efac' : '#fecaca',
              fontWeight: 600,
            }}
          >
            {health?.status === 'ok' ? '● GET /health: OK' : '● Backend Offline'}
          </span>
          <span style={{ fontSize: '11px', padding: '3px 8px', borderRadius: '6px', background: '#1e293b', color: '#38bdf8', fontFamily: 'monospace' }}>
            Last: {lastHttpBadge}
          </span>
        </div>

        <form onSubmit={handleAnalyzeRepo} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="https://github.com/owner/repo"
            style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #334155', background: '#1e293b', color: '#fff', width: '270px', fontSize: '13px' }}
          />
          <button
            type="submit"
            disabled={loading}
            style={{ padding: '6px 12px', borderRadius: '6px', border: 'none', background: '#2563eb', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: '13px' }}
          >
            {loading ? 'Working...' : 'POST Index Repo'}
          </button>
        </form>

        {repoData && (
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {(repoData.issues || []).length > 0 && (
              <select
                value={selectedIssue}
                onChange={(e) => setSelectedIssue(e.target.value)}
                style={{ padding: '6px 8px', borderRadius: '6px', background: '#1e293b', color: '#fff', border: '1px solid #334155', maxWidth: '220px', fontSize: '13px' }}
              >
                {repoData.issues.map((iss) => (
                  <option key={iss.number} value={iss.number}>
                    #{iss.number} — {iss.title.slice(0, 38)}
                  </option>
                ))}
              </select>
            )}
            <input
              type="number"
              min="1"
              value={selectedIssue}
              onChange={(e) => setSelectedIssue(e.target.value)}
              placeholder="Issue # (e.g. 12900)"
              style={{ padding: '6px 8px', borderRadius: '6px', background: '#1e293b', color: '#fff', border: '1px solid #334155', width: '145px', fontSize: '13px' }}
            />
            <select
              value={maxHops}
              onChange={(e) => setMaxHops(Number(e.target.value))}
              style={{ padding: '6px 8px', borderRadius: '6px', background: '#1e293b', color: '#fff', border: '1px solid #334155', fontSize: '13px' }}
            >
              <option value={1}>1 Hop</option>
              <option value={2}>2 Hops</option>
              <option value={3}>3 Hops</option>
            </select>
            <button
              type="button"
              onClick={handleTraceIssue}
              disabled={loading || !selectedIssue}
              style={{ padding: '6px 12px', borderRadius: '6px', border: 'none', background: '#dc2626', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: '13px' }}
            >
              POST Trace Issue
            </button>
          </div>
        )}
      </header>

      {error && (
        <div style={{ background: '#fee2e2', color: '#991b1b', padding: '8px 18px', fontSize: '13px', fontWeight: 500 }}>
          Error: {error}
        </div>
      )}

      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        <div style={{ flex: 1, height: '100%', position: 'relative' }}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={onNodeClick}
            fitView
          >
            <Background color="#cbd5e1" gap={18} />
            <Controls />
            <MiniMap zoomable pannable />
          </ReactFlow>

          {/* Top-Left Overview Reset & Blast Radius Pill */}
          <div style={{ position: 'absolute', top: 12, left: 12, display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', zIndex: 5 }}>
            {analysisMeta && overviewGraph.nodes.length > 0 && (
              <button
                type="button"
                onClick={handleResetOverview}
                style={{
                  background: '#0f172a',
                  color: '#f8fafc',
                  border: '1px solid #334155',
                  borderRadius: '8px',
                  padding: '7px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                }}
              >
                ← Back to Repo Overview
              </button>
            )}

            {analysisMeta?.blast_radius && (
              <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '7px 12px', fontSize: '12px', boxShadow: '0 2px 8px rgba(0,0,0,0.08)' }}>
                <strong>Blast Radius:</strong> {analysisMeta.blast_radius.difficulty} ·{' '}
                {analysisMeta.blast_radius.total_impacted_nodes} nodes ·{' '}
                {analysisMeta.blast_radius.files_touched} files
              </div>
            )}
          </div>

          {/* Bottom-Left Graph Legend */}
          <div
            style={{
              position: 'absolute',
              bottom: 14,
              left: 54,
              background: 'rgba(255, 255, 255, 0.95)',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              padding: '8px 12px',
              fontSize: '11px',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '10px',
              alignItems: 'center',
              boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
              zIndex: 5,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: '#ef4444', display: 'inline-block' }} />
              Entry / Target
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: '#f59e0b', display: 'inline-block' }} />
              Modify / Upstream
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: '#3b82f6', display: 'inline-block' }} />
              Downstream Impact
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: '#16a34a', display: 'inline-block' }} />
              Path / Fixed
            </span>
            <span style={{ color: '#475569', borderLeft: '1px solid #cbd5e1', paddingLeft: '8px' }}>
              <strong>Solid:</strong> AST Extracted · <strong>Dashed:</strong> Inferred
            </span>
          </div>
        </div>

        <aside style={{ width: '380px', borderLeft: '1px solid #cbd5e1', background: '#ffffff', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ display: 'flex', borderBottom: '1px solid #e2e8f0' }}>
            {[
              { id: 'code', label: 'Node & PUT' },
              { id: 'roadmap', label: 'PR Roadmap' },
              { id: 'llm', label: 'Graphify vs LLM' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  flex: 1,
                  padding: '10px 6px',
                  border: 'none',
                  borderBottom: activeTab === tab.id ? '2px solid #2563eb' : '2px solid transparent',
                  background: activeTab === tab.id ? '#eff6ff' : '#fff',
                  fontWeight: 600,
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ padding: '14px', overflowY: 'auto', flex: 1, fontSize: '13px' }}>
            {activeTab === 'code' && (
              <>
                {!selectedNode ? (
                  <p style={{ color: '#64748b' }}>
                    Index a repository above, then click any node on the graph canvas to inspect its code, run blast-radius impact, or update its status via PUT.
                  </p>
                ) : (
                  <div>
                    <h3 style={{ margin: '0 0 4px 0', fontSize: '15px' }}>{selectedNode.label}</h3>
                    <div style={{ color: '#475569', fontSize: '12px', marginBottom: '12px', wordBreak: 'break-all' }}>
                      {selectedNode.file_path} {selectedNode.line_start ? `(Line ${selectedNode.line_start})` : ''}
                    </div>

                    <div style={{ background: '#f8fafc', padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '12px' }}>
                      <div style={{ fontWeight: 600, fontSize: '12px', marginBottom: '6px' }}>
                        Update Node Status (PUT):
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        {Object.entries(STATUS_BADGE).map(([key, info]) => (
                          <button
                            key={key}
                            onClick={() => handleStatusChange(selectedNode.id, key)}
                            style={{
                              flex: 1,
                              padding: '5px 6px',
                              borderRadius: '6px',
                              border: (nodeStatuses[selectedNode.id] || 'pending') === key ? `2px solid ${info.color}` : '1px solid #cbd5e1',
                              background: info.bg,
                              color: info.color,
                              fontWeight: 700,
                              fontSize: '11px',
                              cursor: 'pointer',
                            }}
                          >
                            {info.text}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ background: '#f8fafc', padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '12px' }}>
                      <div style={{ fontWeight: 600, fontSize: '12px', marginBottom: '6px' }}>
                        Blast Radius & Shortest Path (POST):
                      </div>
                      <input
                        type="text"
                        value={connectToTarget}
                        onChange={(e) => setConnectToTarget(e.target.value)}
                        placeholder="Optional connect_to file/symbol..."
                        style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', marginBottom: '6px', fontSize: '12px' }}
                      />
                      <button
                        type="button"
                        onClick={() => handleRunImpact(selectedNode)}
                        disabled={loading}
                        style={{ width: '100%', padding: '6px', borderRadius: '6px', border: 'none', background: '#0f172a', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: '12px' }}
                      >
                        Run Impact From This Node
                      </button>
                    </div>

                    <div style={{ fontWeight: 600, fontSize: '12px', marginBottom: '4px' }}>Source Snippet:</div>
                    <pre style={{ background: '#0f172a', color: '#e2e8f0', padding: '10px', borderRadius: '8px', overflowX: 'auto', fontSize: '11px', lineHeight: 1.45 }}>
                      {selectedNode.snippet || 'No snippet preview available for this node.'}
                    </pre>
                  </div>
                )}
              </>
            )}

            {activeTab === 'roadmap' && (
              <div>
                {!analysisMeta?.roadmap?.length ? (
                  <p style={{ color: '#64748b' }}>Run <strong>POST Trace Issue</strong> to generate a graph-grounded PR checklist.</p>
                ) : (
                  analysisMeta.roadmap.map((step) => (
                    <div
                      key={step.order}
                      onClick={() => {
                        const matched = rawGraph.nodes.find((n) => n.file_path === step.file_path);
                        if (matched) {
                          setSelectedNode(matched);
                          setActiveTab('code');
                        }
                      }}
                      title="Click to inspect this node's code and update status"
                      style={{
                        padding: '10px',
                        border: '1px solid #e2e8f0',
                        borderRadius: '8px',
                        marginBottom: '8px',
                        cursor: 'pointer',
                        background: '#f8fafc',
                      }}
                    >
                      <div style={{ fontWeight: 700, color: '#1e293b' }}>
                        {step.order}. {step.title}
                      </div>
                      <div style={{ fontSize: '11px', color: '#2563eb', margin: '3px 0' }}>{step.file_path}</div>
                      <div style={{ fontSize: '12px', color: '#334155' }}>{step.action}</div>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'llm' && (
              <div>
                {!analysisMeta?.comparison ? (
                  <p style={{ color: '#64748b' }}>Run <strong>POST Trace Issue</strong> to compare Graphify traversal vs. a standard LLM.</p>
                ) : (
                  <div>
                    <div style={{ padding: '10px', background: '#eff6ff', borderRadius: '8px', marginBottom: '10px' }}>
                      <strong>Plain-LLM Accuracy Score:</strong> {analysisMeta.comparison.ground_truth_score}%
                      <p style={{ margin: '6px 0 0 0', fontSize: '12px' }}>{analysisMeta.comparison.reasoning_summary}</p>
                    </div>
                    <div style={{ fontWeight: 700, color: '#dc2626', marginBottom: '4px' }}>
                      Hallucinated Paths ({analysisMeta.comparison.hallucinated_files?.length || 0}):
                    </div>
                    <ul style={{ paddingLeft: '18px', marginTop: 0 }}>
                      {(analysisMeta.comparison.hallucinated_files || []).map((f) => (
                        <li key={f} style={{ fontSize: '12px', color: '#991b1b' }}>{f}</li>
                      ))}
                    </ul>
                    <div style={{ fontWeight: 700, color: '#15803d', marginBottom: '4px' }}>
                      Verified Paths ({analysisMeta.comparison.verified_existing_files?.length || 0}):
                    </div>
                    <ul style={{ paddingLeft: '18px', marginTop: 0 }}>
                      {(analysisMeta.comparison.verified_existing_files || []).map((f) => (
                        <li key={f} style={{ fontSize: '12px', color: '#166534' }}>{f}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}