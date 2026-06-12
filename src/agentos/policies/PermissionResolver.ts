// Resolves whether a given action is allowed, denied, or requires approval
// under an agent's effective policy.

import type { EffectivePolicy } from './ApprovalPolicy';

export type PermissionDecision = 'allow' | 'require_approval' | 'deny';

/** Check whether `toolName` is callable under `policy`. */
export function checkToolCall(policy: EffectivePolicy, toolName: string): PermissionDecision {
	const allowed = policy.allowedTools === '*' || policy.allowedTools.includes(toolName);
	if (!allowed) return 'deny';
	if (policy.requireApprovalForTools.includes(toolName)) return 'require_approval';
	return 'allow';
}

/** Check whether a network call is permitted under `policy`. */
export function checkNetworkAccess(policy: EffectivePolicy): PermissionDecision {
	if (!policy.allowNetwork) return 'deny';
	if (policy.requireApprovalForNetwork) return 'require_approval';
	return 'allow';
}

/** Check whether a file write is permitted under `policy`. */
export function checkFileWrite(policy: EffectivePolicy): PermissionDecision {
	if (!policy.allowFileWrite) return 'deny';
	if (policy.requireApprovalForFileWrite) return 'require_approval';
	return 'allow';
}

/** Check whether spawning a subagent at `childDepth` is permitted under `policy`. */
export function checkSubagentSpawn(policy: EffectivePolicy, childDepth: number): PermissionDecision {
	if (!policy.allowSubagentSpawn) return 'deny';
	if (childDepth > policy.maxSubagentDepth) return 'deny';
	return 'allow';
}
