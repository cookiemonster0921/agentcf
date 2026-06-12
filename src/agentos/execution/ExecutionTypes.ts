// Shared types/constants for the execution engine.

import type { AgentRuntime } from '../agents/AgentRuntime';
import type { LLMProvider } from '../llm/LLMProvider';
import type { ToolRegistry } from '../tools/ToolRegistry';

/** Safety cap on LLM round-trips for a single `run()` call. */
export const DEFAULT_MAX_EXECUTION_STEPS = 8;

export interface ExecutionLoopOptions {
	runtime: AgentRuntime;
	llm: LLMProvider;
	tools: ToolRegistry;
	agentId: string;
	/** Overrides DEFAULT_MAX_EXECUTION_STEPS. */
	maxSteps?: number;
}
