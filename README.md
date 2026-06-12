# Agent OS

A small, event-sourced "agent instance" runtime and dashboard, inspired by
Claude Code's session model. It is a standalone Cloudflare Worker, mounted at
`/agentos`.

This is an MVP. It is intentionally small, but the architecture (event
sourcing, layered policies, pluggable stores) is meant to support the
"advanced features" listed at the bottom without rewrites.

## Running it

```
npm install
npm run dev      # wrangler dev, http://localhost:8787
npm test         # vitest (in-memory EventStore/ArtifactStore, no DO needed)
npm run deploy   # wrangler deploy
```

## Quick start

- `GET /agentos` — dashboard (create agents, view live/completed agents,
  process tree, skills, MCP profiles)
- `GET /agentos/agent/<id>` (client-side route, same page) — agent detail:
  event log, artifacts, attached skills, effective policy, pending approvals,
  and action buttons (pause/resume/kill/complete/rerun/fork/spawn subagent/
  produce artifact/load skill/resolve approval)
- `POST /agentos/api/<action>` — JSON API, proxied to the `AgentOSDO` Durable
  Object. Same actions the dashboard uses (see "API actions" below).
- `GET /` redirects to `/agentos`.
- `GET /health` is unauthenticated and always returns `{ ok: true }`.

If `PROXY_TOKEN` is set (via `wrangler secret put PROXY_TOKEN` or `.dev.vars`
locally), every other request requires `Authorization: Bearer <token>` or an
`x-proxy-token: <token>` header. Leave it unset to run without auth (e.g.
local dev). Note that the dashboard's own `fetch()` calls don't send this
header, so a browser session won't be able to use `/agentos/api/*` while
`PROXY_TOKEN` is set — auth is mainly intended for direct API/curl access.

Agent execution requires one LLM provider key. For local development, put only
the provider you want to use in `.dev.vars`; leave future provider entries
blank.

```
LLM_PROVIDER=gemini
GEMINI_API_KEY=<your gemini key>
GEMINI_MODEL=

# Optional future Anthropic settings:
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=
```

If `LLM_PROVIDER` is unset, Agent OS auto-selects the first provider with a
configured key. If no key is configured, `run_agent` fails with a setup message
instead of defaulting to Anthropic.

## Architecture

### Event sourcing is the source of truth

There is no mutable "agent state" object. Every change to an agent is recorded
as an immutable, append-only event (`events/EventTypes.ts`):

```
AgentCreated, GoalUpdated, SkillLoaded, SubagentSpawned,
ToolCalled, ToolSucceeded, ToolFailed,
ApprovalRequested, ApprovalResolved,
ArtifactProduced,
AgentPaused, AgentResumed, AgentKilled, AgentCompleted
```

`events/AgentReducer.ts` (`reduceAgent(events) -> AgentState | null`) is a
pure function that folds an agent's event log into its current `AgentState`
(see `agents/AgentTypes.ts`): status, goal, attached skills, effective policy,
child agent ids, pending approval, artifacts metadata, and the raw event log
itself (so the dashboard can show a full history).

`events/projections.ts` builds dashboard-friendly views on top of
`AgentState[]`: `splitByLifecycle` (live vs. completed), `buildProcessTree`
(parent/child tree), `toSummary`.

Because everything is derived from events, "rerun" and "fork" are just
"create a new agent with a new event log, optionally referencing the old
agent's id in `lineage`" — no special-cased mutation paths.

### Module map

```
agentos/
  events/          Event types, EventStore interface, reducer, projections
  agents/          AgentTypes, AgentRuntime (business logic), AgentOSDO (Durable Object)
  policies/        ApprovalPolicy (layering/clamping), PermissionResolver (decisions)
  skills/          Skill types, frontmatter parser, registry, sample skill .md files
  artifacts/       ArtifactStore interface + types
  mcp/             MCP profile types + a tiny static registry (stub)
  hooks/           HookEngine (pub/sub on events) — stub for future automation
  dashboard/       views.ts (HTML/JS) + routes.ts (HTTP routing)
  utils/           id generation, timestamps
```

`AgentRuntime` (`agents/AgentRuntime.ts`) is the only place that knows how to
go from "an action" (create agent, pause, spawn subagent, ...) to "one or more
appended events". It depends only on the `EventStore` and `ArtifactStore`
interfaces — no Cloudflare-specific code — so it's covered by plain Vitest
unit tests (`test/agentos-*.spec.ts`) using the in-memory implementations.

### Storage: a single Durable Object

