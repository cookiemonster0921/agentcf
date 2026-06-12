// Time helpers for the Agent OS module.

/** Current time as an ISO-8601 string — the canonical timestamp format for events. */
export function now(): string {
	return new Date().toISOString();
}
