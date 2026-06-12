// Artifact types.
//
// MVP supports simple text artifacts only (e.g. markdown reports, drafts,
// logs). Binary/file artifacts are an advanced feature — the metadata shape
// below already accommodates a `kind` field so larger artifact types can be
// added later without breaking existing data.

export type ArtifactKind = 'text';

/** Metadata for an artifact, independent of its content. */
export interface ArtifactMeta {
	id: string;
	agentId: string;
	name: string;
	kind: ArtifactKind;
	createdAt: string;
	sizeBytes: number;
}

/** A full artifact including its content (text-only for MVP). */
export interface Artifact extends ArtifactMeta {
	content: string;
}