`agents/AgentOSDO.ts` is **one** Durable Object instance (id `"global"`,
binding `AGENT_OS`) that holds *every* agent's events and artifacts in its
SQLite storage:

- `agentos_events (agent_id, seq, data)` — one row per event, JSON-encoded
- `agentos_artifacts (id, agent_id, name, kind, created_at, size_bytes, content)`
  — text artifacts stored inline

It implements `EventStore` and `ArtifactStore` via `this.sql` and wires them
into an `AgentRuntime`. `onRequest` is a flat switch on an "action" name
(taken from the request path) that calls the matching `AgentRuntime` method
and returns JSON.

Single-DO is a deliberate MVP simplification: "list all agents" / "build a
process tree across agents" are simple SQL queries instead of DO-to-DO
fan-out. If this ever needs to shard per-agent, only `SqlEventStore` /
`SqlArtifactStore` and `dashboard/routes.ts` need to change —
`AgentRuntime` and the dashboard are unaffected.

### Dashboard wiring

`dashboard/routes.ts` exports `handleAgentOSRequest(request, env, requestId)`.
It returns `null` for any path that doesn't start with `/agentos` (so
`src/index.ts` can fall through to other routes), serves the dashboard HTML on
`GET /agentos`, and proxies `POST /agentos/api/<action>` to the `AGENT_OS`
Durable Object, forwarding the JSON body and CORS headers.

`dashboard/views.ts` is a single self-contained HTML page with hash-based
client-side routing (`#/` list view, `#/agent/<id>` detail view, `#/skills`).
All data is fetched via `fetch('/agentos/api/<action>', { method: 'POST', body: ... })`.
Styling is a small self-contained dark theme.

### Policies: layering + clamping

`policies/ApprovalPolicy.ts` defines `PolicyRules` (e.g. `allowNetwork`,
`allowFileWrite`, `allowSubagentSpawn`, `maxSubagentDepth`,
`requireApprovalForFileWrite`, `allowedTools`, ...) and
`resolveEffectivePolicy(globalPolicy, skillOverrides[], instanceOverrides, parentEffective)`,
which layers:

1. `DEFAULT_GLOBAL_POLICY` (or a custom global policy passed to `AgentRuntime`)
2. each attached skill's `approval` frontmatter overrides, in order
3. instance-level `policyOverrides` passed to `createAgent`
4. **clamped** to the parent's effective policy via `clampToParent`, if the
   agent has a parent

`clampToParent` enforces "a child agent must never have more permissions than
its parent": it intersects `allowedTools`, ANDs boolean permissions, takes the
`min` of `maxSubagentDepth`, and unions approval requirements. This runs
automatically inside `AgentRuntime.createAgent` whenever `parentAgentId` is
set — both for `spawnSubagent` and any direct `createAgent` call with a
parent.

`policies/PermissionResolver.ts` turns an `EffectivePolicy` + an action into a
decision (`allow` / `require_approval` / `deny`) — used by
`recordToolCall` (tool gating, with `ApprovalRequested` events for actions
that need approval) and `checkSubagentSpawn` (depth/permission gating for
`spawnSubagent`).

### Skills

Skills are markdown files with YAML frontmatter
(`skills/samples/*.md`, parsed by `skills/parser.ts` — a tiny hand-rolled
YAML-subset parser, no external dependency). Frontmatter fields:
`name`, `description`, `imports`, `required_tools`, `execution_mode`,
`approval` (policy overrides), `output_contract`.

Skill `.md` files are bundled as raw text via the wrangler `Text` module rule
in `wrangler.jsonc` (`rules: [{ type: "Text", globs: ["**/*.md"], fallthrough: true }]`)
and the ambient module declaration in `markdown.d.ts`. `skills/SkillRegistry.ts`
imports the bundled files, parses them once, and exposes `listSkills()` /
`getSkill(name)`. For the MVP, skills are **load + display only** — attaching
a skill at agent-creation time applies its `approval` overrides to the
effective policy (see above); `loadSkill` on a running agent records a
`SkillLoaded` event for visibility but does not retroactively change
permissions (rerun/fork with the skill attached at creation if you need that).

### Subagents / process tree

`spawnSubagent(parentAgentId, input)`:

1. checks the parent is `running`
2. checks `checkSubagentSpawn(parent.effectivePolicy, childDepth)` — denies if
   `childDepth > maxSubagentDepth` or `allowSubagentSpawn` is false
3. creates the child via `createAgent` (depth = parent.depth + 1, policy
   clamped to parent)
