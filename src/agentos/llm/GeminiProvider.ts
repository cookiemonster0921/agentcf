// GeminiProvider — LLMProvider backed by the Gemini `generateContent` REST API.
// https://ai.google.dev/api/generate-content

import { LLMConfigError, type LLMCompleteRequest, type LLMCompleteResponse, type LLMMessage, type LLMProvider, type LLMStopReason, type LLMToolCall } from './LLMProvider';

const DEFAULT_MODEL = 'gemini-2.5-flash';

interface GeminiPart {
	text?: string;
	functionCall?: { name: string; args?: Record<string, unknown> };
	functionResponse?: { name: string; response: Record<string, unknown> };
}

interface GeminiContent {
	role: 'user' | 'model';
	parts: GeminiPart[];
}

interface GeminiResponse {
	candidates?: Array<{
		content?: { parts?: GeminiPart[] };
		finishReason?: string;
	}>;
}

export class GeminiProvider implements LLMProvider {
	readonly name = 'gemini';

	constructor(
		private readonly apiKey: string | undefined,
		private readonly model: string = DEFAULT_MODEL,
	) {}

	async complete(request: LLMCompleteRequest): Promise<LLMCompleteResponse> {
		if (!this.apiKey) throw new LLMConfigError('GEMINI_API_KEY is not configured');

		const body: Record<string, unknown> = {
			system_instruction: { parts: [{ text: request.system }] },
			contents: toGeminiContents(request.messages),
		};
		if (request.tools.length) {
			body.tools = [{ functionDeclarations: request.tools.map(tool => ({ name: tool.name, description: tool.description, parameters: tool.inputSchema })) }];
		}

		const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;
		const res = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
		});

		if (!res.ok) {
			const text = await res.text().catch(() => '');
			throw new Error(`Gemini API error ${res.status}: ${text.slice(0, 500)}`);
		}

		const data = (await res.json()) as GeminiResponse;
		const parts = data.candidates?.[0]?.content?.parts ?? [];

		let content: string | null = null;
		const toolCalls: LLMToolCall[] = [];
		let i = 0;
		for (const part of parts) {
			if (part.text) content = (content ?? '') + part.text;
			if (part.functionCall) toolCalls.push({ id: `${part.functionCall.name}_${i++}`, name: part.functionCall.name, input: part.functionCall.args ?? {} });
		}

		const finishReason = data.candidates?.[0]?.finishReason;
		const stopReason: LLMStopReason = toolCalls.length ? 'tool_use' : mapFinishReason(finishReason);

		return { content, toolCalls, stopReason };
	}
}

function mapFinishReason(reason: string | undefined): LLMStopReason {
	switch (reason) {
		case 'STOP':
			return 'end_turn';
		case 'MAX_TOKENS':
			return 'max_tokens';
		default:
			return 'other';
	}
}

/** Translate provider-agnostic messages into Gemini's `contents` format. */
function toGeminiContents(messages: LLMMessage[]): GeminiContent[] {
	const result: GeminiContent[] = [];

	for (const msg of messages) {
		if (msg.role === 'user') {
			result.push({ role: 'user', parts: [{ text: msg.content }] });
		} else if (msg.role === 'assistant') {
			const parts: GeminiPart[] = [];
			if (msg.content) parts.push({ text: msg.content });
			for (const call of msg.toolCalls ?? []) parts.push({ functionCall: { name: call.name, args: call.input } });
			result.push({ role: 'model', parts });
		} else {
			result.push({ role: 'user', parts: [{ functionResponse: { name: msg.toolName, response: { content: msg.content } } }] });
		}
	}

	return result;
}
