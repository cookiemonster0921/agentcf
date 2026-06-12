// Agent OS dashboard — a single-page, no-build-step HTML/JS view.
//
// All data comes from POST /agentos/api/<action> (see dashboard/routes.ts),
// which proxies straight to AgentOSDO. Hash-based routing: "#/" is the
// agent list, "#/agent/<id>" is the detail view.

export function getAgentOSDashboardHtml(): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agent OS</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;background:#0d1117;color:#c9d1d9;min-height:100vh;padding:24px}
  a{color:#58a6ff;text-decoration:none}
  a:hover{text-decoration:underline}
  h1{font-size:18px;color:#58a6ff;margin-bottom:4px}
  h2{font-size:14px;color:#e6edf3;margin:0 0 8px}
  .subtitle{color:#6e7681;margin-bottom:20px;font-size:12px}
  .section{margin-bottom:24px;background:#161b22;border:1px solid #30363d;border-radius:6px;padding:14px}
  .section-title{color:#8b949e;font-size:11px;text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px;border-bottom:1px solid #21262d;padding-bottom:6px}
  table{width:100%;border-collapse:collapse}
  th{text-align:left;color:#6e7681;font-weight:normal;font-size:11px;padding:6px 8px;border-bottom:1px solid #21262d}
  td{padding:7px 8px;border-bottom:1px solid #161b22;vertical-align:top}
  tr:hover td{background:#1c2128}
  .pill{display:inline-block;padding:1px 6px;border-radius:10px;font-size:11px;font-weight:600}
  .pill-running{background:#1a3a1a;color:#3fb950}
  .pill-paused{background:#3a3310;color:#d29922}
  .pill-awaiting_approval{background:#3a2a10;color:#f0883e}
  .pill-waiting_for_approval{background:#3a2a10;color:#f0883e}
  .pill-completed{background:#1a2a3a;color:#58a6ff}
  .pill-killed{background:#3a1a1a;color:#f85149}
  .pill-error{background:#3a1a1a;color:#f85149}
  .pill-failed{background:#3a1a1a;color:#f85149}
  .pill-idle{background:#21262d;color:#8b949e}
  button,.btn{font-family:inherit;font-size:11px;background:#21262d;color:#c9d1d9;border:1px solid #30363d;border-radius:4px;padding:4px 8px;cursor:pointer}
  button:hover,.btn:hover{background:#30363d}
  button:disabled{opacity:.4;cursor:not-allowed}
  input,textarea,select{font-family:inherit;font-size:12px;background:#0d1117;color:#c9d1d9;border:1px solid #30363d;border-radius:4px;padding:5px 7px;width:100%}
  label{display:block;color:#8b949e;font-size:11px;margin:8px 0 3px}
  .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .actions{display:flex;gap:6px;flex-wrap:wrap}
  .tree{margin-left:0}
  .tree ul{list-style:none;margin-left:18px;border-left:1px dashed #30363d;padding-left:12px}
  .tree li{margin:4px 0}
  .muted{color:#6e7681}
  .skill-card{border:1px solid #21262d;border-radius:6px;padding:8px;margin-bottom:8px}
  .skill-name{color:#d29922;font-weight:600}
  .artifact{border:1px solid #21262d;border-radius:6px;padding:8px;margin-bottom:8px}
  pre{white-space:pre-wrap;word-break:break-word;background:#0d1117;border:1px solid #21262d;border-radius:4px;padding:8px;max-height:300px;overflow:auto}
  .error{color:#f85149;padding:10px;background:#1c1010;border-radius:6px;margin:10px 0}
  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
  @media(max-width:800px){.grid2{grid-template-columns:1fr}}
</style>
</head>
<body>
<h1>Agent OS</h1>
<p class="subtitle">Event-sourced agent instances. <a href="#/">Agents</a> · <a href="#/skills">Skills</a></p>
<div id="app"><p class="muted">Loading…</p></div>

<script>
const STATUS_LABEL = {
  running: 'running', paused: 'paused', awaiting_approval: 'awaiting approval',
  completed: 'completed', killed: 'killed', error: 'error',
  idle: 'idle', waiting_for_approval: 'waiting for approval', failed: 'failed'
};

async function api(action, body) {
  const res = await fetch('/agentos/api/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function statusPill(status) {
  return '<span class="pill pill-' + status + '">' + (STATUS_LABEL[status] || status) + '</span>';
}

function fmtTime(iso) {
  return iso ? iso.replace('T', ' ').replace(/\\.\\d+Z$/, 'Z') : '';
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

window.addEventListener('hashchange', render);
window.addEventListener('DOMContentLoaded', render);

async function render() {
  const app = document.getElementById('app');
  const hash = location.hash.replace(/^#/, '') || '/';
  try {
    if (hash === '/' || hash === '') {
      app.innerHTML = await renderAgentList();
      bindAgentListEvents();
    } else if (hash === '/skills') {
      app.innerHTML = await renderSkills();
    } else if (hash.startsWith('/agent/')) {
      const agentId = decodeURIComponent(hash.slice('/agent/'.length));
      app.innerHTML = await renderAgentDetail(agentId);
      bindAgentDetailEvents(agentId);
    } else {
      app.innerHTML = '<div class="error">Unknown route: ' + escapeHtml(hash) + '</div>';
    }
  } catch (err) {
    app.innerHTML = '<div class="error">' + escapeHtml(err.message) + '</div>';
  }
}

// ---------------------------------------------------------------------------
// Agent list + create form + process tree
// ---------------------------------------------------------------------------

function agentRow(agent) {
  return '<tr>' +
    '<td><a href="#/agent/' + encodeURIComponent(agent.id) + '">' + escapeHtml(agent.title) + '</a></td>' +
    '<td>' + statusPill(agent.status) + '</td>' +
    '<td>' + statusPill(agent.executionStatus) + '</td>' +
    '<td class="muted">' + agent.depth + '</td>' +
    '<td class="muted">' + (agent.parentAgentId ? '<a href="#/agent/' + encodeURIComponent(agent.parentAgentId) + '">' + escapeHtml(agent.parentAgentId) + '</a>' : '—') + '</td>' +
    '<td class="muted">' + fmtTime(agent.createdAt) + '</td>' +
    '<td class="muted">' + fmtTime(agent.updatedAt) + '</td>' +
  '</tr>';
}

function treeNode(node) {
  const a = node.agent;
  let html = '<li><a href="#/agent/' + encodeURIComponent(a.id) + '">' + escapeHtml(a.title) + '</a> ' + statusPill(a.status) + '</li>';
  if (node.children && node.children.length) {
    html += '<ul>' + node.children.map(treeNode).join('') + '</ul>';
  }
  return html;
}

async function renderAgentList() {
  const [{ live, completed }, tree, skills, profiles] = await Promise.all([
    api('list_agents'),
    api('process_tree'),
    api('list_skills'),
    api('list_mcp_profiles'),
  ]);

  const skillOptions = skills.map(s => '<label><input type="checkbox" class="skill-cb" value="' + escapeHtml(s.frontmatter.name) + '"> ' + escapeHtml(s.frontmatter.name) + '</label>').join('');
  const profileOptions = profiles.map(p => '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) + '</option>').join('');

  return '' +
    '<div class="section">' +
      '<div class="section-title">Create Agent</div>' +
      '<label>Title</label><input id="new-title" placeholder="e.g. Research the Q3 roadmap">' +
      '<label>Goal</label><textarea id="new-goal" rows="2" placeholder="What should this agent accomplish?"></textarea>' +
      '<label>Skills</label><div class="row">' + (skillOptions || '<span class="muted">none registered</span>') + '</div>' +
      '<label>MCP profile</label><select id="new-profile">' + profileOptions + '</select>' +
      '<div class="row" style="margin-top:10px"><button id="create-agent-btn">Create agent</button></div>' +
    '</div>' +

    '<div class="grid2">' +
      '<div class="section">' +
        '<div class="section-title">Live agents (' + live.length + ')</div>' +
        '<table><tr><th>Title</th><th>Status</th><th>Exec</th><th>Depth</th><th>Parent</th><th>Created</th><th>Updated</th></tr>' +
          (live.map(agentRow).join('') || '<tr><td class="muted" colspan="7">none</td></tr>') +
        '</table>' +
      '</div>' +
      '<div class="section">' +
        '<div class="section-title">Completed agents (' + completed.length + ')</div>' +
        '<table><tr><th>Title</th><th>Status</th><th>Exec</th><th>Depth</th><th>Parent</th><th>Created</th><th>Updated</th></tr>' +
          (completed.map(agentRow).join('') || '<tr><td class="muted" colspan="7">none</td></tr>') +
        '</table>' +
      '</div>' +
    '</div>' +

    '<div class="section">' +
      '<div class="section-title">Process tree</div>' +
      '<div class="tree"><ul>' + (tree.map(treeNode).join('') || '<li class="muted">no agents yet</li>') + '</ul></div>' +
    '</div>';
}

function bindAgentListEvents() {
  const btn = document.getElementById('create-agent-btn');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const title = document.getElementById('new-title').value.trim();
    const goal = document.getElementById('new-goal').value.trim();
    const attachedSkills = [...document.querySelectorAll('.skill-cb:checked')].map(el => el.value);
    const mcpProfileId = document.getElementById('new-profile').value;
    if (!title || !goal) { alert('Title and goal are required'); return; }
    btn.disabled = true;
    try {
      const agent = await api('create_agent', { title, goal, attachedSkills, mcpProfileId });
      location.hash = '#/agent/' + encodeURIComponent(agent.id);
    } catch (err) {
      alert(err.message);
      btn.disabled = false;
    }
  });
}

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

async function renderSkills() {
  const skills = await api('list_skills');
  return '<div class="section"><div class="section-title">Skills</div>' +
    skills.map(s => {
      const fm = s.frontmatter;
      return '<div class="skill-card">' +
        '<div class="skill-name">' + escapeHtml(fm.name) + '</div>' +
        '<div class="muted">' + escapeHtml(fm.description) + '</div>' +
        '<div class="muted">execution_mode: ' + escapeHtml(fm.execution_mode || '—') + '</div>' +
        '<div class="muted">required_tools: ' + escapeHtml((fm.required_tools || []).join(', ') || '—') + '</div>' +
        '<div class="muted">imports: ' + escapeHtml((fm.imports || []).join(', ') || '—') + '</div>' +
        '<div class="muted">output_contract: ' + escapeHtml(fm.output_contract || '—') + '</div>' +
        '<details><summary class="muted">body</summary><pre>' + escapeHtml(s.body) + '</pre></details>' +
      '</div>';
    }).join('') +
  '</div>';
}

// ---------------------------------------------------------------------------
// Agent detail
// ---------------------------------------------------------------------------

function eventRow(event) {
  const { id, agentId, seq, createdAt, type, ...rest } = event;
  return '<tr><td class="muted">' + seq + '</td><td class="muted">' + fmtTime(createdAt) + '</td><td>' + escapeHtml(type) + '</td>' +
    '<td class="muted"><pre style="max-height:80px">' + escapeHtml(JSON.stringify(rest)) + '</pre></td></tr>';
}

function artifactCard(agentId, artifact) {
  return '<div class="artifact">' +
    '<div class="row"><b>' + escapeHtml(artifact.name) + '</b> <span class="muted">(' + artifact.kind + ', ' + artifact.sizeBytes + ' bytes, ' + fmtTime(artifact.createdAt) + ')</span> ' +
    '<button class="view-artifact-btn" data-id="' + escapeHtml(artifact.id) + '">view</button></div>' +
    '<pre class="artifact-content" data-id="' + escapeHtml(artifact.id) + '" style="display:none"></pre>' +
  '</div>';
}

async function renderAgentDetail(agentId) {
  const agent = await api('get_agent', { agentId });
  const skills = await api('list_skills');

  const actions = [];
  if (agent.status === 'running') {
    actions.push('<button data-action="run-agent">Run agent</button>');
    actions.push('<button data-action="pause">Pause</button>');
    actions.push('<button data-action="kill">Kill</button>');
    actions.push('<button data-action="complete">Complete</button>');
  }
  if (agent.status === 'paused') {
    actions.push('<button data-action="resume">Resume</button>');
    actions.push('<button data-action="kill">Kill</button>');
  }
  if (agent.status === 'awaiting_approval') {
    actions.push('<button data-action="approve">Approve</button>');
    actions.push('<button data-action="deny">Deny</button>');
    actions.push('<button data-action="kill">Kill</button>');
  }
  actions.push('<button data-action="rerun">Rerun</button>');
  actions.push('<button data-action="fork">Fork</button>');

  const skillOptions = skills.map(s => '<label><input type="checkbox" class="sub-skill-cb" value="' + escapeHtml(s.frontmatter.name) + '"> ' + escapeHtml(s.frontmatter.name) + '</label>').join('');

  const policy = agent.effectivePolicy;
  const policyRows = Object.keys(policy).map(k => '<tr><td>' + escapeHtml(k) + '</td><td class="muted">' + escapeHtml(JSON.stringify(policy[k])) + '</td></tr>').join('');

  return '' +
    '<p><a href="#/">&larr; back to agents</a></p>' +
    '<div class="section">' +
      '<div class="row" style="justify-content:space-between">' +
        '<h2>' + escapeHtml(agent.title) + ' ' + statusPill(agent.status) + ' ' + statusPill(agent.executionStatus) + '</h2>' +
        '<div class="actions">' + actions.join('') + '</div>' +
      '</div>' +
      '<p class="muted">id: ' + escapeHtml(agent.id) + ' · depth: ' + agent.depth + ' · parent: ' + (agent.parentAgentId ? '<a href="#/agent/' + encodeURIComponent(agent.parentAgentId) + '">' + escapeHtml(agent.parentAgentId) + '</a>' : '—') + '</p>' +
      (agent.lineage && (agent.lineage.forkedFrom || agent.lineage.rerunOf)
        ? '<p class="muted">lineage: ' + (agent.lineage.forkedFrom ? 'forked from <a href="#/agent/' + encodeURIComponent(agent.lineage.forkedFrom) + '">' + escapeHtml(agent.lineage.forkedFrom) + '</a> ' : '') + (agent.lineage.rerunOf ? 'rerun of <a href="#/agent/' + encodeURIComponent(agent.lineage.rerunOf) + '">' + escapeHtml(agent.lineage.rerunOf) + '</a>' : '') + '</p>'
        : '') +
      '<label>Goal</label>' +
      '<div class="row"><textarea id="goal-input" rows="2">' + escapeHtml(agent.goal) + '</textarea></div>' +
      '<div class="row" style="margin-top:6px"><button data-action="update-goal">Update goal</button></div>' +
      (agent.summary ? '<p class="muted">summary: ' + escapeHtml(agent.summary) + '</p>' : '') +
      (agent.pendingApproval ? '<p class="error">Pending approval: ' + escapeHtml(agent.pendingApproval.action) + ' — ' + escapeHtml(agent.pendingApproval.reason) + '</p>' : '') +
      (agent.executionStatus === 'failed' && agent.lastError ? '<p class="error">Last execution error: ' + escapeHtml(agent.lastError) + '</p>' : '') +
    '</div>' +

    '<div class="grid2">' +
      '<div class="section">' +
        '<div class="section-title">Effective policy</div>' +
        '<table>' + policyRows + '</table>' +
      '</div>' +
      '<div class="section">' +
        '<div class="section-title">Attached skills / MCP</div>' +
        '<p>Skills: ' + (agent.attachedSkills.length ? escapeHtml(agent.attachedSkills.join(', ')) : '<span class="muted">none</span>') + '</p>' +
        '<p>MCP profile: ' + escapeHtml(agent.mcpProfileId || 'none') + '</p>' +
        '<label>Load skill</label>' +
        '<div class="row"><select id="load-skill-select">' + skills.map(s => '<option value="' + escapeHtml(s.frontmatter.name) + '">' + escapeHtml(s.frontmatter.name) + '</option>').join('') + '</select>' +
        '<button data-action="load-skill">Load</button></div>' +
      '</div>' +
    '</div>' +

    '<div class="section">' +
      '<div class="section-title">Spawn subagent</div>' +
      '<label>Title</label><input id="sub-title" placeholder="Subagent title">' +
      '<label>Goal</label><textarea id="sub-goal" rows="2" placeholder="Subagent goal"></textarea>' +
      '<label>Skills</label><div class="row">' + (skillOptions || '<span class="muted">none registered</span>') + '</div>' +
      '<div class="row" style="margin-top:6px"><button data-action="spawn">Spawn subagent</button></div>' +
    '</div>' +

    '<div class="section">' +
      '<div class="section-title">Artifacts (' + agent.artifacts.length + ')</div>' +
      (agent.artifacts.map(a => artifactCard(agent.id, a)).join('') || '<p class="muted">none</p>') +
      '<label>New text artifact name</label><input id="artifact-name" placeholder="e.g. report.md">' +
      '<label>Content</label><textarea id="artifact-content" rows="3"></textarea>' +
      '<div class="row" style="margin-top:6px"><button data-action="produce-artifact">Produce artifact</button></div>' +
    '</div>' +

    '<div class="section">' +
      '<div class="section-title">Event log (' + agent.events.length + ')</div>' +
      '<table><tr><th>#</th><th>Time</th><th>Type</th><th>Detail</th></tr>' +
        agent.events.slice().reverse().map(eventRow).join('') +
      '</table>' +
    '</div>';
}

function bindAgentDetailEvents(agentId) {
  document.querySelectorAll('[data-action]').forEach(el => {
    el.addEventListener('click', async () => {
      const action = el.getAttribute('data-action');
      try {
        switch (action) {
          case 'run-agent': {
            el.disabled = true;
            const original = el.textContent;
            el.textContent = 'Running…';
            try {
              await api('run_agent', { agentId });
            } finally {
              el.disabled = false;
              el.textContent = original;
            }
            break;
          }
          case 'pause': await api('pause', { agentId }); break;
          case 'resume': await api('resume', { agentId }); break;
          case 'kill': await api('kill', { agentId, reason: 'manual stop from dashboard' }); break;
          case 'complete': await api('complete', { agentId, summary: 'manually completed from dashboard' }); break;
          case 'approve': {
            const agent = await api('get_agent', { agentId });
            await api('resolve_approval', { agentId, requestId: agent.pendingApproval.requestId, decision: 'approved' });
            break;
          }
          case 'deny': {
            const agent = await api('get_agent', { agentId });
            await api('resolve_approval', { agentId, requestId: agent.pendingApproval.requestId, decision: 'denied' });
            break;
          }
          case 'rerun': {
            const newAgent = await api('rerun', { agentId });
            location.hash = '#/agent/' + encodeURIComponent(newAgent.id);
            return;
          }
          case 'fork': {
            const extra = prompt('Optional extra instructions for the fork:', '');
            const newAgent = await api('fork', { agentId, extraInstructions: extra || undefined });
            location.hash = '#/agent/' + encodeURIComponent(newAgent.id);
            return;
          }
          case 'update-goal': {
            const goal = document.getElementById('goal-input').value;
            await api('update_goal', { agentId, goal });
            break;
          }
          case 'load-skill': {
            const skillName = document.getElementById('load-skill-select').value;
            await api('load_skill', { agentId, skillName });
            break;
          }
          case 'spawn': {
            const title = document.getElementById('sub-title').value.trim();
            const goal = document.getElementById('sub-goal').value.trim();
            const attachedSkills = [...document.querySelectorAll('.sub-skill-cb:checked')].map(c => c.value);
            if (!title || !goal) { alert('Title and goal are required'); return; }
            await api('spawn_subagent', { agentId, title, goal, attachedSkills });
            break;
          }
          case 'produce-artifact': {
            const name = document.getElementById('artifact-name').value.trim();
            const content = document.getElementById('artifact-content').value;
            if (!name) { alert('Artifact name is required'); return; }
            await api('produce_artifact', { agentId, name, kind: 'text', content });
            break;
          }
        }
        render();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  document.querySelectorAll('.view-artifact-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const pre = document.querySelector('.artifact-content[data-id="' + id + '"]');
      if (pre.style.display !== 'none') { pre.style.display = 'none'; return; }
      const artifact = await api('get_artifact', { artifactId: id });
      pre.textContent = artifact.content;
      pre.style.display = 'block';
    });
  });
}
</script>
</body>
</html>`;
}
