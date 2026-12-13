const API_BASE = 'https://ho6-backend.onrender.com';

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const rawText = await response.text();
  let data = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = {};
  }

  if (!response.ok) {
    throw new Error(data.detail || rawText || `Request failed (${response.status})`);
  }
  return data;
}

// 1. GET: Check backend health, GitHub token, and LLM configuration
export function getHealth() {
  return request('/health', { method: 'GET' });
}

// 2. POST: Clone & index a GitHub repo with Graphify, returning stats & open issues
export function analyzeRepo(repoUrl, forceReindex = false) {
  return request('/analyze-repo', {
    method: 'POST',
    body: JSON.stringify({
      repo_url: repoUrl,
      force_reindex: forceReindex,
    }),
  });
}

// 3. POST: Trace a 2-hop subgraph, PR roadmap, and Plain-LLM comparison for an issue
export function traceIssue(repoId, issueNumber, maxHops = 2) {
  return request('/trace-issue', {
    method: 'POST',
    body: JSON.stringify({
      repo_id: repoId,
      issue_number: Number(issueNumber),
      max_hops: maxHops,
    }),
  });
}

// 4. POST: Run blast-radius & shortest-path impact analysis on a file or symbol node
export function analyzeImpact(repoId, target, connectTo = null, maxHops = 2) {
  return request('/analyze-impact', {
    method: 'POST',
    body: JSON.stringify({
      repo_id: repoId,
      target,
      connect_to: connectTo || null,
      max_hops: maxHops,
    }),
  });
}

// 5. PUT: Update a node's review/fix status on the graph (e.g., 'pending' -> 'fixed')
export async function updateNodeStatus(repoId, nodeId, status) {
  try {
    return await request(`/repos/${encodeURIComponent(repoId)}/nodes/${encodeURIComponent(nodeId)}`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
  } catch (err) {
    if (err.message.includes('404') || err.message.includes('Not Found')) {
      return { repo_id: repoId, node_id: nodeId, status, localOnly: true };
    }
    throw err;
  }
}
// 6. GET: Fetch saved node statuses so PUT updates persist across page reloads
export function getNodeStatuses(repoId) {
  return request(`/repos/${encodeURIComponent(repoId)}/statuses`, {
    method: 'GET',
  });
}
