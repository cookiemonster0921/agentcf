// Minimal shared types/utilities for the Agent OS Worker.

export interface Env {
	// Agent OS — single Durable Object (id "global") holding all agent instances' event logs/artifacts
	AGENT_OS: DurableObjectNamespace;
	// Optional bearer token gating all /agentos requests. Unset = no auth.
	PROXY_TOKEN?: string;

	// Execution engine LLM config (see src/agentos/llm/LLMProvider.ts).
	// LLM_PROVIDER selects 'anthropic' | 'gemini'; defaults to whichever API key is set.
	LLM_PROVIDER?: string;
	ANTHROPIC_API_KEY?: string;
	ANTHROPIC_MODEL?: string;
	GEMINI_API_KEY?: string;
	GEMINI_MODEL?: string;
}

// ---------------------------------------------------------------------------
// CORS
// ---------------------------------------------------------------------------

export const CORS_HEADERS: Record<string, string> = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-proxy-token',
};

// ---------------------------------------------------------------------------
// HTTP response helpers
// ---------------------------------------------------------------------------

export function jsonResponse(body: unknown, requestId: string, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			...CORS_HEADERS,
			'Content-Type': 'application/json',
			'x-request-id': requestId,
		},
	});
}

export function jsonError(status: number, type: string, message: string, requestId?: string): Response {
	return new Response(JSON.stringify({ type: 'error', error: { type, message } }), {
		status,
		headers: {
			...CORS_HEADERS,
			'Content-Type': 'application/json',
			...(requestId ? { 'x-request-id': requestId } : {}),
		},
	});
}
