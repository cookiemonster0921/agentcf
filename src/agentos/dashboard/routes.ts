// Routing for the Agent OS dashboard.
//
// GET  /agentos          -> dashboard HTML (single page, hash-routed)
// POST /agentos/api/<action> -> proxied straight through to the singleton
//                                AgentOSDO (id "global"), which dispatches on
//                                <action> in its own onRequest switch.

import type { Env } from '../../types';
import { CORS_HEADERS, jsonError } from '../../types';
import { getAgentOSDashboardHtml } from './views';

const API_PREFIX = '/agentos/api/';

export async function handleAgentOSRequest(request: Request, env: Env, requestId: string): Promise<Response | null> {
	const url = new URL(request.url);
	if (!url.pathname.startsWith('/agentos')) return null;

	if (request.method === 'GET' && (url.pathname === '/agentos' || url.pathname === '/agentos/')) {
		return new Response(getAgentOSDashboardHtml(), {
			headers: { ...CORS_HEADERS, 'Content-Type': 'text/html; charset=utf-8' },
		});
	}

	if (url.pathname.startsWith(API_PREFIX)) {
		if (request.method === 'OPTIONS') {
			return new Response(null, { headers: CORS_HEADERS });
		}
		if (request.method !== 'POST') {
			return jsonError(405, 'method_not_allowed', 'Agent OS API only accepts POST', requestId);
		}
		if (!env.AGENT_OS) {
			return jsonError(500, 'not_configured', 'AGENT_OS Durable Object binding is not configured', requestId);
		}

		const action = url.pathname.slice(API_PREFIX.length);
		const id = env.AGENT_OS.idFromName('global');
		const stub = env.AGENT_OS.get(id);

		const doRequest = new Request(`https://agentos/${action}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: await request.text(),
		});
		const doResponse = await stub.fetch(doRequest);

		const headers = new Headers(doResponse.headers);
		for (const [key, value] of Object.entries(CORS_HEADERS)) headers.set(key, value);
		headers.set('x-request-id', requestId);
		return new Response(doResponse.body, { status: doResponse.status, headers });
	}

	return jsonError(404, 'not_found', `Unknown Agent OS route: ${url.pathname}`, requestId);
}
