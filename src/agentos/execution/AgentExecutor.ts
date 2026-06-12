// AgentExecutor — entry point used by AgentOSDO to run an agent's execution
// loop. Thin wrapper so the trigger mechanism (direct DO call today; a
// Cloudflare Workflow, queue, or DO alarm later) can change without touching
// AgentRuntime, the reducer, or the dashboard.

import type { AgentRuntime } from '../agents/AgentRuntime';
import type { AgentState } from '../agents/AgentTypes';
import type { LLMProvider } from '../llm/LLMProvider';
import type { ToolRegistry } from '../tools/ToolRegistry';
import { runExecutionLoop } from './ExecutionLoop';

export class AgentExecutor {
	constructor(
		private readonly runtime: AgentRuntime,
		private readonly llm: LLMProvider,
		private readonly tools: ToolRegistry,
		private readonly maxSteps?: number,
	) {}

	/** Run the execution loop for `agentId` to completion, an approval point, or the step limit. */
	async run(agentId: string): Promise<AgentState> {
		return runExecutionLoop({ runtime: this.runtime, llm: this.llm, tools: this.tools, agentId, maxSteps: this.maxSteps });
	}
}
