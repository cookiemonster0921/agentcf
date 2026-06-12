// Core Agent Instance types — the "shape" of an agent as seen by the
// dashboard and AgentRuntime. All of this is *derived* state, reconstructed
// from the event log by AgentReducer (see events/AgentReducer.ts).

import type { AgentEvent } from '../events/EventTypes';
import type { EffectivePolicy } from '../policies/ApprovalPolicy';
import type { ArtifactMeta } from '../artifacts/ArtifactTypes';

export type AgentStatus = 'running' | 'paused' | 'awaiting_approval' | 'completed' | 'killed' | 'error';

/**
 * Visible status of the execution engine for this agent, derived from
 * Execution* and tool/approval/completion events. Distinct from
 * `AgentStatus`: an agent can be `status: 'running'` (i.e. not
 * paused/killed/completed) while its `executionStatus` is `'idle'` because
 * the executor has never been run yet.
 */
export type ExecutionStatus = 'idle' | 'running' | 'waiting_for_approval' | 'completed' | 'failed';

/** Lineage metadata recorded when an agent was created via fork or rerun. */
export interface AgentLineage {
	forkedFrom?: string;
	rerunOf?: string;
}

/** A pending approval request blocking further progress. */
export interface PendingApproval {
	requestId: string;
	action: string;
	reason: string;
	requestedAt: string;
}

/** Core identity + metadata for an agent instance. */
export interface AgentInstance {
	id: string;
	parentAgentId: string | null;
	/** Nesting depth; root agents are depth 0. Used to enforce maxDepth. */
	depth: number;
	title: string;
	goal: string;
	status: AgentStatus;
	createdAt: string;
	updatedAt: string;
	finishedAt: string | null;
	attachedSkills: string[];
	mcpProfileId: string | null;
	effectivePolicy: EffectivePolicy;
	lineage: AgentLineage;
	pendingApproval: PendingApproval | null;
	/** Final summary text, set when the agent completes. */
	summary: string | null;
	/** Visible status of the execution engine; see `ExecutionStatus`. */
	executionStatus: ExecutionStatus;
	/** Error message from the most recent failed execution run, if any. */
	lastError: string | null;
}

/** Full derived state for an agent, including its event log and artifacts. */
export interface AgentState extends AgentInstance {
	events: AgentEvent[];
	artifacts: ArtifactMeta[];
	/** IDs of direct subagents spawned by this agent. */
	childAgentIds: string[];
}

/** Lightweight summary used for dashboard listings and process trees. */
export type AgentSummary = AgentInstance;

/** A node in the process tree shown on the dashboard. */
export interface ProcessTreeNode {
	agent: AgentSummary;
	children: ProcessTreeNode[];
}
