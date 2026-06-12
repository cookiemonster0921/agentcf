// LLMProvider — a small, provider-agnostic chat-with-tools interface.
//
// AnthropicProvider and GeminiProvider implement this against their
// respective HTTP APIs. ExecutionLoop / PromptBuilder only depend on this
// interface, so adding another provider (OpenAI, etc.) is just a new file
// implementing `complete()` plus a case in `createLLMProviderFromEnv`.

import type { Env } from '../../types';
import { AnthropicProvider } from './AnthropicProvider';
import { GeminiProvider } from './GeminiProvider';

/** Description of a tool the LLM may call, in JSON-schema form. */
export interface LLMToolDefinition {
	name: string;
	description: string;
	inputSchema: Record<string, unknown>;
}

/** A single tool invocation requested by the LLM. */
export interface LLMToolCall {
	id: string;
	name: string;
	input: Record<string, unknown>;
}

/** Provider-agnostic conversation message. */
export type LLMMessage =
	| { role: 'user'; content: string }
	| { role: 'assistant'; content: string | null; toolCalls?: LLMToolCall[] }
	| { role: 'tool'; toolCallId: string; toolName: string; content: string; isError?: boolean };

export interface LLMCompleteRequest {
	system: string;
	messages: LLMMessage[];
	tools: LLMToolDefinition[];
	maxTokens?: number;
}

export type LLMStopReason = 'tool_use' | 'end_turn' | 'max_tokens' | 'other';

export interface LLMCompleteResponse {
	content: string | null;
	toolCalls: LLMToolCall[];
	stopReason: LLMStopReason;
}

export interface LLMProvider {
	readonly name: string;
	complete(request: LLMCompleteRequest): Promise<LLMCompleteResponse>;
}

/** Thrown when a provider is selected but isn't configured (e.g. missing API key). */
export class LLMConfigError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'LLMConfigError';
	}
}

/**
 * Build an LLMProvider from environment bindings/vars.
 *
 * `LLM_PROVIDER` selects 'anthropic' | 'gemini'; if unset, defaults to
 * whichever provider has an API key configured (anthropic first). If no key is
 * configured, returns an unconfigured provider with an explicit setup error.
 * Provider construction never throws — a missing API key only surfaces as an
 * `LLMConfigError` from `complete()`, which ExecutionLoop turns into an
 * `ExecutionFailed` event.
 */
export function createLLMProviderFromEnv(env: Env): LLMProvider {
	const configured = normalizeEnvValue(env.LLM_PROVIDER)?.toLowerCase();
	const anthropicApiKey = normalizeEnvValue(env.ANTHROPIC_API_KEY);
	const geminiApiKey = normalizeEnvValue(env.GEMINI_API_KEY);
	const provider = configured ?? (anthropicApiKey ? 'anthropic' : geminiApiKey ? 'gemini' : 'unconfigured');

	switch (provider) {
		case 'anthropic':
			return new AnthropicProvider(anthropicApiKey, normalizeEnvValue(env.ANTHROPIC_MODEL));
		case 'gemini':
			return new GeminiProvider(geminiApiKey, normalizeEnvValue(env.GEMINI_MODEL));
		case 'unconfigured':
			return new UnconfiguredLLMProvider();
		default:
			throw new LLMConfigError(`Unknown LLM_PROVIDER "${configured}" (expected "anthropic" or "gemini")`);
	}
}

class UnconfiguredLLMProvider implements LLMProvider {
	readonly name = 'unconfigured';

	async complete(): Promise<LLMCompleteResponse> {
		throw new LLMConfigError('No LLM provider is configured. Set GEMINI_API_KEY, or set LLM_PROVIDER=anthropic with ANTHROPIC_API_KEY.');
	}
}

function normalizeEnvValue(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}
