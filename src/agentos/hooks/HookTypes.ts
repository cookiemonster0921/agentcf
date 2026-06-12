// Hook types — hooks react to events and may optionally produce new events.
//
// To avoid feedback loops, hook-produced events are appended once by
// AgentRuntime but do NOT themselves trigger another round of hook
// dispatch. This keeps the MVP predictable; chained/automatic hook
// reactions are an advanced feature (see ROUTER_DESIGN-style "automatic
// chaining" item in the project README).

import type { AgentEvent, AgentEventType } from '../events/EventTypes';

export interface HookContext {
	agentId: string;
}

/** A hook handler may return additional events to append (e.g. derived ArtifactProduced). */
export type HookHandler = (event: AgentEvent, context: HookContext) => Promise<AgentEvent[] | void> | AgentEvent[] | void;

export interface Hook {
	id: string;
	/** Event types this hook reacts to, or '*' for all events. */
	on: AgentEventType[] | '*';
	handler: HookHandler;
}
