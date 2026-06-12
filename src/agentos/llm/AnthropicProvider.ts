// AnthropicProvider — LLMProvider backed by the Anthropic Messages API.
// https://docs.anthropic.com/en/api/messages

import { LLMConfigError, type LLMCompleteRequest, type LLMCompleteResponse, type LLMMessage, type LLMProvider, type LLMStopReason, type LLMToolCall } from './LLMProvider';

const DEFAULT_MODEL = 'claude-sonnet-4-5-20250929';
const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';

type AnthropicContentBlock =
	| { type: 'text'; text: string }
	| { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
	| { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean };

interface AnthropicMessage {
	role: 'user' | 'assistant';
	content: string | AnthropicContentBlock[];
}

interface AnthropicResponse {
	content: AnthropicContentBlock[];
	stop_reason: string | null;
}

export class AnthropicProvider implements LLMProvider {
	readonly name = 'anthropic';

	constructor(
		private readonly apiKey: string | undefined,
		private readonly model: string = DEFAULT_MODEL,
	) {}

	async complete(request: LLMCompleteRequest): Promise<LLMCompleteResponse> {
		if (!this.apiKey) throw new LLMConfigError('ANTHROPIC_API_KEY is not configured');

		const body = {
			model: this.model,
			max_tokens: request.maxTokens ?? 1536,
			system: request.system,
			messages: toAnthropicMessages(request.messages),
			tools: request.tools.map(tool => ({ name: tool.name, description: tool.description, input_schema: tool.inputSchema })),
		};

		const res = await fetch(ANTHROPIC_API_URL, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'x-api-key': this.apiKey,
				'anthropic-version': ANTHROPIC_VERSION,
			},
			body: JSON.stringify(body),
		});

		if (!res.ok) {
			const text = await res.text().catch(() => '');
			throw new Error(`Anthropic API error ${res.status}: ${text.slice(0, 500)}`);
		}

		const data = (await res.json()) as AnthropicResponse;

		let content: string | null = null;
		const toolCalls: LLMToolCall[] = [];
		for (const block of data.content ?? []) {
			if (block.type === 'text') {
				content = (content ?? '') + block.text;
			} else if (block.type === 'tool_use') {
				toolCalls.push({ id: block.id, name: block.name, input: block.input ?? {} });
			}
		}

		return { content, toolCalls, stopReason: mapStopReason(data.stop_reason) };
	}
}

function mapStopReason(reason: string | null): LLMStopReason {
	switch (reason) {
		case 'tool_use':
			return 'tool_use';
		case 'end_turn':
		case 'stop_sequence':
			return 'end_turn';
		case 'max_tokens':
			return 'max_tokens';
		default:
			return 'other';
	}
}

/** Translate provider-agnostic messages into Anthropic's message/content-block format. */
function toAnthropicMessages(messages: LLMMessage[]): AnthropicMessage[] {
	const result: AnthropicMessage[] = [];

	for (const msg of messages) {
		if (msg.role === 'user') {
			result.push({ role: 'user', content: msg.content });
			continue;
		}

		if (msg.role === 'assistant') {
			const blocks: AnthropicContentBlock[] = [];
			if (msg.content) blocks.push({ type: 'text', text: msg.content });
			for (const call of msg.toolCalls ?? []) blocks.push({ type: 'tool_use', id: call.id, name: call.name, input: call.input });
			result.push({ role: 'assistant', content: blocks });
			continue;
		}

		// `tool` results are sent back as `tool_result` blocks inside a user
		// message. Anthropic requires alternating user/assistant turns, so
		// consecutive tool results are merged into a single user message.
		const block: AnthropicContentBlock = { type: 'tool_result', tool_use_id: msg.toolCallId, content: msg.content, ...(msg.isError ? { is_error: true } : {}) };
		const last = result[result.length - 1];
		if (last && last.role === 'user' && Array.isArray(last.content) && last.content.every(b => b.type === 'tool_result')) {
			last.content.push(block);
		} else {
			result.push({ role: 'user', content: [block] });
		}
	}

	return result;
}
