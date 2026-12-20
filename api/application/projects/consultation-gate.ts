import type { Database } from "bun:sqlite";
import type { Capabilities } from "../../domains/capabilities";
import type {
	ConsultationGate,
	ConsultationOrigin,
	Projects,
} from "../../domains/projects";
import {
	createProjectsAdapter,
	PROJECTS_TOOLCHAIN_ID,
	PROJECTS_ADAPTER_REF,
} from "./adapter";

export function consultationGate(
	projects: Projects,
	catalog: () => Pick<
		Capabilities,
		"toolchainsInTransaction" | "toolchainBindingInTransaction"
	> | null,
	screen: ConsultationGate["screen"],
	main: Pick<import("../../infrastructure/sqlite").SqliteStore,"read">,
): ConsultationGate {
	function load(db: Database) {
		const api = catalog();
		const active = api
			?.toolchainsInTransaction(db)
			.find((t) => t.id === PROJECTS_TOOLCHAIN_ID);
		if (!api || !active) return null;
		const doc = api.toolchainBindingInTransaction(db, active.revisionId)
			?.binding.document;
		return doc?.execution === "command" &&
			doc.adapterRef === PROJECTS_ADAPTER_REF &&
			doc.tools.some((t) => t.operationId === "projects.consult")
			? { doc, revision: active.revisionId }
			: null;
	}
	const binding=(_db:Database)=>main.read(load);
	return {
		artifact: (db) => binding(db)?.doc.artifactRevisionId,
		publication: (db) => binding(db)?.revision ?? null,
		screen,
		invoke<T>(
			db: Database,
			o: ConsultationOrigin,
			operation: string,
			perform: () => T,
		) {
			const current = binding(db);
			if (
				!current ||
				current.revision !== o.publication ||
				!current.doc.tools.some((t) => t.operationId === operation)
			)
				throw new Error("project_operation_unavailable");
			let completed = false;
			let result!: T;
			const adapter = createProjectsAdapter(projects, (id, op, cid) => {
				if (
					completed ||
					id !== o.intakeId ||
					op !== operation ||
					cid !== o.conversationId
				)
					throw new Error("project_operation_unavailable");
				completed = true;
				result = perform();
				return true;
			});
			adapter.invokeInTransaction(db, {
				operationName: operation,
				input: {},
				requestId: o.intakeId,
				issuedAt: new Date().toISOString(),
				origin: {
					kind: "conversation",
					conversationId: o.conversationId,
					messageId: o.intakeId,
					runId: o.intakeId,
					owner: { rootRunId: o.intakeId, taskId: o.intakeId, cancelEpoch: 0 },
				},
			});
			if (!completed) throw new Error("project_operation_unavailable");
			return result;
		},
	};
}
