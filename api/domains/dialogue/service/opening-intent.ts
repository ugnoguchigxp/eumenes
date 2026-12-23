import type { Database } from "bun:sqlite";
import { withLogContext } from "../../../infrastructure/logger";
import type { PublicSubmit, Run } from "../contracts";
import type { DialogueDeps } from "./context";
import { conversationSystem } from "./conversation-input";
import { recentDiagnostics } from "./diagnostic-evidence";
import {
	visibleHistory,
	WORK_HISTORY_LENGTH,
	workHistoryOf,
} from "./visible-history";
import { localHarness, routeConversation } from "./harness";
import { parseChoice, strictChoiceSchema } from "./routed-choice";
import { intakeResources } from "./state-text";
import { source } from "./work-sources";
import {
	currentWorkSources,
	inputOf,
	intakeMessages,
	intakeOperations,
	intentRequest,
	type ProjectContext,
} from "./work-intent";

/** Draw the usual intake evidence without appending an unclassified utterance. */
function preview(
	deps: DialogueDeps,
	db: Database,
	sent: PublicSubmit,
	codex: boolean,
) {
	const { conversationId } = sent;
	const pending = new Set(
		deps.continuity.events
			.pendingInTransaction(db, conversationId)
			.flatMap((event) => event.messageIds),
	);
	const history = deps.conversation.input;
	const cut = history.cutInTransaction(db, conversationId)?.seq ?? 0;
	const options = {
		harness: localHarness,
		system: conversationSystem(deps, db, conversationId),
		pending,
		activeScreen: sent.viewing?.screen,
	};
	let limit = WORK_HISTORY_LENGTH + pending.size;
	let recent;
	for (;;) {
		const rows = history.latestUtterancesInTransaction(
			db,
			conversationId,
			limit,
		);
		recent = visibleHistory(
			deps,
			db,
			conversationId,
			options,
			rows.filter((u) => u.seq > cut),
		);
		// Closed screens or withheld rows may reduce the window. Expand only
		// until both the work history and the last presented reply are known.
		if (
			rows.length < limit ||
			rows[0]!.seq <= cut ||
			(recent.length >= WORK_HISTORY_LENGTH &&
				recent.some((u) => u.speaker === "agent"))
		)
			break;
		limit *= 2;
	}
	const latest = recent.findLast((u) => u.speaker === "agent");
	const routed = {
		...(deps.agency?.assignWorkInTransaction ? workHistoryOf(recent) : {}),
		resources: intakeResources(
			deps,
			db,
			latest?.collapsedMessageIds ? null : (latest ?? null),
		),
		diagnosticRefs: recentDiagnostics(deps, db, conversationId).map(
			({ ref }) => ref,
		),
	};
	const inputMessageId = deps.id();
	const messageIds = [...pending, inputMessageId];
	return {
		deps,
		routed,
		input: {
			conversationId,
			inputMessageId,
			routed,
			messages: [],
			final: { kind: "utterances" as const, messageIds, seqs: [] },
			codexLog: codex ? { history: [], current: messageIds } : undefined,
		},
	};
}

/** Same first decision as prepareWorkIntake. Only an ordinary run may inherit it. */
export async function openingIntent(
	deps: DialogueDeps,
	sent: PublicSubmit,
	projects: ProjectContext,
	signal: AbortSignal,
) {
	const { store, larm } = deps;
	const { conversationId, text } = sent;
	const subject = "intake:" + deps.id();
	const { requestId, codex, turn } = await store.write((db) => {
		signal.throwIfAborted();
		const snapshot = larm.snapshotInTransaction?.(db);
		if (!snapshot || !larm.captureInTransaction || !larm.executeStream)
			throw new Error("routed_turn_unavailable");
		routeConversation(snapshot);
		const requestId = larm.captureInTransaction(
			db,
			subject,
			"llm",
			Date.now() + 55_000,
			snapshot,
		);
		larm.setContextPolicyInTransaction?.(db, requestId, "exact");
		const codex = !!larm.llmUsesCodexInTransaction?.(db, requestId);
		return { requestId, codex, turn: preview(deps, db, sent, codex) };
	});
	try {
		const evidence = inputOf(turn, [], undefined, {
			text,
			createdAt: deps.clock(),
		});
		if (!evidence) throw new Error("work_intake_source_changed");
		const sources = evidence.history.map(({ id, revision }) => ({
			id,
			revision,
		}));
		const operations = intakeOperations(
			deps,
			deps.conversationAgent.operationContext?.(conversationId),
			true,
		);
		let repair: string | undefined;
		for (const step of ["intake", "intake_repair"] as const) {
			signal.throwIfAborted();
			const request = intentRequest(
				turn,
				evidence,
				false,
				operations,
				repair,
				projects,
			);
			const { messages, silent, selection } = intakeMessages(request, codex);
			const receipt = await withLogContext(
				{ phase: "generation", dialogueStep: step },
				() =>
					larm.executeStream!(
						requestId,
						messages,
						signal,
						undefined,
						undefined,
						undefined,
						{
							sessionRole: "main",
							agentSession: { conversationId, agentId: conversationId },
							refs: { messageIds: sources.map((s) => s.id), itemIds: [] },
							outputLimit: localHarness.call.outputLimit,
							retainRequest: true,
							outputSchema: request.schema,
							cloudOutputSchema:
								silent?.format ?? strictChoiceSchema(request.schema),
							...(codex && {
								codexFrame: "intake" as const,
								...(step === "intake" && { codexStage: "intake" as const }),
							}),
						},
					),
			);
			signal.throwIfAborted();
			const value =
				silent && selection
					? selection.expand(
							parseChoice(JSON.stringify(silent.decode(receipt.value))),
						)
					: parseChoice(receipt.value);
			const parsed = request.choices.safeParse(value);
			if (
				!parsed.success ||
				!value ||
				("authority" in parsed.data && !text.includes(parsed.data.authority))
			) {
				repair = parsed.success ? "authority_quote_mismatch" : "invalid_fields";
				continue;
			}
			const project = parsed.data.choice === "project";
			const validate = (db: Database) => {
				signal.throwIfAborted();
				if (
					!currentWorkSources(deps, db, conversationId, sources) ||
					!larm.acceptInTransaction?.(db, receipt)
				)
					throw new Error("work_intake_source_changed");
			};
			if (project) {
				await store.write(validate);
				return { project: true as const };
			}
			let adopted: string | undefined;
			return {
				project: false as const,
				adopt(db: Database, run: Run) {
					if (
						run.requestId !== sent.requestId ||
						run.conversationId !== conversationId ||
						run.specialistSessionId ||
						run.status !== "queued"
					)
						throw new Error("work_intake_source_changed");
					validate(db);
					const own = source(deps, db, conversationId, run.inputMessageId);
					if (!own || own.message.text !== text)
						throw new Error("work_intake_source_changed");
					adopted = run.id;
					(deps.openingIntents ??= new Map()).set(run.id, {
						requestId,
						decision: value,
						sources: [
							...sources,
							{ id: run.inputMessageId, revision: own.revision },
						],
					});
				},
				discard() {
					if (adopted) deps.openingIntents?.delete(adopted);
					return larm.cancelSubject?.(subject);
				},
			};
		}
		throw new Error("work_intent_invalid");
	} catch (error) {
		await larm.cancelSubject?.(subject);
		throw error;
	}
}
