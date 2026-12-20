import { rejectConsultation } from "../../domains/projects";
import type { Database } from "bun:sqlite";
import {
	artifactDefinitionV1,
	type Capabilities,
} from "../../domains/capabilities";
import type {
	PublicSubmit,
	ScreenObservation,
} from "../../domains/dialogue/contracts";
import type {
	ConsultationGate,
	ConsultationOrigin,
	Projects,
} from "../../domains/projects";
import { PROJECT_DOCUMENT_ADAPTER } from "../../domains/projects/contracts";
import type { SqliteStore } from "../../infrastructure/sqlite";
import {
	createProjectsAdapter,
	PROJECTS_TOOLCHAIN_ID,
	PROJECTS_ADAPTER_REF,
} from "./adapter";

export function consultationGate(
	projects: Projects,
	catalog: () => Pick<
		Capabilities,
		| "toolchainsInTransaction"
		| "toolchainBindingInTransaction"
		| "documentInTransaction"
		| "artifactsInTransaction"
	> | null,
	screen: (
		conversationId: string,
		sessionId: string,
	) => ScreenObservation | undefined,
	main: Pick<SqliteStore, "read">,
) {
	function load(db: Database, api = catalog()) {
		const active = api
			?.toolchainsInTransaction(db)
			.find((t) => t.id === PROJECTS_TOOLCHAIN_ID);
		if (!api || !active) return null;
		const doc = api.toolchainBindingInTransaction(db, active.revisionId)
			?.binding.document;
		return doc?.execution === "command" &&
			doc.adapterRef === PROJECTS_ADAPTER_REF
			? {
					doc,
					publication: doc.tools.some(
						(t) => t.operationId === "projects.consult",
					)
						? active.revisionId
						: null,
				}
			: null;
	}
	const binding = () => main.read(load);
	function requireOpen(conversationId: string, sent: ScreenObservation) {
		const live = screen(conversationId, sent.sessionId);
		if (
			sent.phase !== "ready" ||
			sent.selection === "loading" ||
			sent.selection === "error" ||
			live?.phase !== "ready" ||
			live.artifactRevisionId !== sent.artifactRevisionId ||
			live.sequence < sent.sequence
		)
			rejectConsultation("screen_expired");
	}
	function forInput({
		text,
		viewing,
		toolchainId,
		addressee,
		conversationId,
	}: PublicSubmit) {
		const sent = viewing?.screen;
		if (
			!sent ||
			!text ||
			(toolchainId && toolchainId !== PROJECTS_TOOLCHAIN_ID) ||
			(addressee && ("screen" in addressee || addressee.sessionId))
		)
			return null;
		const api = catalog();
		if (!api) return null;
		return main.read((db) => {
			const artifact = artifactDefinitionV1.safeParse(
				api.documentInTransaction(db, sent.artifactRevisionId)?.document,
			).data;
			// The first source's adapter owns the visible screen.
			const adapter = artifact?.sourceBindings[0]?.adapterRef;
			if (
				adapter !== PROJECTS_ADAPTER_REF &&
				adapter !== PROJECT_DOCUMENT_ADAPTER
			)
				return null;
			requireOpen(conversationId, sent);
			const current = load(db, api);
			if (
				!current ||
				!api
					.artifactsInTransaction(db)
					.some((entry) => entry.artifactRevisionId === sent.artifactRevisionId)
			)
				rejectConsultation("publication_changed");
			return { screen: sent, publication: current.publication };
		});
	}
	const operations = {
		artifact: () => binding()?.doc.artifactRevisionId,
		publication: () => binding()?.publication ?? null,
		screen,
		invoke<T>(
			db: Database,
			o: ConsultationOrigin,
			operation: string,
			perform: () => T,
		) {
			const current = binding();
			if (
				!current ||
				current.publication !== o.publication ||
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
	} satisfies ConsultationGate;
	return { ...operations, forInput, requireOpen };
}
