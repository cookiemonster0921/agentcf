// AgentOSDO — the single Durable Object backing the Agent OS module.
//
// Phase 2 of the design doc: persistence backend for EventStore/ArtifactStore,
// behind the same interfaces used by the in-memory Phase 1 implementations
// (see events/EventStore.ts, artifacts/ArtifactStore.ts) and AgentRuntime.
//
// Design choice: ONE Durable Object instance (id "global") holds every agent's
// event log, index, and artifacts in its SQLite storage. This makes
// "list all agents" / "build the process tree across agents" simple SQL
// queries instead of requiring DO-to-DO fan-out. If this ever needs to shard
// by agent, only SqlEventStore/SqlArtifactStore and the routing in
// dashboard/routes.ts need to change — AgentRuntime and everything above it
// is unaffected.

import { Agent, type AgentContext } from 'agents';
import type { Env } from '../../types';
import {
	AgentRuntime,
	AgentNotFoundError,
	InvalidStateTransitionError,
	PermissionDeniedError,
	type CreateAgentInput,
	type ProduceArtifactInput,
} from './AgentRuntime';
import type { EventStore } from '../events/EventStore';
import type { AgentEvent } from '../events/EventTypes';
import type { ArtifactStore } from '../artifacts/ArtifactStore';
import type { Artifact, ArtifactKind, ArtifactMeta } from '../artifacts/ArtifactTypes';
import { HookEngine, createConsoleLoggingHook } from '../hooks/HookEngine';
import { listSkills, getSkill } from '../skills/SkillRegistry';
import { listMcpProfiles, getMcpProfile } from '../mcp/McpProfileRegistry';
import { createLLMProviderFromEnv } from '../llm/LLMProvider';
import { createDefaultToolRegistry } from '../tools/ToolRegistry';
import { AgentExecutor } from '../execution/AgentExecutor';

/** The shape of `Agent.sql` — a tagged-template SQL executor over DO SQLite storage. */
type SqlFn = <T = Record<string, string | number | boolean | null>>(strings: TemplateStringsArray, ...values: (string | number | boolean | null)[]) => T[];

/** SQLite-backed EventStore: one row per event, keyed by (agent_id, seq). */
class SqlEventStore implements EventStore {
	constructor(private readonly sql: SqlFn) {}

	async append(event: AgentEvent): Promise<void> {
		this.sql`INSERT INTO agentos_events (agent_id, seq, data) VALUES (${event.agentId}, ${event.seq}, ${JSON.stringify(event)})`;
	}

	async getEvents(agentId: string): Promise<AgentEvent[]> {
		const rows = this.sql<{ data: string }>`SELECT data FROM agentos_events WHERE agent_id = ${agentId} ORDER BY seq ASC`;
		return rows.map(row => JSON.parse(row.data) as AgentEvent);
	}

	async nextSeq(agentId: string): Promise<number> {
		const rows = this.sql<{ max_seq: number | null }>`SELECT MAX(seq) as max_seq FROM agentos_events WHERE agent_id = ${agentId}`;
		return (rows[0]?.max_seq ?? 0) + 1;
	}

	async listAgentIds(): Promise<string[]> {
		const rows = this.sql<{ agent_id: string }>`SELECT DISTINCT agent_id FROM agentos_events`;
		return rows.map(row => row.agent_id);
	}
}

/** SQLite-backed ArtifactStore: text-only artifacts stored inline (MVP). */
class SqlArtifactStore implements ArtifactStore {
	constructor(private readonly sql: SqlFn) {}

	async put(artifact: Artifact): Promise<ArtifactMeta> {
		this.sql`INSERT INTO agentos_artifacts (id, agent_id, name, kind, created_at, size_bytes, content)
			VALUES (${artifact.id}, ${artifact.agentId}, ${artifact.name}, ${artifact.kind}, ${artifact.createdAt}, ${artifact.sizeBytes}, ${artifact.content})`;
		const { content: _content, ...meta } = artifact;
		return meta;
	}

	async get(artifactId: string): Promise<Artifact | null> {
		const rows = this.sql<ArtifactRow>`SELECT * FROM agentos_artifacts WHERE id = ${artifactId}`;
		const row = rows[0];
		return row ? rowToArtifact(row) : null;
	}

	async listByAgent(agentId: string): Promise<ArtifactMeta[]> {
		const rows = this.sql<Omit<ArtifactRow, 'content'>>`SELECT id, agent_id, name, kind, created_at, size_bytes FROM agentos_artifacts WHERE agent_id = ${agentId} ORDER BY created_at ASC`;
		return rows.map(rowToArtifactMeta);
	}
}

interface ArtifactRow {
	id: string;
	agent_id: string;
	name: string;
	kind: string;
	created_at: string;
	size_bytes: number;
	content: string;
}

function rowToArtifactMeta(row: Omit<ArtifactRow, 'content'>): ArtifactMeta {
	return {
		id: row.id,
		agentId: row.agent_id,
		name: row.name,
		kind: row.kind as ArtifactKind,
		createdAt: row.created_at,
		sizeBytes: Number(row.size_bytes),
	};
}

function rowToArtifact(row: ArtifactRow): Artifact {
	return { ...rowToArtifactMeta(row), content: row.content };
}

/** Maps AgentRuntime errors to HTTP status codes. */
function errorResponse(err: unknown): Response {
	if (err instanceof AgentNotFoundError) return jsonResponse({ error: err.message }, 404);
	if (err instanceof PermissionDeniedError) return jsonResponse({ error: err.message }, 403);
	if (err instanceof InvalidStateTransitionError) return jsonResponse({ error: err.message }, 409);
	const message = err instanceof Error ? err.message : 'Internal error';
	return jsonResponse({ error: message }, 400);
}

