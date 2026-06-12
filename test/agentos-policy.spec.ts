import { describe, it, expect } from 'vitest';
import { DEFAULT_GLOBAL_POLICY, clampToParent, resolveEffectivePolicy, type PolicyRules } from '../src/agentos/policies/ApprovalPolicy';
import { checkSubagentSpawn, checkToolCall } from '../src/agentos/policies/PermissionResolver';

const BASE = DEFAULT_GLOBAL_POLICY.rules;

describe('clampToParent', () => {
	it('never grants more boolean permissions than the parent', () => {
		const child: PolicyRules = { ...BASE, allowNetwork: true, allowFileWrite: true, allowSubagentSpawn: true };
		const parent: PolicyRules = { ...BASE, allowNetwork: false, allowFileWrite: true, allowSubagentSpawn: false };
		const result = clampToParent(child, parent);
		expect(result.allowNetwork).toBe(false);
		expect(result.allowFileWrite).toBe(true);
		expect(result.allowSubagentSpawn).toBe(false);
	});

	it('intersects allowedTools', () => {
		const child: PolicyRules = { ...BASE, allowedTools: ['search', 'fetch_page', 'write_file'] };
		const parent: PolicyRules = { ...BASE, allowedTools: ['search', 'fetch_page'] };
		expect(clampToParent(child, parent).allowedTools).toEqual(['search', 'fetch_page']);
	});

	it('takes the minimum maxSubagentDepth', () => {
		const child: PolicyRules = { ...BASE, maxSubagentDepth: 5 };
		const parent: PolicyRules = { ...BASE, maxSubagentDepth: 2 };
		expect(clampToParent(child, parent).maxSubagentDepth).toBe(2);
	});

	it('unions approval requirements (only ever stricter)', () => {
		const child: PolicyRules = { ...BASE, requireApprovalForFileWrite: false, requireApprovalForTools: ['fetch_page'] };
		const parent: PolicyRules = { ...BASE, requireApprovalForFileWrite: true, requireApprovalForTools: ['search'] };
		const result = clampToParent(child, parent);
		expect(result.requireApprovalForFileWrite).toBe(true);
		expect(result.requireApprovalForTools.sort()).toEqual(['fetch_page', 'search']);
	});

	it('"*" allowedTools never expands beyond a restricted parent', () => {
		const child: PolicyRules = { ...BASE, allowedTools: '*' };
		const parent: PolicyRules = { ...BASE, allowedTools: ['search'] };
		expect(clampToParent(child, parent).allowedTools).toEqual(['search']);
	});
});

describe('resolveEffectivePolicy', () => {
	it('applies skill then instance overrides on top of the global policy', () => {
		const resolved = resolveEffectivePolicy(DEFAULT_GLOBAL_POLICY, [{ allowFileWrite: false }], { allowNetwork: false }, null);
		expect(resolved.allowFileWrite).toBe(false);
		expect(resolved.allowNetwork).toBe(false);
		// Untouched fields fall back to the global default.
		expect(resolved.allowSubagentSpawn).toBe(BASE.allowSubagentSpawn);
	});

	it('clamps the result to a parent effective policy', () => {
		const parentEffective = { ...BASE, allowNetwork: false };
		const resolved = resolveEffectivePolicy(DEFAULT_GLOBAL_POLICY, [], { allowNetwork: true }, parentEffective);
		expect(resolved.allowNetwork).toBe(false);
	});
});

describe('PermissionResolver', () => {
	it('checkToolCall denies tools outside allowedTools', () => {
		const policy = { ...BASE, allowedTools: ['search'] };
		expect(checkToolCall(policy, 'search')).toBe('allow');
		expect(checkToolCall(policy, 'fetch_page')).toBe('deny');
	});

	it('checkToolCall requires approval when listed', () => {
		const policy = { ...BASE, allowedTools: '*' as const, requireApprovalForTools: ['fetch_page'] };
		expect(checkToolCall(policy, 'fetch_page')).toBe('require_approval');
		expect(checkToolCall(policy, 'search')).toBe('allow');
	});

	it('checkSubagentSpawn enforces maxSubagentDepth', () => {
		const policy = { ...BASE, allowSubagentSpawn: true, maxSubagentDepth: 1 };
		expect(checkSubagentSpawn(policy, 1)).toBe('allow');
		expect(checkSubagentSpawn(policy, 2)).toBe('deny');
	});

	it('checkSubagentSpawn denies when spawning is disabled', () => {
		const policy = { ...BASE, allowSubagentSpawn: false };
		expect(checkSubagentSpawn(policy, 1)).toBe('deny');
	});
});
