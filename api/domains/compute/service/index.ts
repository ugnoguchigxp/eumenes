import type { SqliteStore } from "../../../infrastructure/sqlite";
import { artifact, list, owned, view } from "../repository";

export function createComputeHistory(store: SqliteStore) {
	return {
		list: (owner: string) => store.read((db) => list(db, owner)),
		get: (owner: string, id: string) =>
			store.read((db) => view(db, owned(db, owner, id))),
		artifact: (owner: string, id: string, artifactId: string) =>
			store.read((db) => artifact(db, owner, id, artifactId)),
	};
}

export type ComputeHistory = ReturnType<typeof createComputeHistory>;
