// HookEngine — a simple pub/sub dispatcher for agent events.
//
// AgentRuntime calls `dispatch()` after appending each event. Any events
// returned by handlers are appended by AgentRuntime as well, but are not
// re-dispatched (see HookTypes.ts for why).

import type { AgentEvent } from '../events/EventTypes';
import type { Hook, HookHandler } from './HookTypes';

export class HookEngine {
	private hooks: Hook[] = [];

	register(hook: Hook): void {
		this.hooks.push(hook);
	}

	/** Run all hooks subscribed to `event.type`, collecting any extra events they produce. */
	async dispatch(event: AgentEvent): Promise<AgentEvent[]> {
		const produced: AgentEvent[] = [];
		for (const hook of this.hooks) {
			if (hook.on === '*' || hook.on.includes(event.type)) {
				const result = await hook.handler(event, { agentId: event.agentId });
				if (result) produced.push(...result);
			}
		}
		return produced;
	}
}

/** Example hook: logs every event to the console. Useful as a template for future hooks. */
export function createConsoleLoggingHook(): Hook {
	const handler: HookHandler = (event) => {
		console.log(JSON.stringify({ event: 'agentos_event', type: event.type, agentId: event.agentId, seq: event.seq }));
	};
	return { id: 'console-logger', on: '*', handler };
}
