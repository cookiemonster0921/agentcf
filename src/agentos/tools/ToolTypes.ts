// Tool types — the small set of internal tools the execution engine exposes
// to the LLM. Kept deliberately minimal for the MVP (see InternalTools.ts);
// MCP-provided and codemode tools can later implement the same
// `ToolDefinition` shape and be registered alongside these.

import type { AgentRuntime } from '../agents/AgentRuntime';

/** Everything a tool handler needs to act on an agent via AgentRuntime. */
export interface ToolContext {
	runtime: AgentRuntime;
	agentId: string;
}

export interface ToolResult {
	/** JSON-serializable result returned to the LLM as the tool's output. */
	output: unknown;
	/**
	 * If set, the execution loop stops after this tool call instead of
	 * requesting another LLM turn.
	 */
	stopReason?: 'completed' | 'awaiting_approval';
}

/** A minimal JSON-schema-shaped description of a tool's input, sent to the LLM. */
export interface ToolInputSchema {
	type: 'object';
	properties: Record<string, { type: string; description?: string }>;
	required?: string[];
}

export interface ToolDefinition {
	name: string;
	description: string;
	inputSchema: ToolInputSchema;
	handler: (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>;
}
