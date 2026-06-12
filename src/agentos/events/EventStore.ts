// EventStore — append-only persistence for agent event logs.
//
// All methods are async so the in-memory implementation (used for tests and
// as a Phase 1 default) and the Durable Object SQLite-backed implementation
// (AgentOSDO, Phase 2) are interchangeable from AgentRuntime's perspective.

import type { AgentEvent } from './EventTypes';

export interface EventStore {
	/** Append a single event. The event's `seq` must already be set by the caller. */
	append(event: AgentEvent): Promise<void>;
	/** Get the full ordered event log for an agent (empty array if unknown). */
	getEvents(agentId: string): Promise<AgentEvent[]>;
	/** Get the next sequence number to use for an agent (1 if it has no events yet). */
	nextSeq(agentId: string): Promise<number>;
	/** List all known agent IDs (used for the dashboard listing and process tree). */
	listAgentIds(): Promise<string[]>;
}

/** In-memory event store — used for tests and as a Phase 1 default. */
export class InMemoryEventStore implements EventStore {
	private log = new Map<string, AgentEvent[]>();

	async append(event: AgentEvent): Promise<void> {
		const events = this.log.get(event.agentId) ?? [];
		events.push(event);
		this.log.set(event.agentId, events);
	}

	async getEvents(agentId: string): Promise<AgentEvent[]> {
		return [...(this.log.get(agentId) ?? [])];
	}

	async nextSeq(agentId: string): Promise<number> {
		const events = this.log.get(agentId);
		return (events?.length ?? 0) + 1;
	}

	async listAgentIds(): Promise<string[]> {
		return [...this.log.keys()];
	}
}
