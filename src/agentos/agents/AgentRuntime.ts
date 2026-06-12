// AgentRuntime — the single entry point for all agent lifecycle operations.
//
// Every method here either appends one or more events to the EventStore and
// returns the freshly-reduced AgentState, or throws. There is no separate
// mutable "current state" — state is always derived via AgentReducer.
//
// This class has no Cloudflare-specific dependencies; it is wrapped by
// AgentOSDO (the Durable Object) which supplies a SQLite-backed EventStore
// and ArtifactStore.

import type { EventStore } from '../events/EventStore';
import { reduceAgent } from '../events/AgentReducer';
import { buildProcessTree, splitByLifecycle, toSummary } from '../events/projections';
import type { AgentEvent, AgentCreatedEvent } from '../events/EventTypes';
import type { ArtifactStore } from '../artifacts/ArtifactStore';
import type { Artifact, ArtifactKind, ArtifactMeta } from '../artifacts/ArtifactTypes';
import { HookEngine } from '../hooks/HookEngine';
import { generateId } from '../utils/ids';
import { now } from '../utils/time';
import {
	DEFAULT_GLOBAL_POLICY,
	resolveEffectivePolicy,
	type EffectivePolicy,
	type GlobalPolicy,
	type PolicyRules,
} from '../policies/ApprovalPolicy';
import { checkSubagentSpawn, checkToolCall } from '../policies/PermissionResolver';
import { getSkill } from '../skills/SkillRegistry';
import type { AgentLineage, AgentState, AgentSummary, ProcessTreeNode } from './AgentTypes';

export class AgentNotFoundError extends Error {
	constructor(agentId: string) {
		super(`Agent not found: ${agentId}`);
		this.name = 'AgentNotFoundError';
	}
}

export class PermissionDeniedError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'PermissionDeniedError';
	}
}

export class InvalidStateTransitionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'InvalidStateTransitionError';
	}
}

export interface CreateAgentInput {
	title: string;
	goal: string;
	parentAgentId?: string | null;
	attachedSkills?: string[];
	mcpProfileId?: string | null;
	policyOverrides?: Partial<PolicyRules>;
	lineage?: AgentLineage;
}

export interface ProduceArtifactInput {
	name: string;
	kind: ArtifactKind;
	content: string;
}

/** Distributive Omit — `Omit` over a union loses member-specific fields, so we re-derive it per member. */
type EventInput<T extends AgentEvent> = T extends AgentEvent ? Omit<T, 'id' | 'agentId' | 'seq' | 'createdAt'> : never;

export class AgentRuntime {
	constructor(
		private readonly store: EventStore,
		private readonly artifacts: ArtifactStore,
		private readonly hooks: HookEngine = new HookEngine(),
		private readonly globalPolicy: GlobalPolicy = DEFAULT_GLOBAL_POLICY,
	) {}

	// -- internal helpers -----------------------------------------------------

	private async getState(agentId: string): Promise<AgentState> {
		const events = await this.store.getEvents(agentId);
		const state = reduceAgent(events);
		if (!state) throw new AgentNotFoundError(agentId);
		return state;
	}

	/** Append a new event (with id/seq/createdAt filled in) and run hooks. */
	private async appendEvent<T extends AgentEvent>(agentId: string, partial: EventInput<T>): Promise<T> {
		const seq = await this.store.nextSeq(agentId);
		const event = { id: generateId('evt'), agentId, seq, createdAt: now(), ...partial } as unknown as T;
		await this.store.append(event);
		const extra = await this.hooks.dispatch(event);
		for (const extraEvent of extra) await this.store.append(extraEvent);
		return event;
	}

	// -- creation / lineage ----------------------------------------------------

	async createAgent(input: CreateAgentInput): Promise<AgentState> {
		const agentId = generateId('agent');
		const parentAgentId = input.parentAgentId ?? null;
		const attachedSkills = input.attachedSkills ?? [];
		const policyOverrides = input.policyOverrides ?? {};

		let depth = 0;
		let parentEffective: EffectivePolicy | null = null;
		if (parentAgentId) {
			const parent = await this.getState(parentAgentId);
			depth = parent.depth + 1;
			parentEffective = parent.effectivePolicy;
		}

		const skillOverrides = attachedSkills
			.map(name => getSkill(name)?.frontmatter.approval)
			.filter((o): o is Partial<PolicyRules> => !!o);

		const effectivePolicy = resolveEffectivePolicy(this.globalPolicy, skillOverrides, policyOverrides, parentEffective);

		await this.appendEvent<AgentCreatedEvent>(agentId, {
			type: 'AgentCreated',
			title: input.title,
			goal: input.goal,
			parentAgentId,
			depth,
			attachedSkills,
			mcpProfileId: input.mcpProfileId ?? null,
			policyOverrides,
			effectivePolicy,
			lineage: input.lineage ?? {},
		});

		return this.getState(agentId);
	}

