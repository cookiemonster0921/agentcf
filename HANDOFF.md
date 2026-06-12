# Handoff: Agent OS — standalone project

## Focus for next session
Continuing work on **Agent OS**, a standalone Cloudflare Workers project at
`/Users/shujiang/agentos`. It was just extracted from the `claude-proxy`
repo (`/Users/shujiang/Documents/claude-proxy`) into its own project in this
session.

## Where things stand

### `/Users/shujiang/agentos` (new standalone project — not yet a git repo)
- A small, event-sourced "agent instance" runtime + dashboard, inspired by
  Claude Code's session model. Mounted at `/agentos`.
- Full architecture/feature docs: [README.md](file:///Users/shujiang/agentos/README.md)
  (covers event types, module map, policy layering/clamping, skills,
  subagents/process tree, artifacts, rerun/fork, full API action table,
  testing instructions, and "what's stubbed").
- Structure:
  - `src/index.ts` — minimal Worker entry (routes `/agentos*`, `/health`,
    `/` redirects to `/agentos`, optional `PROXY_TOKEN` bearer auth)
  - `src/types.ts` — minimal `Env`/`CORS_HEADERS`/`jsonResponse`/`jsonError`
  - `src/agentos/` — the full module (events, agents, policies, skills,
    artifacts, mcp, hooks, dashboard, utils) — unchanged internals from the
    original claude-proxy version
  - `test/agentos-*.spec.ts` — 33 vitest tests, all passing
  - `package.json`, `tsconfig.json`, `wrangler.jsonc`, `vitest.config.js` —
    new standalone configs (Worker name `agentos`, single `AgentOSDO`
    Durable Object, migration tag `v1`, `.md` Text module rule for skills)
- **Verified working this session:**
  - `npx tsc --noEmit` clean (only pre-existing node_modules type-decl noise,
    unrelated to this project)
  - `npx vitest run` → 33/33 pass
  - `wrangler dev` smoke test on port 8800: `/health`, `create_agent`,
    `list_agents`, `GET /agentos` (dashboard HTML) all returned correctly
    with no `PROXY_TOKEN` set
  - `npm install` already run — `node_modules/` present

### `/Users/shujiang/Documents/claude-proxy` (cleanup of old location)
- All Agent OS code/wiring fully removed:
  - Deleted `src/agentos/` and `test/agentos-*.spec.ts`
  - Reverted `AGENT_OS` DO binding + `v3` migration + `.md` Text rule from
    `wrangler.jsonc`
  - Reverted `AGENT_OS` field from `src/types.ts`
  - Reverted `/agentos` route, import, and DO export from `src/index.ts`
- Confirmed clean: `tsc --noEmit` shows only pre-existing unrelated errors;
  the 6 failing tests in `test/index.spec.js` are **pre-existing** (8 fail
  on a clean `git stash`, unrelated to this work — auth/401 issues from
  other in-progress changes to `LAUNCHER_DO`/Discord routing in that repo).
- claude-proxy still has substantial unrelated uncommitted work in progress
  (LauncherDO, Discord ops interactions, Oracle/GCE/Modal/Northflank scripts,
  router design docs, etc.) — **do not touch these** unless asked; they are
  a separate, unrelated effort by the user.

## Not yet done / open items
- `/Users/shujiang/agentos` has **no git repo yet** — consider `git init` +
  initial commit if the user wants version control.
- No `.dev.vars` / secrets set up for the new project (none needed currently
  — `PROXY_TOKEN` is optional and unset).
- The original spec's "example seed data / demo flow" deliverable was
  exercised manually via curl during smoke testing but not persisted as a
  script or documented demo sequence in the README. Could be added if
  wanted (create agent → spawn subagent → produce artifact →
  pause/resume/complete → rerun).
- Known limitation (documented in README): if `PROXY_TOKEN` is set, the
  dashboard's own browser `fetch()` calls can't attach the auth header, so
  the dashboard becomes unusable in a browser while auth is enabled. Auth is
  intended for direct API/curl access only in that case.
- Not implemented (stubs only, see README "What's stubbed" section): MCP
  server connections, tool/code execution, cost/token tracking, agent pack
  export/import, hooks beyond console logging.

## Suggested skills
- None of the project's slash-commands/skills are directly relevant to
  "extract a module into a new project" type work already done. For next
  steps, consider:
  - If setting up version control / CI for the new repo: any
    repo-bootstrapping or `git`-related skill available in this environment.
  - If deploying: a Cloudflare Workers deployment skill, if one exists.
  - If continuing feature work (e.g. implementing the stubbed MCP/tool
    execution pieces): no special skill needed — straightforward TypeScript
    implementation following the existing `AgentRuntime` patterns described
    in the README.

## Key facts worth remembering
- Cloudflare `Agent` base class (`agents` npm package) calls `this.sql` in
  its own constructor via `_ensureSchema()` — so it's safe for `AgentOSDO`'s
  constructor to also run `this.sql\`CREATE TABLE...\`` synchronously after
  `super(ctx, env)`. This was verified by reading
  `node_modules/agents/dist/index.js`.
- claude-proxy's `.dev.vars` has a duplicate/empty `PROXY_TOKEN=` line above
  the real one — when reading it for testing, use
  `grep "^PROXY_TOKEN=" .dev.vars | tail -1 | cut -d= -f2-`.
