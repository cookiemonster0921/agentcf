// ExecutionLoop — the actual agentic loop: build a prompt, call the LLM,
// execute any requested tools (recording events for each via AgentRuntime),
// and repeat until the agent completes, needs approval, or hits the step
// limit.
//
// This is invoked synchronously from AgentExecutor.run(), but it has no
// dependency on the request/response cycle itself — it can equally be
// driven from a Cloudflare Workflow step, a queue consumer, or a DO alarm
// later without changes here.

import { InvalidStateTransitionError } from '../agents/AgentRuntime';
import type { AgentState } from '../agents/AgentTypes';
import type { LLMMessage } from '../llm/LLMProvider';
import { buildInitialMessages, buildSystemPrompt, buildToolDefinitions } from './PromptBuilder';
import { DEFAULT_MAX_EXECUTION_STEPS, type ExecutionLoopOptions } from './ExecutionTypes';

export async function runExecutionLoop(options: ExecutionLoopOptions): Promise<AgentState> {
	const { runtime, llm, tools, agentId } = options;
	const maxSteps = options.maxSteps ?? DEFAULT_MAX_EXECUTION_STEPS;

	let state = await runtime.getAgent(agentId);
	if (state.status !== 'running') {
		throw new InvalidStateTransitionError(`Cannot run agent in status "${state.status}"`);
	}

	state = await runtime.recordExecutionStarted(agentId);

	try {
		const toolDefs = buildToolDefinitions(tools.list());
		const system = buildSystemPrompt(state, tools.list());
		const messages: LLMMessage[] = buildInitialMessages(state);

		for (let step = 0; step < maxSteps; step++) {
			const response = await llm.complete({ system, messages, tools: toolDefs });

			if (response.toolCalls.length === 0) {
				messages.push({ role: 'assistant', content: response.content ?? '' });
				messages.push({
					role: 'user',
					content: 'You must call a tool to make progress: create_text_artifact to save your work, request_approval if you are blocked, or complete_agent once the goal is accomplished.',
				});
				continue;
			}

			messages.push({ role: 'assistant', content: response.content, toolCalls: response.toolCalls });

			let stop = false;
			for (const call of response.toolCalls) {
				const tool = tools.get(call.name);
				if (!tool) {
					throw new Error(`LLM requested unknown tool "${call.name}"`);
				}

				const { callId } = await runtime.recordToolCall(agentId, call.name, call.input);
				if (callId === null) {
					// Policy requires approval for this tool; ApprovalRequested was already recorded.
					stop = true;
					break;
				}

				try {
					const result = await tool.handler(call.input, { runtime, agentId });
					await runtime.recordToolSuccess(agentId, callId, result.output);
					messages.push({ role: 'tool', toolCallId: call.id, toolName: call.name, content: JSON.stringify(result.output ?? null) });
					if (result.stopReason) {
						stop = true;
						break;
					}
				} catch (err) {
					const message = err instanceof Error ? err.message : String(err);
					await runtime.recordToolFailure(agentId, callId, message);
					messages.push({ role: 'tool', toolCallId: call.id, toolName: call.name, content: message, isError: true });
				}
			}

			state = await runtime.getAgent(agentId);
			if (stop || state.status !== 'running') break;
		}

		state = await runtime.getAgent(agentId);
		if (state.executionStatus === 'running') {
			// Loop ended (step limit) without completing, pausing for approval, or failing.
			state = await runtime.recordExecutionFailed(agentId, `Execution stopped after ${maxSteps} steps without completing`);
		}
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		state = await runtime.recordExecutionFailed(agentId, message);
	}

	return state;
}
