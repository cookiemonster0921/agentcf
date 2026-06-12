// Artifact storage interface + in-memory implementation.
//
// Kept behind an interface so the Durable Object backend (AgentOSDO) can
// swap in SQLite-backed storage without changing AgentRuntime call sites.

import type { Artifact, ArtifactMeta } from './ArtifactTypes';

export interface ArtifactStore {
	/** Persist a new artifact and return its metadata. */
	put(artifact: Artifact): Promise<ArtifactMeta>;
	/** Fetch a single artifact (with content) by id. */
	get(artifactId: string): Promise<Artifact | null>;
	/** List metadata for all artifacts belonging to an agent. */
	listByAgent(agentId: string): Promise<ArtifactMeta[]>;
}

/** In-memory artifact store — used for tests and as a Phase 1 default. */
export class InMemoryArtifactStore implements ArtifactStore {
	private artifacts = new Map<string, Artifact>();

	async put(artifact: Artifact): Promise<ArtifactMeta> {
		this.artifacts.set(artifact.id, artifact);
		const { content: _content, ...meta } = artifact;
		return meta;
	}

	async get(artifactId: string): Promise<Artifact | null> {
		return this.artifacts.get(artifactId) ?? null;
	}

	async listByAgent(agentId: string): Promise<ArtifactMeta[]> {
		const result: ArtifactMeta[] = [];
		for (const artifact of this.artifacts.values()) {
			if (artifact.agentId === agentId) {
				const { content: _content, ...meta } = artifact;
				result.push(meta);
			}
		}
		return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
	}
}
