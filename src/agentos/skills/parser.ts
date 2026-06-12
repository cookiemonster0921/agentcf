// Minimal frontmatter/YAML-subset parser for skill markdown files.
//
// We deliberately avoid pulling in a full YAML library — skill frontmatter
// only ever needs scalars, inline/block string lists, and one level of
// nested maps (the `approval` block). This subset covers that without a
// dependency.

import type { Skill, SkillFrontmatter } from './SkillTypes';

type YamlValue = string | number | boolean | null | YamlValue[] | { [key: string]: YamlValue };

interface Line {
	indent: number;
	content: string;
}

function preprocess(text: string): Line[] {
	const lines: Line[] = [];
	for (const raw of text.split('\n')) {
		const trimmedRight = raw.replace(/\s+$/, '');
		if (trimmedRight.trim() === '' || trimmedRight.trim().startsWith('#')) continue;
		let indent = 0;
		while (indent < trimmedRight.length && trimmedRight[indent] === ' ') indent++;
		lines.push({ indent, content: trimmedRight.slice(indent) });
	}
	return lines;
}

function parseScalar(raw: string): YamlValue {
	const trimmed = raw.trim();
	if (trimmed === '') return null;
	if (trimmed === 'true') return true;
	if (trimmed === 'false') return false;
	if (trimmed === 'null' || trimmed === '~') return null;
	if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
	if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
		const inner = trimmed.slice(1, -1).trim();
		if (inner === '') return [];
		return inner.split(',').map(s => parseScalar(s.trim()));
	}
	if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
		return trimmed.slice(1, -1);
	}
	return trimmed;
}

/** Parse a block of lines at a given indentation level into a map or list. */
function parseBlock(lines: Line[], start: number, indent: number): [YamlValue, number] {
	if (start >= lines.length || lines[start].indent < indent) return [null, start];

	if (lines[start].content.startsWith('- ')) {
		const result: YamlValue[] = [];
		let i = start;
		while (i < lines.length && lines[i].indent === indent && lines[i].content.startsWith('- ')) {
			result.push(parseScalar(lines[i].content.slice(2)));
			i++;
		}
		return [result, i];
	}

	const result: Record<string, YamlValue> = {};
	let i = start;
	while (i < lines.length && lines[i].indent === indent) {
		const line = lines[i].content;
		const colonIdx = line.indexOf(':');
		if (colonIdx === -1) {
			i++;
			continue;
		}
		const key = line.slice(0, colonIdx).trim();
		const rest = line.slice(colonIdx + 1).trim();
		if (rest === '') {
			const next = lines[i + 1];
			if (next && next.indent > indent) {
				const [value, nextIndex] = parseBlock(lines, i + 1, next.indent);
				result[key] = value;
				i = nextIndex;
			} else {
				result[key] = [];
				i++;
			}
		} else {
			result[key] = parseScalar(rest);
			i++;
		}
	}
	return [result, i];
}

/** Parse a YAML-subset document into a plain object. */
export function parseFrontmatterYaml(text: string): Record<string, YamlValue> {
	const lines = preprocess(text);
	const [value] = parseBlock(lines, 0, 0);
	return (value as Record<string, YamlValue>) ?? {};
}

function asStringArray(value: YamlValue | undefined): string[] | undefined {
	if (!Array.isArray(value)) return undefined;
	return value.map(v => String(v));
}

/**
 * Parse a skill markdown file: `---\n<yaml frontmatter>\n---\n<body>`.
 * Throws if the file has no frontmatter block or is missing `name`/`description`.
 */
export function parseSkillMarkdown(raw: string): Skill {
	const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
	if (!match) {
		throw new Error('Skill markdown must start with a "---" frontmatter block');
	}
	const [, yamlBlock, body] = match;
	const parsed = parseFrontmatterYaml(yamlBlock);

	if (typeof parsed.name !== 'string' || typeof parsed.description !== 'string') {
		throw new Error('Skill frontmatter requires "name" and "description" string fields');
	}

	const approvalRaw = parsed.approval;
	const approval =
		approvalRaw && typeof approvalRaw === 'object' && !Array.isArray(approvalRaw)
			? (approvalRaw as SkillFrontmatter['approval'])
			: undefined;

	const frontmatter: SkillFrontmatter = {
		name: parsed.name,
		description: parsed.description,
		imports: asStringArray(parsed.imports),
		required_tools: asStringArray(parsed.required_tools),
		execution_mode: typeof parsed.execution_mode === 'string' ? (parsed.execution_mode as SkillFrontmatter['execution_mode']) : undefined,
		approval,
		output_contract: typeof parsed.output_contract === 'string' ? parsed.output_contract : undefined,
	};

	return { frontmatter, body: body.trim(), raw };
}
