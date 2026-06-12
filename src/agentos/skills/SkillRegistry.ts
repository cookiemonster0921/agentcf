// SkillRegistry — loads and parses the bundled sample skills.
//
// MVP: skills are bundled markdown files imported as raw text (see
// wrangler.jsonc's "Text" module rule and ../markdown.d.ts) and parsed once
// at module load. There is no dynamic skill upload yet — see SkillLoader for
// the interface that future persistence-backed loading should implement.

import dailyResearchBriefMd from './samples/daily-research-brief.md';
import emailDraftMd from './samples/email-draft.md';
import browserResearchMd from './samples/browser-research.md';
import { parseSkillMarkdown } from './parser';
import type { Skill } from './SkillTypes';

const BUNDLED_SKILL_SOURCES: string[] = [dailyResearchBriefMd, emailDraftMd, browserResearchMd];

const registry = new Map<string, Skill>();
for (const source of BUNDLED_SKILL_SOURCES) {
	const skill = parseSkillMarkdown(source);
	registry.set(skill.frontmatter.name, skill);
}

/** Look up a skill by its frontmatter `name`. */
export function getSkill(name: string): Skill | null {
	return registry.get(name) ?? null;
}

/** List all registered skills. */
export function listSkills(): Skill[] {
	return [...registry.values()];
}
