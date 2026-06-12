import { describe, it, expect, beforeEach } from 'vitest';
import { AgentRuntime, PermissionDeniedError, InvalidStateTransitionError } from '../src/agentos/agents/AgentRuntime';
import { InMemoryEventStore } from '../src/agentos/events/EventStore';
import { InMemoryArtifactStore } from '../src/agentos/artifacts/ArtifactStore';
import { DEFAULT_GLOBAL_POLICY, type GlobalPolicy } from '../src/agentos/policies/ApprovalPolicy';
import { buildProcessTree, splitByLifecycle } from '../src/agentos/events/projections';

function newRuntime(globalPolicy?: GlobalPolicy) {
	return new AgentRuntime(new InMemoryEventStore(), new InMemoryArtifactStore(), undefined, globalPolicy);
}

describe('AgentRuntime.createAgent', () => {
	it('creates a root agent at depth 0 with the global policy', async () => {
		const runtime = newRuntime();
		const agent = await runtime.createAgent({ title: 'Root', goal: 'Investigate things' });
		expect(agent.depth).toBe(0);
		expect(agent.parentAgentId).toBeNull();
		expect(agent.status).toBe('running');
		expect(agent.effectivePolicy).toEqual(DEFAULT_GLOBAL_POLICY.rules);
	});

	it('applies skill policy overrides from attached skills', async () => {
		const runtime = newRuntime();
		const agent = await runtime.createAgent({ title: 'Drafter', goal: 'Draft an email', attachedSkills: ['email-draft'] });
		// email-draft.md sets allowNetwork: false and requireApprovalForFileWrite: true
		expect(agent.effectivePolicy.allowNetwork).toBe(false);
		expect(agent.effectivePolicy.requireApprovalForFileWrite).toBe(true);
	});
});

describe('AgentRuntime.spawnSubagent', () => {
	it('increments depth and records the relationship in both directions', async () => {
		const runtime = newRuntime();
		const root = await runtime.createAgent({ title: 'Root', goal: 'Coordinate' });
		const { parent, child } = await runtime.spawnSubagent(root.id, { title: 'Child', goal: 'Sub task' });

		expect(child.depth).toBe(1);
		expect(child.parentAgentId).toBe(root.id);
		expect(parent.childAgentIds).toContain(child.id);
	});

	it('enforces maxSubagentDepth from the global policy', async () => {
		const runtime = newRuntime({ rules: { ...DEFAULT_GLOBAL_POLICY.rules, maxSubagentDepth: 1 } });
		const root = await runtime.createAgent({ title: 'Root', goal: 'Coordinate' });
		const { child } = await runtime.spawnSubagent(root.id, { title: 'Child', goal: 'Sub task' });

		await expect(runtime.spawnSubagent(child.id, { title: 'Grandchild', goal: 'Too deep' })).rejects.toThrow(PermissionDeniedError);
	});

	it('clamps a child policy so it never exceeds the parent (permission monotonicity)', async () => {
		const runtime = newRuntime();
		const root = await runtime.createAgent({ title: 'Root', goal: 'Coordinate', policyOverrides: { allowNetwork: false } });
		expect(root.effectivePolicy.allowNetwork).toBe(false);

		// Even if a child explicitly asks for more, it cannot exceed the parent.
		const child = await runtime.createAgent({
			title: 'Child',
			goal: 'Sub task',
			parentAgentId: root.id,
			policyOverrides: { allowNetwork: true },
		});
		expect(child.effectivePolicy.allowNetwork).toBe(false);
	});

	it('refuses to spawn from a non-running agent', async () => {
		const runtime = newRuntime();
		const root = await runtime.createAgent({ title: 'Root', goal: 'Coordinate' });
		await runtime.pauseAgent(root.id);
		await expect(runtime.spawnSubagent(root.id, { title: 'Child', goal: 'Sub task' })).rejects.toThrow(InvalidStateTransitionError);
	});
});

