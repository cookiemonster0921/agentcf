import type { Env } from './types';
import { jsonError, jsonResponse } from './types';
import { handleAgentOSRequest } from './agentos/dashboard/routes';

export { AgentOSDO } from './agentos/agents/AgentOSDO';

function checkAuth(request: Request, env: Env): Response | null {
	if (!env.PROXY_TOKEN) return null;
	const authHeader = request.headers.get('Authorization');
	const proxyTokenHeader = request.headers.get('x-proxy-token');
	const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
	const token = bearer ?? proxyTokenHeader;
	if (token !== env.PROXY_TOKEN) {
		return jsonError(401, 'authentication_error', 'Invalid or missing authentication token');
	}
	return null;
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const requestId = crypto.randomUUID();
		const url = new URL(request.url);
		const { pathname } = url;

		if (request.method === 'OPTIONS') {
			return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-proxy-token' } });
		}

		const skipAuth = pathname === '/health';
		const authError = skipAuth ? null : checkAuth(request, env);
		if (authError) return authError;

		if (pathname === '/health') {
			return jsonResponse({ ok: true }, requestId);
		}

		if (pathname === '/' || pathname === '') {
			return Response.redirect(new URL('/agentos', request.url).toString(), 302);
		}

		if (pathname.startsWith('/agentos')) {
			const response = await handleAgentOSRequest(request, env, requestId);
			return response ?? jsonError(404, 'not_found', `Unknown endpoint: ${request.method} ${pathname}`, requestId);
		}

		return jsonError(404, 'not_found', `Unknown endpoint: ${request.method} ${pathname}`, requestId);
	},
};
