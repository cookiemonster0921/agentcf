// Cross-agent projections — derived views that span multiple agents' event
// logs (e.g. the process tree). These take an already-reduced list of
// AgentStates/AgentSummaries as input; they do not touch the EventStore
// directly so they stay easy to test.

import type { AgentState, AgentSummary, AgentStatus, ProcessTreeNode } from '../agents/AgentTypes';

const LIVE_STATUSES: AgentStatus[] = ['running', 'paused', 'awaiting_approval'];
const COMPLETED_STATUSES: AgentStatus[] = ['completed', 'killed', 'error'];

export function isLive(status: AgentStatus): boolean {
	return LIVE_STATUSES.includes(status);
}

export function isCompleted(status: AgentStatus): boolean {
	return COMPLETED_STATUSES.includes(status);
}

/** Split a flat list of agents into "live" and "completed" buckets for the dashboard. */
export function splitByLifecycle(agents: AgentSummary[]): { live: AgentSummary[]; completed: AgentSummary[] } {
	const live: AgentSummary[] = [];
	const completed: AgentSummary[] = [];
	for (const agent of agents) {
		(isLive(agent.status) ? live : completed).push(agent);
	}
	return { live, completed };
}

/**
 * Build the process tree across *all* agents. A parent's own
 * SubagentSpawned events only give direct children; the full tree requires
 * this index over every agent's parentAgentId.
 */
export function buildProcessTree(agents: AgentSummary[]): ProcessTreeNode[] {
	const nodes = new Map<string, ProcessTreeNode>();
	for (const agent of agents) {
		nodes.set(agent.id, { agent, children: [] });
	}

	const roots: ProcessTreeNode[] = [];
	for (const agent of agents) {
		const node = nodes.get(agent.id)!;
		const parent = agent.parentAgentId ? nodes.get(agent.parentAgentId) : undefined;
		if (parent) {
			parent.children.push(node);
		} else {
			roots.push(node);
		}
	}

	const byCreatedAt = (a: ProcessTreeNode, b: ProcessTreeNode) => a.agent.createdAt.localeCompare(b.agent.createdAt);
	const sortRecursive = (node: ProcessTreeNode) => {
		node.children.sort(byCreatedAt);
		node.children.forEach(sortRecursive);
	};
	roots.sort(byCreatedAt);
	roots.forEach(sortRecursive);

	return roots;
}

/** Convenience: extract just the AgentSummary (instance fields) from full AgentState objects. */
export function toSummary(state: AgentState): AgentSummary {
	const { events: _events, artifacts: _artifacts, childAgentIds: _childAgentIds, ...summary } = state;
	return summary;
}