	/** Rerun: a new instance with the same goal and skills, tied to the same parent. */
	async rerunAgent(agentId: string): Promise<AgentState> {
		const original = await this.getState(agentId);
		return this.createAgent({
			title: original.title,
			goal: original.goal,
			parentAgentId: original.parentAgentId,
			attachedSkills: [...original.attachedSkills],
			mcpProfileId: original.mcpProfileId,
			lineage: { rerunOf: agentId },
		});
	}

	/** Fork: a new, independent (root) instance with copied metadata plus optional new instructions. */
	async forkAgent(agentId: string, extraInstructions?: string): Promise<AgentState> {
		const original = await this.getState(agentId);
		const goal = extraInstructions ? `${original.goal}\n\n${extraInstructions}` : original.goal;
		return this.createAgent({
			title: `${original.title} (fork)`,
			goal,
			parentAgentId: null,
			attachedSkills: [...original.attachedSkills],
			mcpProfileId: original.mcpProfileId,
			lineage: { forkedFrom: agentId },
		});
	}

	// -- goal / skills ----------------------------------------------------------

	async updateGoal(agentId: string, goal: string): Promise<AgentState> {
		await this.appendEvent(agentId, { type: 'GoalUpdated', goal });
		return this.getState(agentId);
	}

	/**
	 * Record that a skill has been loaded. Note: for the MVP, the agent's
	 * effectivePolicy is fixed at creation time — loading a skill later is
	 * recorded for visibility but does not retroactively change permissions.
	 * Fork/rerun with the skill attached at creation time if policy effects
	 * are needed.
	 */
	async loadSkill(agentId: string, skillName: string): Promise<AgentState> {
		if (!getSkill(skillName)) {
			throw new Error(`Unknown skill: ${skillName}`);
		}
		await this.appendEvent(agentId, { type: 'SkillLoaded', skillName });
		return this.getState(agentId);
	}

	// -- subagents ----------------------------------------------------------------

	async spawnSubagent(parentAgentId: string, input: { title: string; goal: string; attachedSkills?: string[]; mcpProfileId?: string | null }): Promise<{ parent: AgentState; child: AgentState }> {
		const parent = await this.getState(parentAgentId);
		if (parent.status !== 'running') {
			throw new InvalidStateTransitionError(`Cannot spawn a subagent from agent in status "${parent.status}"`);
		}

		const childDepth = parent.depth + 1;
		const decision = checkSubagentSpawn(parent.effectivePolicy, childDepth);
		if (decision === 'deny') {
			throw new PermissionDeniedError(
				`Spawning a subagent at depth ${childDepth} is not permitted (maxSubagentDepth=${parent.effectivePolicy.maxSubagentDepth}, allowSubagentSpawn=${parent.effectivePolicy.allowSubagentSpawn})`,
			);
		}

		// createAgent resolves the child's effective policy clamped to the
		// parent's, enforcing "child never has more permissions than parent".
		const child = await this.createAgent({
			title: input.title,
			goal: input.goal,
			parentAgentId,
			attachedSkills: input.attachedSkills ?? [],
			mcpProfileId: input.mcpProfileId ?? parent.mcpProfileId,
		});

		await this.appendEvent(parentAgentId, {
			type: 'SubagentSpawned',
			childAgentId: child.id,
			title: child.title,
			goal: child.goal,
		});

		return { parent: await this.getState(parentAgentId), child };
	}

	// -- lifecycle ----------------------------------------------------------------

	async pauseAgent(agentId: string): Promise<AgentState> {
		const state = await this.getState(agentId);
		if (state.status !== 'running') {
			throw new InvalidStateTransitionError(`Cannot pause agent in status "${state.status}"`);
		}
		await this.appendEvent(agentId, { type: 'AgentPaused' });
		return this.getState(agentId);
	}

	async resumeAgent(agentId: string): Promise<AgentState> {
		const state = await this.getState(agentId);
		if (state.status !== 'paused') {
			throw new InvalidStateTransitionError(`Cannot resume agent in status "${state.status}"`);
		}
		await this.appendEvent(agentId, { type: 'AgentResumed' });
		return this.getState(agentId);
	}

	async killAgent(agentId: string, reason?: string): Promise<AgentState> {
		const state = await this.getState(agentId);
		if (state.status === 'completed' || state.status === 'killed') {
			throw new InvalidStateTransitionError(`Cannot kill agent in status "${state.status}"`);
		}
		await this.appendEvent(agentId, { type: 'AgentKilled', reason: reason ?? null });
		return this.getState(agentId);
	}

	async completeAgent(agentId: string, summary?: string): Promise<AgentState> {
		const state = await this.getState(agentId);
		if (state.status !== 'running' && state.status !== 'paused') {
			throw new InvalidStateTransitionError(`Cannot complete agent in status "${state.status}"`);
		}
		await this.appendEvent(agentId, { type: 'AgentCompleted', summary: summary ?? null });
		return this.getState(agentId);
	}

