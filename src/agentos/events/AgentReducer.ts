// AgentReducer — pure projection from an event log to AgentState.
//
// This is the *only* place agent state is computed. Nothing else should
// hold a separate mutable copy of "current agent state" — always re-derive
// from events (or trust a freshly-derived AgentState returned by AgentRuntime).

import type { AgentEvent } from './EventTypes';
import type { AgentState } from '../agents/AgentTypes';

/**
 * Reduce an ordered event log into the current AgentState.
 * Returns `null` if the log is empty or doesn't start with AgentCreated.
 */
export function reduceAgent(events: AgentEvent[]): AgentState | null {
	if (events.length === 0) return null;
	const created = events[0];
	if (created.type !== 'AgentCreated') {
		throw new Error(`Event log for agent ${created.agentId} does not start with AgentCreated`);
	}

	let state: AgentState = {
		id: created.agentId,
		parentAgentId: created.parentAgentId,
		depth: created.depth,
		title: created.title,
		goal: created.goal,
		status: 'running',
		createdAt: created.createdAt,
		updatedAt: created.createdAt,
		finishedAt: null,
		attachedSkills: [...created.attachedSkills],
		mcpProfileId: created.mcpProfileId,
		effectivePolicy: created.effectivePolicy,
		lineage: { ...created.lineage },
		pendingApproval: null,
		summary: null,
		executionStatus: 'idle',
		lastError: null,
		events: [],
		artifacts: [],
		childAgentIds: [],
	};

	for (const event of events) {
		state = applyEvent(state, event);
	}
	return state;
}

function applyEvent(state: AgentState, event: AgentEvent): AgentState {
	const next: AgentState = { ...state, events: [...state.events, event], updatedAt: event.createdAt };

	switch (event.type) {
		case 'AgentCreated':
			// Initial fields are seeded before this loop runs; nothing further to apply.
			break;

		case 'GoalUpdated':
			next.goal = event.goal;
			break;

		case 'SkillLoaded':
			if (!next.attachedSkills.includes(event.skillName)) {
				next.attachedSkills = [...next.attachedSkills, event.skillName];
			}
			break;

		case 'SubagentSpawned':
			next.childAgentIds = [...next.childAgentIds, event.childAgentId];
			break;

		case 'ToolCalled':
		case 'ToolSucceeded':
		case 'ToolFailed':
			// Visible only via the event log; no derived-state change.
			break;

		case 'ApprovalRequested':
			next.status = 'awaiting_approval';
			next.executionStatus = 'waiting_for_approval';
			next.pendingApproval = {
				requestId: event.requestId,
				action: event.action,
				reason: event.reason,
				requestedAt: event.createdAt,
			};
			break;

		case 'ApprovalResolved':
			next.pendingApproval = null;
			if (next.status === 'awaiting_approval') {
				next.status = event.decision === 'approved' ? 'running' : 'paused';
			}
			next.executionStatus = event.decision === 'approved' ? 'running' : 'idle';
			break;

		case 'ArtifactProduced':
			next.artifacts = [
				...next.artifacts,
				{
					id: event.artifactId,
					agentId: event.agentId,
					name: event.name,
					kind: event.kind,
					createdAt: event.createdAt,
					sizeBytes: event.sizeBytes,
				},
			];
			break;

		case 'AgentPaused':
			next.status = 'paused';
			break;

		case 'AgentResumed':
			next.status = 'running';
			break;

		case 'AgentKilled':
			next.status = 'killed';
			next.finishedAt = event.createdAt;
			break;

		case 'AgentCompleted':
			next.status = 'completed';
			next.finishedAt = event.createdAt;
			next.summary = event.summary;
			next.executionStatus = 'completed';
			break;

		case 'ExecutionStarted':
			next.executionStatus = 'running';
			next.lastError = null;
			break;

		case 'ExecutionFailed':
			next.executionStatus = 'failed';
			next.lastError = event.error;
			break;
	}

	return next;
}
