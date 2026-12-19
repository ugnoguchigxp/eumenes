import type { Database } from "bun:sqlite";
import { createAgencyStatePort } from "../../domains/dialogue";
import type { DialogueService } from "../../domains/dialogue";
import type { AgencyHostDeps } from "./host-types";
import { createRebuildingAgencyHost } from "./rebuilding-host";
import { createBackgroundAdoption } from "./background-adoption";
import { createAgencyLlmPort } from "./llm-port";

/**
 * The agency host of the server: its background LLM port reads the token counts of a control call from the attempt
 * record, and it learns from the dialogue service (built after it) whether a conversation is busy and records its
 * own utterances there.
 */
export function assembleAgency(
	deps: {
		research?: Omit<Parameters<typeof createAgencyStatePort>[0], "now">;
	} & Pick<
		AgencyHostDeps,
		| "store"
		| "conversation"
		| "settings"
		| "memory"
		| "continuity"
		| "steward"
		| "routeSpeechInTransaction"
		| "onVoiceInput"
		| "state"
		| "steering"
		| "researchRevision"
		| "noteDocuments"
		| "goalResearchNoteInTransaction"
		| "goalWork"
		| "agendaGoals"
		| "curiosity"
		| "createCuriosity"
		| "cancelDiscoveryNote"
		| "publish"
		| "terminalObservationInTransaction"
		| "developmentTerminals"
		| "developmentPreview"
	> & {
			inference: AgencyHostDeps["inference"] &
				Parameters<typeof createAgencyLlmPort>[0]["inference"] & {
					attemptUsage?(attemptId: string): {
						model: string | null;
						inputTokens: number | null;
						outputTokens: number | null;
						cacheReadTokens: number | null;
					} | null;
					usage?(): Array<{
						id: string;
						model: string | null;
						inputTokens: number | null;
						outputTokens: number | null;
					}>;
					usageOfInTransaction?(
						db: Database,
						receipt: { requestId: string; attemptId: string; value: unknown },
					): {
						model: string | null;
						inputTokens: number | null;
						outputTokens: number | null;
						cacheReadTokens: number | null;
					} | null;
				};
		},
	dialogue: () => Pick<
		DialogueService,
		"conversationsWithActiveRunInTransaction" | "recordSpontaneousInTransaction"
	> &
		Partial<
			Pick<
				DialogueService,
				| "previewWorkInTransaction"
				| "backgroundDiagnosticInTransaction"
				| "activeSpecialistAgentLabelsInTransaction"
				| "sessionMessageIdsInTransaction"
				| "screenWorkInTransaction"
				| "repairDiagnosticReferenceInTransaction"
			>
		> &
		Partial<NonNullable<AgencyHostDeps["dialogueTargets"]>>,
) {
	const { store, inference } = deps;
	const state =
		deps.state ??
		(deps.research
			? createAgencyStatePort({
					...deps.research,
					cancelDevelopmentCorrection: (db, attempt) => {
						deps.developmentTerminals?.cancelQueuedInTransaction(
							db,
							attempt,
							"execution_cancelled",
						);
					},
					...(deps.cancelDiscoveryNote && {
						cancelDiscoveryNote: deps.cancelDiscoveryNote,
					}),
					...(deps.memory.referenceInputs
						? { memory: { referenceInputs: deps.memory.referenceInputs } }
						: {}),
					now: Date.now,
					repairDiagnostic: (db, conversationId, ref) =>
						dialogue().repairDiagnosticReferenceInTransaction?.(
							db,
							conversationId,
							ref,
						) ?? null,
				})
			: undefined);
	return createRebuildingAgencyHost({
		...deps,
		...(state ? { state } : {}),
		dialogueTargets: {
			hideExcludedInTransaction: (db, input) =>
				dialogue().hideExcludedInTransaction?.(db, input),
			targetsSettled: (conversationId) =>
				dialogue().targetsSettled?.(conversationId),
		},
		previewWorkInTransaction: (...args) =>
			dialogue().previewWorkInTransaction?.(...args) ?? null,
		screenWorkInTransaction: (db, conversationId) =>
			dialogue().screenWorkInTransaction?.(db, conversationId) ?? null,
		sessionMessagesInTransaction: (db, ids) =>
			dialogue().sessionMessageIdsInTransaction?.(db, ids) ?? new Set(),
		busyConversations: (db) =>
			dialogue().conversationsWithActiveRunInTransaction(db),
		pausedConversations: (db) =>
			new Set(
				[
					...(dialogue().activeSpecialistAgentLabelsInTransaction?.(db) ?? []),
				].flatMap(([id, label]) => (label === "Collaboration" ? [id] : [])),
			),
		backgroundDiagnostic: (db, conversationId) =>
			dialogue().backgroundDiagnosticInTransaction?.(db, conversationId) ??
			null,
		recordSpokeInTransaction: (db, input) =>
			dialogue().recordSpontaneousInTransaction(db, input),
		beginStepAdoption: () => createBackgroundAdoption(inference),
		createLlm: (next, pending) =>
			createAgencyLlmPort({
				pending,
				store,
				inference,
				next,
				// The receipt of a control call carries no token counts: read them from the in-memory attempt record.
				attemptUsage: (attemptId, requestId) => {
					const used =
						requestId && inference.usageOfInTransaction
							? store.read((db) =>
									inference.usageOfInTransaction!(db, {
										requestId,
										attemptId,
										value: "",
									}),
								)
							: inference.attemptUsage
								? inference.attemptUsage(attemptId)
								: inference.usage?.().find((a) => a.id === attemptId);
					return used
						? {
								model: used.model,
								inputTokens: used.inputTokens,
								outputTokens: used.outputTokens,
								cacheReadTokens:
									"cacheReadTokens" in used ? used.cacheReadTokens : null,
							}
						: null;
				},
			}),
	});
}
