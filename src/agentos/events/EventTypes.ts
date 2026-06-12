// Event types — the source of truth for agent state.
//
// Every meaningful action emits one of these events. AgentReducer folds a
// list of these into an AgentState (events/AgentReducer.ts). Do not add
// fields to existing event types lightly — old events in the log must
// remain parseable by the reducer.

import type { AgentLineage } from '../agents/AgentTypes';
import type { PolicyRules } from '../policies/ApprovalPolicy';
import type { ArtifactKind } from '../artifacts/ArtifactTypes';

/** Fields present on every event. */
export interface BaseEvent {
	id: string;
	agentId: string;
	/** Monotonically increasing per-agent sequence number, starting at 1. */
	seq: number;
	createdAt: string;
}

export interface AgentCreatedEvent extends BaseEvent {
	type: 'AgentCreated';
	title: string;
	goal: string;
	parentAgentId: string | null;
	depth: number;
	attachedSkills: string[];
	mcpProfileId: string | null;
	/** Instance-level policy overrides supplied at creation time. */
	policyOverrides: Partial<PolicyRules>;
	/** Fully resolved effective policy at creation time. */
	effectivePolicy: PolicyRules;
	lineage: AgentLineage;
}

export interface GoalUpdatedEvent extends BaseEvent {
	type: 'GoalUpdated';
	goal: string;
}

export interface SkillLoadedEvent extends BaseEvent {
	type: 'SkillLoaded';
	skillName: string;
}

export interface SubagentSpawnedEvent extends BaseEvent {
	type: 'SubagentSpawned';
	childAgentId: string;
	title: string;
	goal: string;
}

export interface ToolCalledEvent extends BaseEvent {
	type: 'ToolCalled';
	callId: string;
	toolName: string;
	input: unknown;
}

export interface ToolSucceededEvent extends BaseEvent {
	type: 'ToolSucceeded';
	callId: string;
	output: unknown;
}

export interface ToolFailedEvent extends BaseEvent {
	type: 'ToolFailed';
	callId: string;
	error: string;
}

export interface ApprovalRequestedEvent extends BaseEvent {
	type: 'ApprovalRequested';
	requestId: string;
	action: string;
	reason: string;
}

export interface ApprovalResolvedEvent extends BaseEvent {
	type: 'ApprovalResolved';
	requestId: string;
	decision: 'approved' | 'denied';
}

export interface ArtifactProducedEvent extends BaseEvent {
	type: 'ArtifactProduced';
	artifactId: string;
	name: string;
	kind: ArtifactKind;
	sizeBytes: number;
}

export interface AgentPausedEvent extends BaseEvent {
	type: 'AgentPaused';
}

export interface AgentResumedEvent extends BaseEvent {
	type: 'AgentResumed';
}

export interface AgentKilledEvent extends BaseEvent {
	type: 'AgentKilled';
	reason: string | null;
}

export interface AgentCompletedEvent extends BaseEvent {
	type: 'AgentCompleted';
	summary: string | null;
}

/** Recorded when the execution engine begins working on an agent's goal. */
export interface ExecutionStartedEvent extends BaseEvent {
	type: 'ExecutionStarted';
}

/** Recorded when the execution engine stops due to an error (tool failure, LLM error, denied action, step limit). */
export interface ExecutionFailedEvent extends BaseEvent {
	type: 'ExecutionFailed';
	error: string;
}

export type AgentEvent =
	| AgentCreatedEvent
	| GoalUpdatedEvent
	| SkillLoadedEvent
	| SubagentSpawnedEvent
	| ToolCalledEvent
	| ToolSucceededEvent
	| ToolFailedEvent
	| ApprovalRequestedEvent
	| ApprovalResolvedEvent
	| ArtifactProducedEvent
	| AgentPausedEvent
	| AgentResumedEvent
	| AgentKilledEvent
	| AgentCompletedEvent
	| ExecutionStartedEvent
	| ExecutionFailedEvent;

export type AgentEventType = AgentEvent['type'];
