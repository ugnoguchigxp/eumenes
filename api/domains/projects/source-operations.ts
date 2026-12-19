import type { ExecutionPort, ProjectStore } from "./ports";
import type { createProjectOutput } from "./output";
import type { Database } from "bun:sqlite";
import * as rows from "./repository";
import * as sources from "./repository/sources";

export function createProjectSourceOperations(
	store: ProjectStore,
	execution: ExecutionPort | undefined,
	output: ReturnType<typeof createProjectOutput>,
	time: () => string,
) {
	function own(db: Database, owner: string, projectId: string) {
		if (!rows.readProject(db, owner, projectId))
			throw new Error("project_not_found");
	}
	const missing = () => new Error("project_not_found");
	return {
		async forget(owner: string, projectId: string) {
			const ids = await store.write((db) => {
				own(db, owner, projectId);
				const ids =
					execution
						?.activeInTransaction(db, projectId)
						.flatMap(({ executionId }) => (executionId ? [executionId] : [])) ??
					[];
				execution?.forgetInTransaction(db, projectId);
				rows.eraseProject(db, projectId);
				return ids;
			});
			for (const id of ids) output.drop(id);
		},
		async withdraw(owner: string, projectId: string, requestId: string) {
			const ids = await store.write((db) => {
				own(db, owner, projectId);
				if (!rows.readRequest(db, projectId, requestId)) throw missing();
				const affected = sources.dependentRequests(db, projectId, requestId);
				const ids =
					execution
						?.activeInTransaction(db, projectId)
						.flatMap((task) =>
							task.executionId && affected.includes(task.requestId)
								? [task.executionId]
								: [],
						) ?? [];
				for (const id of affected) {
					execution?.cancelInTransaction?.(db, projectId, id);
					sources.closeSource(db, projectId, id, "withdrawn");
				}
				rows.touchProject(db, projectId, time());
				return ids;
			});
			for (const id of ids) output.drop(id);
		},
		async forgetSource(owner: string, projectId: string, sourceId: string) {
			const ids = await store.write((db) => {
				own(db, owner, projectId);
				const request = sources.sourceRequest(db, owner, projectId, sourceId);
				if (!request) throw missing();
				const affected = sources.dependentRequests(db, projectId, request);
				const ids =
					execution
						?.activeInTransaction(db, projectId)
						.flatMap((task) =>
							task.executionId && affected.includes(task.requestId)
								? [task.executionId]
								: [],
						) ?? [];
				if (affected.length === rows.requests(db, projectId).length) {
					execution?.forgetInTransaction(db, projectId);
					rows.eraseProject(db, projectId);
				} else {
					for (const id of affected)
						execution?.cancelInTransaction?.(db, projectId, id);
					const legacy = affected.flatMap(
						(id) =>
							execution?.executionsForRequestInTransaction?.(
								db,
								projectId,
								id,
							) ?? [],
					);
					sources.eraseRequests(db, projectId, affected, legacy);
					rows.touchProject(db, projectId, time());
				}
				return ids;
			});
			for (const id of ids) output.drop(id);
		},
	};
}
