// ID generation helpers for the Agent OS module.

/** Generates a prefixed unique ID, e.g. "agent_3f2a..." */
export function generateId(prefix: string): string {
	return `${prefix}_${crypto.randomUUID()}`;
}