function jsonResponse(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

export class AgentOSDO extends Agent<Env, Record<string, never>> {
	initialState: Record<string, never> = {};

	private runtime: AgentRuntime;
	private executor: AgentExecutor;

	constructor(ctx: AgentContext, env: Env) {
		super(ctx, env);

		this.sql`CREATE TABLE IF NOT EXISTS agentos_events (
			agent_id TEXT NOT NULL,
			seq INTEGER NOT NULL,
			data TEXT NOT NULL,
			PRIMARY KEY (agent_id, seq)
		)`;
		this.sql`CREATE TABLE IF NOT EXISTS agentos_artifacts (
			id TEXT PRIMARY KEY,
			agent_id TEXT NOT NULL,
			name TEXT NOT NULL,
			kind TEXT NOT NULL,
			created_at TEXT NOT NULL,
			size_bytes INTEGER NOT NULL,
			content TEXT NOT NULL
		)`;

		const hooks = new HookEngine();
		hooks.register(createConsoleLoggingHook());

		// Wrap `this.sql` in a generic arrow function — `.bind()` would lose its
		// generic type parameter and no longer satisfy SqlFn.
		const sql: SqlFn = <T = Record<string, string | number | boolean | null>>(strings: TemplateStringsArray, ...values: (string | number | boolean | null)[]) =>
			this.sql<T>(strings, ...values);
		this.runtime = new AgentRuntime(new SqlEventStore(sql), new SqlArtifactStore(sql), hooks);
		this.executor = new AgentExecutor(this.runtime, createLLMProviderFromEnv(env), createDefaultToolRegistry());
	}

	async onRequest(req: Request): Promise<Response> {
		const url = new URL(req.url);
		const action = url.pathname.replace(/^\/+/, '');

		let body: Record<string, unknown> = {};
		if (req.method === 'POST') {
			try {
				body = (await req.json()) as Record<string, unknown>;
			} catch {
				return jsonResponse({ error: 'Invalid JSON body' }, 400);
			}
		}

		try {
			switch (action) {
				// -- listings / queries --------------------------------------------
				case 'list_agents':
					return jsonResponse(await this.runtime.listAgentsByLifecycle());
				case 'process_tree':
					return jsonResponse(await this.runtime.getProcessTree());
				case 'get_agent':
					return jsonResponse(await this.runtime.getAgent(requireString(body, 'agentId')));
				case 'list_artifacts': {
					const agent = await this.runtime.getAgent(requireString(body, 'agentId'));
					return jsonResponse(agent.artifacts);
				}
				case 'get_artifact': {
					const artifact = await this.runtime.getArtifact(requireString(body, 'artifactId'));
					if (!artifact) return jsonResponse({ error: 'Artifact not found' }, 404);
					return jsonResponse(artifact);
				}
				case 'list_skills':
					return jsonResponse(listSkills());
				case 'get_skill': {
					const skill = getSkill(requireString(body, 'name'));
					if (!skill) return jsonResponse({ error: 'Skill not found' }, 404);
					return jsonResponse(skill);
				}
				case 'list_mcp_profiles':
					return jsonResponse(listMcpProfiles());
				case 'get_mcp_profile':
					return jsonResponse(getMcpProfile((body.profileId as string) ?? null));

				// -- lifecycle / mutations -------------------------------------------
				case 'create_agent':
					return jsonResponse(await this.runtime.createAgent(body as unknown as CreateAgentInput));
				case 'update_goal':
					return jsonResponse(await this.runtime.updateGoal(requireString(body, 'agentId'), requireString(body, 'goal')));
				case 'load_skill':
					return jsonResponse(await this.runtime.loadSkill(requireString(body, 'agentId'), requireString(body, 'skillName')));
				case 'spawn_subagent':
					return jsonResponse(
						await this.runtime.spawnSubagent(requireString(body, 'agentId'), {
							title: requireString(body, 'title'),
							goal: requireString(body, 'goal'),
							attachedSkills: (body.attachedSkills as string[]) ?? undefined,
							mcpProfileId: (body.mcpProfileId as string | null) ?? undefined,
						}),
					);
				case 'pause':
					return jsonResponse(await this.runtime.pauseAgent(requireString(body, 'agentId')));
				case 'resume':
					return jsonResponse(await this.runtime.resumeAgent(requireString(body, 'agentId')));
				case 'resolve_approval':
					return jsonResponse(
						await this.runtime.resolveApproval(requireString(body, 'agentId'), requireString(body, 'requestId'), requireString(body, 'decision') as 'approved' | 'denied'),
					);
				case 'kill':
					return jsonResponse(await this.runtime.killAgent(requireString(body, 'agentId'), body.reason as string | undefined));
				case 'complete':
					return jsonResponse(await this.runtime.completeAgent(requireString(body, 'agentId'), body.summary as string | undefined));
				case 'produce_artifact':
					return jsonResponse(await this.runtime.produceArtifact(requireString(body, 'agentId'), body as unknown as ProduceArtifactInput));
				case 'run_agent':
					return jsonResponse(await this.executor.run(requireString(body, 'agentId')));
				case 'rerun':
					return jsonResponse(await this.runtime.rerunAgent(requireString(body, 'agentId')));
				case 'fork':
					return jsonResponse(await this.runtime.forkAgent(requireString(body, 'agentId'), body.extraInstructions as string | undefined));

				default:
					return jsonResponse({ error: `Unknown action: ${action}` }, 404);
			}
		} catch (err) {
			return errorResponse(err);
		}
	}
}

function requireString(body: Record<string, unknown>, key: string): string {
	const value = body[key];
	if (typeof value !== 'string' || !value) {
		throw new Error(`"${key}" is required`);
	}
	return value;
}
