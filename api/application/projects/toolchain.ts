import type { Capabilities } from "../../domains/capabilities";
import {
	projectToolResult,
	type ProjectToolOrigin,
	type Projects,
} from "../../domains/projects";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { createProjectsAdapter, PROJECTS_TOOLCHAIN_ID } from "./adapter";

export function createProjectToolDispatch(
	store: SqliteStore,
	projects: Projects,
	capabilities: () => Pick<
		Capabilities,
		"toolchainsInTransaction" | "toolchainBindingInTransaction"
	> | null,
	main: Pick<SqliteStore, "read">,
) {
	const adapter = createProjectsAdapter(projects);
	return (operationName: string, origin: ProjectToolOrigin) =>
		store.write((db) => {
			const catalog = capabilities();
			const registered = main.read((core) => {
				const active = catalog
					?.toolchainsInTransaction(core)
					.find(({ id }) => id === PROJECTS_TOOLCHAIN_ID);
				return (
					active &&
					catalog?.toolchainBindingInTransaction(core, active.revisionId)
						?.binding.document
				);
			});
			const operation = registered?.tools.find(
				(entry) => entry.operationId === operationName,
			);
			if (!registered || registered.adapterRef !== adapter.ref || !operation)
				throw new Error("project_operation_unavailable");
			const result = adapter.invokeInTransaction(db, {
				operationName: operation.operationId,
				input: {},
				requestId: origin.intakeId,
				issuedAt: new Date().toISOString(),
				origin: {
					kind: "conversation",
					conversationId: origin.conversationId,
					messageId: origin.messageId,
					runId: origin.intakeId,
					owner: {
						rootRunId: origin.intakeId,
						taskId: origin.intakeId,
						cancelEpoch: 0,
					},
				},
			});
			return projectToolResult.parse(result.receipt);
		});
}
