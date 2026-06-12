// PromptBuilder — turns an AgentState (goal, attached skills, effective
// policy) plus the tool registry into the system prompt and message history
// for an LLMProvider call.
//
// `buildInitialMessages` reconstructs the conversation from the agent's
// event log (ToolCalled/ToolSucceeded/ToolFailed), so a fresh `run()` after
// an approval is resolved continues the same conversation rather than
// starting over.

import type { AgentState } from '../agents/AgentTypes';
import type { AgentEvent } from '../events/EventTypes';
import { getSkill } from '../skills/SkillRegistry';
import type { ToolDefinition } from '../tools/ToolTypes';
import type { LLMMessage, LLMToolCall, LLMToolDefinition } from '../llm/LLMProvider';

export function buildSystemPrompt(state: AgentState, tools: ToolDefinition[]): string {
	const parts: string[] = [];

	parts.push('You are an autonomous agent running inside Agent OS, an event-sourced agent runtime.');
	parts.push(`Your goal:\n${state.goal}`);

	const skills = state.attachedSkills.map(name => getSkill(name)).filter((skill): skill is NonNullable<typeof skill> => !!skill);
	if (skills.length) {
		parts.push(
			'Attached skills (follow these instructions where relevant to your goal):\n' +
				skills.map(skill => `## ${skill.frontmatter.name}\n${skill.frontmatter.description}\n\n${skill.body}`).join('\n\n'),
		);
	}

	parts.push('Your effective policy (do not attempt actions this forbids; tools outside it will be denied):\n' + JSON.stringify(state.effectivePolicy, null, 2));

	parts.push('Available tools:\n' + tools.map(tool => `- ${tool.name}: ${tool.description}`).join('\n'));

	parts.push(
		'Work toward the goal using the available tools, one tool call at a time. ' +
			'When you have produced the requested output, call create_text_artifact to save it. ' +
			'Once the goal is accomplished, call complete_agent with a short summary — this ends the run. ' +
			'If you are blocked and need a human decision, call request_approval with your reason.',
	);

	return parts.join('\n\n');
}

export function buildToolDefinitions(tools: ToolDefinition[]): LLMToolDefinition[] {
	return tools.map(tool => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema as unknown as Record<string, unknown> }));
}

/** Reconstruct the conversation so far from the agent's event log, plus a prompt to continue. */
export function buildInitialMessages(state: AgentState): LLMMessage[] {
	const messages: LLMMessage[] = [];
	let pendingToolCalls: LLMToolCall[] = [];

	const flushAssistant = () => {
		if (pendingToolCalls.length) {
			messages.push({ role: 'assistant', content: null, toolCalls: pendingToolCalls });
			pendingToolCalls = [];
		}
	};

	for (const event of state.events) {
		switch (event.type) {
			case 'ToolCalled':
				pendingToolCalls.push({ id: event.callId, name: event.toolName, input: (event.input as Record<string, unknown>) ?? {} });
				break;
			case 'ToolSucceeded':
				flushAssistant();
				messages.push({ role: 'tool', toolCallId: event.callId, toolName: findToolName(state.events, event.callId), content: JSON.stringify(event.output ?? null) });
				break;
			case 'ToolFailed':
				flushAssistant();
				messages.push({ role: 'tool', toolCallId: event.callId, toolName: findToolName(state.events, event.callId), content: event.error, isError: true });
				break;
			default:
				break;
		}
	}
	flushAssistant();

	if (messages.length === 0) {
		messages.push({ role: 'user', content: 'Begin working on the goal described in the system prompt.' });
	} else {
		messages.push({ role: 'user', content: 'Continue working toward the goal.' });
	}

	return messages;
}

function findToolName(events: AgentEvent[], callId: string): string {
	const called = events.find((event): event is Extract<AgentEvent, { type: 'ToolCalled' }> => event.type === 'ToolCalled' && event.callId === callId);
	return called?.toolName ?? 'unknown';
}