4. appends `SubagentSpawned` on the parent

`projections.buildProcessTree` turns the flat list of `AgentSummary` into a
parent/child tree for the dashboard.

### Artifacts

`artifacts/ArtifactTypes.ts` / `ArtifactStore.ts`: MVP supports a single kind,
`'text'`. `produceArtifact` stores the content (inline in SQLite for the DO
backend) and appends an `ArtifactProduced` event with metadata (name, kind,
size). The dashboard lets you create a text artifact and view its content.

### Rerun / fork

- **Rerun** (`rerunAgent`): creates a new agent with the same `goal`,
  `attachedSkills`, `mcpProfileId`, and `parentAgentId` as the original, with
  `lineage.rerunOf = originalId`.
- **Fork** (`forkAgent(agentId, extraInstructions?)`): creates a new **root**
  agent (`parentAgentId: null`) with the same skills/profile, goal = original
  goal + optional extra instructions appended, and `lineage.forkedFrom = originalId`.

Both are just `createAgent` calls with a fresh event log — no runtime state is
shared with the original after creation.

## API actions

All via `POST /agentos/api/<action>` with a JSON body. See
`agents/AgentOSDO.ts` for the full switch.

| Action | Body | Notes |
| --- | --- | --- |
| `list_agents` | — | `{ live: AgentSummary[], completed: AgentSummary[] }` |
| `process_tree` | — | `ProcessTreeNode[]` |
| `get_agent` | `{ agentId }` | full `AgentState` incl. event log + artifacts |
| `list_artifacts` | `{ agentId }` | `ArtifactMeta[]` |
| `get_artifact` | `{ artifactId }` | includes `content` |
| `list_skills` / `get_skill` | `{ name }` | from `SkillRegistry` |
| `list_mcp_profiles` / `get_mcp_profile` | `{ profileId }` | from `McpProfileRegistry` |
| `create_agent` | `{ title, goal, parentAgentId?, attachedSkills?, mcpProfileId?, policyOverrides? }` | |
| `update_goal` | `{ agentId, goal }` | |
| `load_skill` | `{ agentId, skillName }` | visibility only, see Skills above |
| `spawn_subagent` | `{ agentId, title, goal, attachedSkills? }` | |
| `pause` / `resume` / `kill` / `complete` | `{ agentId, reason?/summary? }` | |
| `resolve_approval` | `{ agentId, requestId, decision: 'approved'\|'denied' }` | |
| `produce_artifact` | `{ agentId, name, kind: 'text', content }` | |
| `run_agent` | `{ agentId }` | Runs the agent with the configured LLM provider. |
| `rerun` | `{ agentId }` | |
| `fork` | `{ agentId, extraInstructions? }` | |

## Testing

```
npx vitest run test/agentos-reducer.spec.ts test/agentos-policy.spec.ts test/agentos-runtime.spec.ts
```

These run against the in-memory `EventStore`/`ArtifactStore`
(`events/EventStore.ts`, `artifacts/ArtifactStore.ts`) so they don't need a
Durable Object — `AgentRuntime` is fully storage-agnostic.

## What's stubbed / not implemented

These are intentionally left as interfaces, placeholders, or simple registries
so future work can extend the system without restructuring it:

- **MCP server connections** — `mcp/McpProfileRegistry.ts` is a static list
  (`'none'`, `'research-default'`); profiles are attached to agents but no
  actual MCP client/connection exists yet.
- **Hooks / automation** — `hooks/HookEngine.ts` supports registering handlers
  that react to events and may append follow-up events (run once, no
  re-dispatch loop). Currently only `createConsoleLoggingHook` is registered.
  This is the extension point for automatic chaining/merging, cost tracking,
  etc.
- **Cloudflare Workflows / codemode / shell execution** — no agent actually
  *executes* anything yet; `recordToolCall` / `recordToolSuccess` /
  `recordToolFailure` on `AgentRuntime` exist so a future executor can record
  tool activity, but nothing calls them yet.
- **Cost/token tracking** — no fields for this yet; would likely be new event
  types + reducer fields.
- **Agent packs export/import** — not implemented; event logs are already
  JSON-serializable per agent, which is the natural basis for this.
- **Skill dependency graphs / dry-run promotion** — not implemented;
  `SkillFrontmatter.imports` is parsed and stored but unused beyond display.
- **Discord DM control / VM bridge** — out of scope for this module; would be
  a separate caller of the `AgentRuntime`/`AgentOSDO` API actions above.