describe('AgentRuntime lifecycle transitions', () => {
	it('pause -> resume -> complete', async () => {
		const runtime = newRuntime();
		const agent = await runtime.createAgent({ title: 'Root', goal: 'Coordinate' });

		const paused = await runtime.pauseAgent(agent.id);
		expect(paused.status).toBe('paused');

		const resumed = await runtime.resumeAgent(agent.id);
		expect(resumed.status).toBe('running');

		const completed = await runtime.completeAgent(agent.id, 'all done');
		expect(completed.status).toBe('completed');
		expect(completed.summary).toBe('all done');
		expect(completed.finishedAt).not.toBeNull();
	});

	it('rejects invalid transitions', async () => {
		const runtime = newRuntime();
		const agent = await runtime.createAgent({ title: 'Root', goal: 'Coordinate' });
		await expect(runtime.resumeAgent(agent.id)).rejects.toThrow(InvalidStateTransitionError);

		await runtime.killAgent(agent.id, 'manual stop');
		await expect(runtime.killAgent(agent.id)).rejects.toThrow(InvalidStateTransitionError);
	});
});

describe('AgentRuntime.produceArtifact', () => {
	it('stores artifact content and records ArtifactProduced', async () => {
		const runtime = newRuntime();
		const agent = await runtime.createAgent({ title: 'Root', goal: 'Coordinate' });
		const { state, artifact } = await runtime.produceArtifact(agent.id, { name: 'report.md', kind: 'text', content: '# Report\n\nDone.' });

		expect(state.artifacts).toHaveLength(1);
		expect(artifact.sizeBytes).toBe('# Report\n\nDone.'.length);

		const fetched = await runtime.getArtifact(artifact.id);
		expect(fetched?.content).toBe('# Report\n\nDone.');
	});
});

describe('AgentRuntime.rerunAgent / forkAgent', () => {
	let runtime: AgentRuntime;

	beforeEach(() => {
		runtime = newRuntime();
	});

	it('rerun creates a new instance with the same goal/skills under the same parent', async () => {
		const root = await runtime.createAgent({ title: 'Root', goal: 'Coordinate' });
		const original = await runtime.createAgent({ title: 'Worker', goal: 'Do work', parentAgentId: root.id, attachedSkills: ['browser-research'] });

		const rerun = await runtime.rerunAgent(original.id);
		expect(rerun.id).not.toBe(original.id);
		expect(rerun.goal).toBe(original.goal);
		expect(rerun.attachedSkills).toEqual(original.attachedSkills);
		expect(rerun.parentAgentId).toBe(root.id);
		expect(rerun.lineage.rerunOf).toBe(original.id);
	});

	it('fork creates an independent root instance with optional extra instructions', async () => {
		const root = await runtime.createAgent({ title: 'Root', goal: 'Coordinate' });
		const original = await runtime.createAgent({ title: 'Worker', goal: 'Do work', parentAgentId: root.id });

		const fork = await runtime.forkAgent(original.id, 'Focus on Q3 only.');
		expect(fork.parentAgentId).toBeNull();
		expect(fork.goal).toContain('Do work');
		expect(fork.goal).toContain('Focus on Q3 only.');
		expect(fork.lineage.forkedFrom).toBe(original.id);
	});
});

describe('projections', () => {
	it('splitByLifecycle and buildProcessTree reflect spawned subagents', async () => {
		const runtime = newRuntime();
		const root = await runtime.createAgent({ title: 'Root', goal: 'Coordinate' });
		const { child } = await runtime.spawnSubagent(root.id, { title: 'Child', goal: 'Sub task' });
		await runtime.completeAgent(child.id, 'done');

		const agents = await runtime.listAgents();
		const { live, completed } = splitByLifecycle(agents);
		expect(live.map(a => a.id)).toEqual([root.id]);
		expect(completed.map(a => a.id)).toEqual([child.id]);

		const tree = buildProcessTree(agents);
		expect(tree).toHaveLength(1);
		expect(tree[0].agent.id).toBe(root.id);
		expect(tree[0].children).toHaveLength(1);
		expect(tree[0].children[0].agent.id).toBe(child.id);
	});
});
