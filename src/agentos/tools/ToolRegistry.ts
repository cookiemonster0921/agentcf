// ToolRegistry — a simple name -> ToolDefinition lookup used by the
// execution loop. Future tool sources (MCP servers, codemode, skill-provided
// tools) can register additional ToolDefinitions here without changing
// ExecutionLoop.

import type { ToolDefinition } from './ToolTypes';
import { INTERNAL_TOOLS } from './InternalTools';

export class ToolRegistry {
	private tools = new Map<string, ToolDefinition>();

	register(tool: ToolDefinition): void {
		this.tools.set(tool.name, tool);
	}

	get(name: string): ToolDefinition | undefined {
		return this.tools.get(name);
	}

	list(): ToolDefinition[] {
		return [...this.tools.values()];
	}
}

/** Registry containing the MVP internal tool set (see InternalTools.ts). */
export function createDefaultToolRegistry(): ToolRegistry {
	const registry = new ToolRegistry();
	for (const tool of INTERNAL_TOOLS) registry.register(tool);
	return registry;
}
