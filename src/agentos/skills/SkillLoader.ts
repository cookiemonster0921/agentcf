// SkillLoader — interface for loading skills from a source.
//
// Advanced feature (not implemented): a persistence-backed loader (e.g.
// skills uploaded to R2/D1 at runtime) that re-parses on demand. For the
// MVP, BundledSkillLoader simply wraps the statically-bundled SkillRegistry.

import { listSkills, getSkill } from './SkillRegistry';
import type { Skill } from './SkillTypes';

export interface SkillLoader {
	loadAll(): Promise<Skill[]>;
	load(name: string): Promise<Skill | null>;
}

/** Loader backed by the bundled, statically-parsed sample skills. */
export class BundledSkillLoader implements SkillLoader {
	async loadAll(): Promise<Skill[]> {
		return listSkills();
	}

	async load(name: string): Promise<Skill | null> {
		return getSkill(name);
	}
}
