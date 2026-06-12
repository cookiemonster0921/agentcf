import { describe, it, expect } from 'vitest';
import { reduceAgent } from '../src/agentos/events/AgentReducer';
import type { AgentCreatedEvent, AgentEvent } from '../src/agentos/events/EventTypes';
import { DEFAULT_GLOBAL_POLICY } from '../src/agentos/policies/ApprovalPolicy';

function createdEvent(overrides: Partial<AgentCreatedEvent> = {}): AgentCreatedEvent {
	return {
		id: 'evt_1',
		agentId: 'agent_1',
		seq: 1,
		createdAt: '2026-01-01T00:00:00.000Z',
		type: 'AgentCreated',
		title: 'Test agent',
		goal: 'Do the thing',
		parentAgentId: null,
		depth: 0,
		attachedSkills: [],
		mcpProfileId: null,
		policyOverrides: {},
		effectivePolicy: DEFAULT_GLOBAL_POLICY.rules,
		lineage: {},
		...overrides,
	};
}

describe('reduceAgent', () => {
	it('returns null for an empty event log', () => {
		expect(reduceAgent([])).toBeNull();
	});

	it('throws if the log does not start with AgentCreated', () => {
		const events: AgentEvent[] = [{ id: 'evt_1', agentId: 'agent_1', seq: 1, createdAt: 'now', type: 'AgentPaused' }];
		expect(() => reduceAgent(events)).toThrow();
	});

	it('derives initial state from AgentCreated', () => {
		const state = reduceAgent([createdEvent()]);
		expect(state).not.toBeNull();
		expect(state!.id).toBe('agent_1');
		expect(state!.status).toBe('running');
		expect(state!.goal).toBe('Do the thing');
		expect(state!.artifacts).toEqual([]);
		expect(state!.childAgentIds).toEqual([]);
	});

	it('applies GoalUpdated', () => {
		const state = reduceAgent([createdEvent(), { id: 'evt_2', agentId: 'agent_1', seq: 2, createdAt: 't2', type: 'GoalUpdated', goal: 'New goal' }]);
		expect(state!.goal).toBe('New goal');
	});

	it('applies SkillLoaded without duplicates', () => {
		const skillEvent: AgentEvent = { id: 'evt_2', agentId: 'agent_1', seq: 2, createdAt: 't2', type: 'SkillLoaded', skillName: 'browser-research' };
		const state = reduceAgent([createdEvent(), skillEvent, { ...skillEvent, id: 'evt_3', seq: 3 }]);
		expect(state!.attachedSkills).toEqual(['browser-research']);
	});

	it('applies SubagentSpawned', () => {
		const state = reduceAgent([
			createdEvent(),
			{ id: 'evt_2', agentId: 'agent_1', seq: 2, createdAt: 't2', type: 'SubagentSpawned', childAgentId: 'agent_2', title: 'Child', goal: 'Child goal' },
		]);
		expect(state!.childAgentIds).toEqual(['agent_2']);
	});

	it('applies ArtifactProduced', () => {
		const state = reduceAgent([
			createdEvent(),
			{ id: 'evt_2', agentId: 'agent_1', seq: 2, createdAt: 't2', type: 'ArtifactProduced', artifactId: 'artifact_1', name: 'report.md', kind: 'text', sizeBytes: 42 },
		]);
		expect(state!.artifacts).toHaveLength(1);
		expect(state!.artifacts[0]).toMatchObject({ id: 'artifact_1', name: 'report.md', sizeBytes: 42 });
	});

	it('handles pause/resume lifecycle', () => {
		const events: AgentEvent[] = [
			createdEvent(),
			{ id: 'evt_2', agentId: 'agent_1', seq: 2, createdAt: 't2', type: 'AgentPaused' },
		];
		expect(reduceAgent(events)!.status).toBe('paused');

		events.push({ id: 'evt_3', agentId: 'agent_1', seq: 3, createdAt: 't3', type: 'AgentResumed' });
		expect(reduceAgent(events)!.status).toBe('running');
	});

	it('handles approval request/resolution', () => {
		const events: AgentEvent[] = [
			createdEvent(),
			{ id: 'evt_2', agentId: 'agent_1', seq: 2, createdAt: 't2', type: 'ApprovalRequested', requestId: 'approval_1', action: 'tool_call:fetch_page', reason: 'network access' },
		];
		let state = reduceAgent(events)!;
		expect(state.status).toBe('awaiting_approval');
		expect(state.pendingApproval?.requestId).toBe('approval_1');

		events.push({ id: 'evt_3', agentId: 'agent_1', seq: 3, createdAt: 't3', type: 'ApprovalResolved', requestId: 'approval_1', decision: 'approved' });
		state = reduceAgent(events)!;
		expect(state.status).toBe('running');
		expect(state.pendingApproval).toBeNull();
	});

	it('handles kill and complete as terminal states', () => {
		const killed = reduceAgent([createdEvent(), { id: 'evt_2', agentId: 'agent_1', seq: 2, createdAt: 't2', type: 'AgentKilled', reason: 'manual' }]);
		expect(killed!.status).toBe('killed');
		expect(killed!.finishedAt).toBe('t2');

		const completed = reduceAgent([createdEvent(), { id: 'evt_2', agentId: 'agent_1', seq: 2, createdAt: 't2', type: 'AgentCompleted', summary: 'done' }]);
		expect(completed!.status).toBe('completed');
		expect(completed!.summary).toBe('done');
	});
});