	// -- tool calls / approvals ----------------------------------------------------

	/**
	 * Record a tool call request. If the effective policy denies the tool,
	 * throws. If it requires approval, an ApprovalRequested event is recorded
	 * instead of ToolCalled and `callId` is null.
	 */
	async recordToolCall(agentId: string, toolName: string, input: unknown): Promise<{ state: AgentState; callId: string | null }> {
		const state = await this.getState(agentId);
		const decision = checkToolCall(state.effectivePolicy, toolName);
		if (decision === 'deny') {
			throw new PermissionDeniedError(`Tool "${toolName}" is not permitted by this agent's policy`);
		}
		if (decision === 'require_approval') {
			await this.appendEvent(agentId, {
				type: 'ApprovalRequested',
				requestId: generateId('approval'),
				action: `tool_call:${toolName}`,
				reason: `Tool "${toolName}" requires approval`,
			});
			return { state: await this.getState(agentId), callId: null };
		}
		const callId = generateId('call');
		await this.appendEvent(agentId, { type: 'ToolCalled', callId, toolName, input });
		return { state: await this.getState(agentId), callId };
	}

	async recordToolSuccess(agentId: string, callId: string, output: unknown): Promise<AgentState> {
		await this.appendEvent(agentId, { type: 'ToolSucceeded', callId, output });
		return this.getState(agentId);
	}

	async recordToolFailure(agentId: string, callId: string, error: string): Promise<AgentState> {
		await this.appendEvent(agentId, { type: 'ToolFailed', callId, error });
		return this.getState(agentId);
	}

	/** The agent itself is asking for human approval before continuing — appends `ApprovalRequested`. */
	async requestAgentApproval(agentId: string, reason: string): Promise<AgentState> {
		const state = await this.getState(agentId);
		if (state.status !== 'running') {
			throw new InvalidStateTransitionError(`Cannot request approval for agent in status "${state.status}"`);
		}
		await this.appendEvent(agentId, {
			type: 'ApprovalRequested',
			requestId: generateId('approval'),
			action: 'agent_requested',
			reason,
		});
		return this.getState(agentId);
	}

	async resolveApproval(agentId: string, requestId: string, decision: 'approved' | 'denied'): Promise<AgentState> {
		const state = await this.getState(agentId);
		if (state.status !== 'awaiting_approval' || state.pendingApproval?.requestId !== requestId) {
			throw new InvalidStateTransitionError(`No pending approval "${requestId}" on agent ${agentId}`);
		}
		await this.appendEvent(agentId, { type: 'ApprovalResolved', requestId, decision });
		return this.getState(agentId);
	}

	// -- artifacts ----------------------------------------------------------------

	async produceArtifact(agentId: string, input: ProduceArtifactInput): Promise<{ state: AgentState; artifact: ArtifactMeta }> {
		await this.getState(agentId); // ensures the agent exists
		const artifact: Artifact = {
			id: generateId('artifact'),
			agentId,
			name: input.name,
			kind: input.kind,
			createdAt: now(),
			sizeBytes: input.content.length,
			content: input.content,
		};
		const meta = await this.artifacts.put(artifact);
		await this.appendEvent(agentId, {
			type: 'ArtifactProduced',
			artifactId: artifact.id,
			name: artifact.name,
			kind: artifact.kind,
			sizeBytes: artifact.sizeBytes,
		});
		return { state: await this.getState(agentId), artifact: meta };
	}

	async getArtifact(artifactId: string) {
		return this.artifacts.get(artifactId);
	}

	// -- execution ----------------------------------------------------------------

	/** Record that the execution engine is starting a run for this agent — appends `ExecutionStarted`. */
	async recordExecutionStarted(agentId: string): Promise<AgentState> {
		const state = await this.getState(agentId);
		if (state.status !== 'running') {
			throw new InvalidStateTransitionError(`Cannot start execution for agent in status "${state.status}"`);
		}
		await this.appendEvent(agentId, { type: 'ExecutionStarted' });
		return this.getState(agentId);
	}

	/** Record that the execution engine stopped due to an error — appends `ExecutionFailed`. */
	async recordExecutionFailed(agentId: string, error: string): Promise<AgentState> {
		await this.appendEvent(agentId, { type: 'ExecutionFailed', error });
		return this.getState(agentId);
	}

	// -- queries ----------------------------------------------------------------

	async getAgent(agentId: string): Promise<AgentState> {
		return this.getState(agentId);
	}

	async listAgents(): Promise<AgentSummary[]> {
		const ids = await this.store.listAgentIds();
		const states = await Promise.all(ids.map(id => this.getState(id)));
		return states.map(toSummary).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
	}

	async listAgentsByLifecycle(): Promise<{ live: AgentSummary[]; completed: AgentSummary[] }> {
		return splitByLifecycle(await this.listAgents());
	}

	async getProcessTree(): Promise<ProcessTreeNode[]> {
		return buildProcessTree(await this.listAgents());
	}
}
