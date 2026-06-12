import { describe, it, expect } from 'vitest';
import { AgentRuntime, InvalidStateTransitionError } from '../src/agentos/agents/AgentRuntime';
import { InMemoryEventStore } from '../src/agentos/events/EventStore';
import { InMemoryArtifactStore } from '../src/agentos/artifacts/ArtifactStore';
import { createDefaultToolRegistry } from '../src/agentos/tools/ToolRegistry';
import { runExecutionLoop } from '../src/agentos/execution/ExecutionLoop';
import { createLLMProviderFromEnv, type LLMCompleteRequest, type LLMCompleteResponse, type LLMProvider } from '../src/agentos/llm/LLMProvider';
import { AnthropicProvider } from '../src/agentos/llm/AnthropicProvider';
import type { Env } from '../src/types';

function newRuntime() {
	return new AgentRuntime(new InMemoryEventStore(), new InMemoryArtifactStore());
}

/** Scripted LLM provider: returns the next queued response on each `complete()` call. */
class FakeLLMProvider implements LLMProvider {
	readonly name = 'fake';
	private calls = 0;

	constructor(private readonly responses: LLMCompleteResponse[]) {}

	async complete(_request: LLMCompleteRequest): Promise<LLMCompleteResponse> {
		const response = this.responses[this.calls];
		this.calls++;
		if (!response) return { content: 'done', toolCalls: [], stopReason: 'end_turn' };
		return response;
	}

	get callCount() {
		return this.calls;
	}
}

const RESEARCH_GOAL = 'Write a short research brief about why event sourcing is useful for agent systems.';

describe('runExecutionLoop', () => {
	it('runs create_text_artifact then complete_agent to a completed state', async () => {
		const runtime = newRuntime();
		const tools = createDefaultToolRegistry();
		const agent = await runtime.createAgent({ title: 'Research', goal: RESEARCH_GOAL });

		const llm = new FakeLLMProvider([
			{
				content: null,
				toolCalls: [{ id: 'call_1', name: 'create_text_artifact', input: { title: 'event-sourcing-brief.md', content: 'Event sourcing gives agents an auditable history...' } }],
				stopReason: 'tool_use',
			},
			{
				content: null,
				toolCalls: [{ id: 'call_2', name: 'complete_agent', input: { summary: 'Wrote the research brief.' } }],
				stopReason: 'tool_use',
			},
		]);

		const result = await runExecutionLoop({ runtime, llm, tools, agentId: agent.id });

		expect(result.status).toBe('completed');
		expect(result.executionStatus).toBe('completed');
		expect(result.summary).toBe('Wrote the research brief.');

		const eventTypes = result.events.map(e => e.type);
		expect(eventTypes).toContain('ExecutionStarted');
		expect(eventTypes).toContain('ArtifactProduced');
		expect(eventTypes).toContain('AgentCompleted');
		expect(eventTypes.filter(t => t === 'ToolCalled')).toHaveLength(2);
		expect(eventTypes.filter(t => t === 'ToolSucceeded')).toHaveLength(2);

		expect(result.artifacts).toHaveLength(1);
		const artifact = await runtime.getArtifact(result.artifacts[0].id);
		expect(artifact?.content).toContain('Event sourcing');
	});

	it('stops and waits for approval when the agent calls request_approval', async () => {
		const runtime = newRuntime();
		const tools = createDefaultToolRegistry();
		const agent = await runtime.createAgent({ title: 'Blocked', goal: 'Do something that needs sign-off' });

		const llm = new FakeLLMProvider([
			{
				content: null,
				toolCalls: [{ id: 'call_1', name: 'request_approval', input: { reason: 'Need confirmation before proceeding' } }],
				stopReason: 'tool_use',
			},
		]);

		const result = await runExecutionLoop({ runtime, llm, tools, agentId: agent.id });

		expect(result.status).toBe('awaiting_approval');
		expect(result.executionStatus).toBe('waiting_for_approval');
		expect(result.pendingApproval?.reason).toBe('Need confirmation before proceeding');
	});

	it('marks execution failed if the step limit is reached without completing', async () => {
		const runtime = newRuntime();
		const tools = createDefaultToolRegistry();
		const agent = await runtime.createAgent({ title: 'Stuck', goal: 'Never finish' });

		// FakeLLMProvider with no scripted responses always returns no tool calls -> "you must call a tool" nudge each step.
		const llm = new FakeLLMProvider([]);

		const result = await runExecutionLoop({ runtime, llm, tools, agentId: agent.id, maxSteps: 2 });

		expect(result.status).toBe('running');
		expect(result.executionStatus).toBe('failed');
		expect(result.lastError).toContain('2 steps');
	});

	it('refuses to run an agent that is not in "running" status', async () => {
		const runtime = newRuntime();
		const tools = createDefaultToolRegistry();
		const agent = await runtime.createAgent({ title: 'Paused', goal: 'Take a break' });
		await runtime.pauseAgent(agent.id);

		const llm = new FakeLLMProvider([]);

		await expect(runExecutionLoop({ runtime, llm, tools, agentId: agent.id })).rejects.toThrow(InvalidStateTransitionError);
	});

	it('records ExecutionFailed when the LLM provider is not configured', async () => {
		const runtime = newRuntime();
		const tools = createDefaultToolRegistry();
		const agent = await runtime.createAgent({ title: 'Unconfigured', goal: 'Needs an API key' });

		const llm = new AnthropicProvider(undefined);

		const result = await runExecutionLoop({ runtime, llm, tools, agentId: agent.id });

		expect(result.status).toBe('running');
		expect(result.executionStatus).toBe('failed');
		expect(result.lastError).toContain('ANTHROPIC_API_KEY');
	});

	it('auto-selects Gemini when only GEMINI_API_KEY is configured', () => {
		const llm = createLLMProviderFromEnv({ GEMINI_API_KEY: 'gemini-key' } as Env);

		expect(llm.name).toBe('gemini');
	});

	it('does not default to Anthropic when no LLM API keys are configured', async () => {
		const llm = createLLMProviderFromEnv({ ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '' } as Env);

		expect(llm.name).toBe('unconfigured');
		await expect(llm.complete({ system: '', messages: [], tools: [] })).rejects.toThrow('No LLM provider is configured');
	});
});
