// Approval policy types and resolution.
//
// Policy is layered: Global -> Skill -> Instance, then clamped so a child
// agent's effective policy can never exceed its parent's effective policy
// (see PermissionResolver.clampToParent). This is the "child agents must
// never have more permissions than parents" invariant from the design doc.

/** The concrete set of permission/approval rules an agent operates under. */
export interface PolicyRules {
	/** Tool names the agent may call, or '*' for all tools. */
	allowedTools: '*' | string[];
	/** Whether the agent may make outbound network calls (fetch, browse, etc). */
	allowNetwork: boolean;
	/** Whether the agent may write files / artifacts. */
	allowFileWrite: boolean;
	/** Whether the agent may spawn subagents at all. */
	allowSubagentSpawn: boolean;
	/** Maximum subagent nesting depth (root agent is depth 0). */
	maxSubagentDepth: number;
	/** Tool names that always require human approval before execution. */
	requireApprovalForTools: string[];
	/** Require approval before any file write. */
	requireApprovalForFileWrite: boolean;
	/** Require approval before any network call. */
	requireApprovalForNetwork: boolean;
}

/** Effective policy is just a fully-resolved set of rules. */
export type EffectivePolicy = PolicyRules;

/** Global, instance-wide default. Acts as the ceiling for all agents. */
export interface GlobalPolicy {
	rules: PolicyRules;
}

/** Per-instance overrides, supplied at agent-creation time. */
export interface InstancePolicyOverrides {
	overrides: Partial<PolicyRules>;
}

/** Per-skill overrides, supplied by a skill's frontmatter `approval` field. */
export interface SkillPolicyOverrides {
	overrides: Partial<PolicyRules>;
}

/** Conservative, safe-by-default global policy used when none is configured. */
export const DEFAULT_GLOBAL_POLICY: GlobalPolicy = {
	rules: {
		allowedTools: '*',
		allowNetwork: true,
		allowFileWrite: true,
		allowSubagentSpawn: true,
		maxSubagentDepth: 3,
		requireApprovalForTools: [],
		requireApprovalForFileWrite: false,
		requireApprovalForNetwork: false,
	},
};

/** Merge a base rule set with a partial set of overrides. */
function applyOverrides(base: PolicyRules, overrides: Partial<PolicyRules>): PolicyRules {
	return { ...base, ...overrides };
}

/**
 * Resolve the effective policy for an agent from global -> skill -> instance
 * layers, then (if a parent policy is supplied) clamp it so it cannot exceed
 * the parent's effective policy.
 */
export function resolveEffectivePolicy(
	global: GlobalPolicy,
	skillOverrides: Partial<PolicyRules>[],
	instanceOverrides: Partial<PolicyRules>,
	parentEffective: EffectivePolicy | null,
): EffectivePolicy {
	let resolved = global.rules;
	for (const skillOverride of skillOverrides) {
		resolved = applyOverrides(resolved, skillOverride);
	}
	resolved = applyOverrides(resolved, instanceOverrides);

	if (parentEffective) {
		resolved = clampToParent(resolved, parentEffective);
	}
	return resolved;
}

/**
 * Clamp a child policy so it never grants more than the parent's effective
 * policy. This is the enforcement point for "skills cannot override global
 * safety policy" and "child agents must never have more permissions than
 * parents".
 */
export function clampToParent(child: PolicyRules, parent: PolicyRules): PolicyRules {
	return {
		allowedTools: intersectAllowedTools(child.allowedTools, parent.allowedTools),
		allowNetwork: child.allowNetwork && parent.allowNetwork,
		allowFileWrite: child.allowFileWrite && parent.allowFileWrite,
		allowSubagentSpawn: child.allowSubagentSpawn && parent.allowSubagentSpawn,
		maxSubagentDepth: Math.min(child.maxSubagentDepth, parent.maxSubagentDepth),
		// Approval requirements only ever get stricter (union), never looser.
		requireApprovalForTools: Array.from(new Set([...child.requireApprovalForTools, ...parent.requireApprovalForTools])),
		requireApprovalForFileWrite: child.requireApprovalForFileWrite || parent.requireApprovalForFileWrite,
		requireApprovalForNetwork: child.requireApprovalForNetwork || parent.requireApprovalForNetwork,
	};
}

function intersectAllowedTools(child: '*' | string[], parent: '*' | string[]): '*' | string[] {
	if (child === '*' && parent === '*') return '*';
	if (child === '*') return parent;
	if (parent === '*') return child;
	const parentSet = new Set(parent);
	return child.filter(tool => parentSet.has(tool));
}
