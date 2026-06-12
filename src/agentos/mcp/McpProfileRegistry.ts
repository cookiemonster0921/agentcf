// Stub registry of MCP profiles.
//
// Advanced feature (not implemented): actually connecting to these MCP
// servers, validating live tool schemas, and merging them into an agent's
// runtime tool list. For now this registry only provides metadata so the
// dashboard can display "attached MCP profile" placeholders.

import type { McpProfile } from './McpProfileTypes';

const PROFILES: McpProfile[] = [
	{
		id: 'none',
		name: 'No MCP servers',
		description: 'Agent runs with built-in tools only.',
		servers: [],
	},
	{
		id: 'research-default',
		name: 'Research defaults',
		description: 'Placeholder profile for web/browser research agents.',
		servers: [
			{ id: 'web-search', label: 'Web Search', tools: ['search', 'fetch_page'] },
			{ id: 'filesystem', label: 'Filesystem (sandboxed)', tools: ['read_file', 'write_file'] },
		],
	},
];

/** Look up an MCP profile by id. Returns the "none" profile if not found. */
export function getMcpProfile(profileId: string | null): McpProfile {
	if (!profileId) return PROFILES[0];
	return PROFILES.find(p => p.id === profileId) ?? PROFILES[0];
}

/** List all known MCP profiles (for selection UIs). */
export function listMcpProfiles(): McpProfile[] {
	return PROFILES;
}
