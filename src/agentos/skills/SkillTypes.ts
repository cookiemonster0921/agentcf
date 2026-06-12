// Skill types.
//
// Skills are markdown files with YAML frontmatter. They are *declarative
// instructions*, not executable code — for the MVP they are loaded and
// displayed (and their `approval`/`required_tools` fields feed the policy
// resolver), but the body is not yet executed as a workflow.

import type { PolicyRules } from '../policies/ApprovalPolicy';

/** Execution mode declared by a skill — informational for MVP. */
export type SkillExecutionMode = 'manual' | 'autonomous' | 'supervised';

/** Parsed frontmatter fields understood by the MVP. */
export interface SkillFrontmatter {
	name: string;
	description: string;
	/** Names of other skills this skill depends on / imports. */
	imports?: string[];
	/** Tool names this skill expects to use. */
	required_tools?: string[];
	execution_mode?: SkillExecutionMode;
	/** Approval policy overrides this skill imposes (subset of PolicyRules). */
	approval?: Partial<PolicyRules>;
	/** Free-form description of the expected output, shown in the dashboard. */
	output_contract?: string;
}

/** A fully parsed skill: frontmatter metadata + markdown body. */
export interface Skill {
	frontmatter: SkillFrontmatter;
	/** The markdown instructions body (everything after the frontmatter). */
	body: string;
	/** Raw source file content, kept for display/debugging. */
	raw: string;
}
