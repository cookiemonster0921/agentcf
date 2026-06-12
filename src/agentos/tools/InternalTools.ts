// Internal tools — the MVP tool set available to every agent's execution
// loop. Each tool's handler performs its side effect via AgentRuntime, which
// appends the corresponding event(s) (ArtifactProduced, ApprovalRequested,
// AgentCompleted); the execution loop separately records ToolCalled /
// ToolSucceeded / ToolFailed around the call. See ExecutionLoop.ts.

import type { ToolDefinition } from './ToolTypes';

export const createTextArtifactTool: ToolDefinition = {
	name: 'create_text_artifact',
	description: 'Save a text artifact (e.g. a report, brief, or draft) produced while working on the goal.',
	inputSchema: {
		type: 'object',
		properties: {
			title: { type: 'string', description: 'File-like name for the artifact, e.g. "research-brief.md"' },
			content: { type: 'string', description: 'Full text content of the artifact' },
		},
		required: ['title', 'content'],
	},
	async handler(input, ctx) {
		const title = String(input.title ?? 'untitled.txt');
		const content = String(input.content ?? '');
		const { artifact } = await ctx.runtime.produceArtifact(ctx.agentId, { name: title, kind: 'text', content });
		return { output: { artifactId: artifact.id, name: artifact.name, sizeBytes: artifact.sizeBytes } };
	},
};

export const requestApprovalTool: ToolDefinition = {
	name: 'request_approval',
	description: 'Pause execution and ask a human for approval or a decision before continuing.',
	inputSchema: {
		type: 'object',
		properties: {
			reason: { type: 'string', description: 'Why approval is needed' },
		},
		required: ['reason'],
	},
	async handler(input, ctx) {
		const reason = String(input.reason ?? 'Agent requested approval');
		await ctx.runtime.requestAgentApproval(ctx.agentId, reason);
		return { output: { requested: true }, stopReason: 'awaiting_approval' };
	},
};

export const completeAgentTool: ToolDefinition = {
	name: 'complete_agent',
	description: "Mark the agent's goal as accomplished. Always call this once the work is done.",
	inputSchema: {
		type: 'object',
		properties: {
			summary: { type: 'string', description: 'Short summary of what was accomplished' },
		},
		required: ['summary'],
	},
	async handler(input, ctx) {
		const summary = String(input.summary ?? '');
		await ctx.runtime.completeAgent(ctx.agentId, summary);
		return { output: { completed: true }, stopReason: 'completed' };
	},
};

export const INTERNAL_TOOLS: ToolDefinition[] = [createTextArtifactTool, requestApprovalTool, completeAgentTool];
