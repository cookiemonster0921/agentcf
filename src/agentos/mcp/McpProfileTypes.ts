// MCP (Model Context Protocol) profile placeholder types.
//
// MVP: profiles are static metadata describing which MCP servers/tools an
// agent *would* have access to. No real MCP connections are made yet — see
// McpProfileRegistry for the stub registry and integration notes.

/** A single MCP server reference within a profile. */
export interface McpServerRef {
	/** Stable identifier for the server, e.g. "github", "filesystem". */
	id: string;
	/** Human-readable label shown in the dashboard. */
	label: string;
	/** Tool names this server is expected to expose (informational only for MVP). */
	tools: string[];
}

/** A named bundle of MCP server references attachable to an agent instance. */
export interface McpProfile {
	id: string;
	name: string;
	description: string;
	servers: McpServerRef[];
}

/** Reference to an MCP profile attached to an agent (by id, resolved via registry). */
export interface McpProfileRef {
	profileId: string;
}
