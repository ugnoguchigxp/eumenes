import { isDeepStrictEqual } from "node:util";
import type { ConversationPrefix } from "./conversation-input";
import type { Database } from "bun:sqlite";
import type { PublicSubmit, Run } from "../contracts";
import type { Receipt } from "../../inference";
import { byId } from "../repository";
import { generationStale } from "./generation-stream";
import { bindTextAnswerAuthority } from "./answer-adoption";
import {
	DEFAULT_DEADLINE_MS,
	GENERATE_KIND,
	type DialogueDeps,
	type GenerateInput,
} from "./context";
import { captureLlmRoute, createPrepare } from "./generation-prepare";
import type { GenerationHandler } from "./generation-settle";
import { openingIntent as detailedOpening } from "./opening-intent";
import type { ProjectContext } from "./work-intent";
import { parkGenerationInTransaction } from "./targets-hold";
import { source } from "./work-sources";

type Claim = Parameters<GenerationHandler["prepareInTransaction"]>[1];
type Choice = Awaited<ReturnType<typeof detailedOpening>>;
type Voice = { utteranceId: string; valid(db: Database): void };
export class PrivateOpening extends Error {}
export type OpeningGeneration = ReturnType<typeof reservation>;

// Compare the history actually used, including material beyond the intake excerpts.
// The current time and the new utterance's event sequence are assigned at admission.
function openingHistory(prefix: ConversationPrefix) {
	return {
		messages: prefix.messages.map(({ role, content }) => ({ role, content })),
		carry: prefix.carry,
		recent: prefix.recent,
		summarySources: prefix.summarySourceRefs,
		reviewed: prefix.reviewedMemory,
	};
}

function openingEvidence(input: GenerateInput) {
	const { state: _transient, ...routed } = input.routed ?? {};
	return {
		inputRevision: input.inputRevision,
		messages: input.final.kind === "utterances" ? input.final.messageIds : null,
		utterances: input.utterances,
		memory: input.memoryItemIds,
		routed,
		screen: input.screenScope,
	};
}

// Corrections update the source message immediately. Its delivered utterance can
// still have the old wording, so comparing only the projected history misses them.
function watchOpeningSources(
	deps: DialogueDeps,
	db: Database,
	prefix: ConversationPrefix,
	pending: ReadonlySet<string>,
) {
	const ids = new Set(pending);
	for (const row of prefix.recent)
		if (row.messageId && !row.collapsedMessageIds) ids.add(row.messageId);
	if (!ids.size) return () => {};
	const after = deps.conversation.outboxHeadInTransaction(db);
	return (tx: Database) => {
		let cursor = after;
		for (;;) {
			const page = deps.conversation.changesInTransaction(tx, cursor, 200);
			for (const event of page) {
				if (event.kind !== "added" && ids.has(event.sourceId))
					throw Error("work_intake_source_changed");
				cursor = event.seq;
			}
			if (page.length < 200) return;
		}
	};
}

function reservation(
	deps: DialogueDeps,
	sent: PublicSubmit,
	projects: ProjectContext,
	signal: AbortSignal,
	voice?: Voice,
) {
	const { store, queue, larm } = deps;
	const { requestId, conversationId } = sent;
	const id = deps.id();
	const now = deps.clock();
	const deadlineAtMs = Date.parse(now) + DEFAULT_DEADLINE_MS;
	const run: Run = {
		id,
		conversationId,
		requestId,
		utteranceId: voice?.utteranceId ?? null,
		sourceKind: voice ? "voice" : "manual",
		inputMessageId: deps.id(),
		revision: 0,
		jobId: null,
		status: "queued",
		createdAt: now,
		updatedAt: now,
		deadlineAt: new Date(deadlineAtMs).toISOString(),
		error: null,
		answerMessageId: null,
		scheduleId: null,
		occurrenceId: null,
		specialistSessionId: null,
	};
	const selection = Promise.withResolvers<Choice>();
	const admitted = Promise.withResolvers<void>();
	void admitted.promise.catch(() => {});
	let phase: "pending" | "admitting" | "accepted" | "ended" = "pending";
	let inference: string | undefined;
	let claim: Claim;
	let owned = false;
	let history: ReturnType<typeof openingHistory> | undefined;
	let checkSources: ((tx: Database) => void) | undefined;
	function checkHistory(
		db: Database,
		prefix: ConversationPrefix,
		pending: ReadonlySet<string>,
	) {
		checkSources ??= watchOpeningSources(deps, db, prefix, pending);
		const next = openingHistory(prefix);
		if (history && !isDeepStrictEqual(history, next))
			throw Error("work_intake_source_changed");
		history = next;
	}
	let unresolved: readonly { id: string; what: string }[] = [];
	let choice: Choice | undefined;
	let stop: (() => void) | undefined;
	const active = () => deps.openings?.has(id) === true && !signal.aborted;
	function release() {
		history = undefined;
		checkSources = undefined;
		unresolved = [];
		signal.removeEventListener("abort", abort);
		deps.openings?.delete(id);
		stop?.();
	}
	function fail(error: unknown) {
		if (phase === "accepted" || phase === "ended") return;
		phase = "ended";
		release();
		selection.reject(error);
		admitted.reject(error);
		if (choice && !choice.project) void choice.discard()?.catch(() => {});
		if (!voice && inference) void larm.cancelSubject?.(id).catch(() => {});
	}
	function abort() {
		if (!deps.openings?.has(id)) return;
		fail(signal.reason);
		if (run.jobId) void queue.cancel(run.jobId).catch(() => {});
	}
	function current(db: Database) {
		signal.throwIfAborted();
		voice?.valid(db);
		checkSources?.(db);
		const job = queue.getInTransaction(db, claim.jobId);
		if (
			!active() ||
			!job ||
			job.state !== "running" ||
			job.owner !== claim.owner ||
			job.generation !== claim.generation ||
			job.attempt !== claim.attempt
		)
			throw Error("work_intake_source_changed");
	}
	return {
		sent,
		run,
		signal,
		fail,
		get admitting() {
			return phase === "admitting";
		},
		async start() {
			try {
				signal.throwIfAborted();
				await store.write((db) => {
					signal.throwIfAborted();
					voice?.valid(db);
					const { job } = queue.enqueueInTransaction(db, {
						scope: "dialogue",
						kind: GENERATE_KIND,
						dedupeKey: id,
						payload: { runId: id },
						subjectRef: id,
						lane: "interactive",
						resourceKey: "inference.llm",
						maxAttempts: 1,
						concurrencyKey: "conversation:" + conversationId,
						deadlineAtMs,
					});
					run.jobId = job.id;
					// The first generation precedes admission. Yield local curation in this same commit.
					deps.steward?.preemptLocalCurationInTransaction?.(db);
				});
				signal.addEventListener("abort", abort, { once: true });
				if (signal.aborted) abort();
				queue.wake();
			} catch (error) {
				fail(error);
			}
			return selection.promise;
		},
		prepare(db: Database, owner: Claim) {
			signal.throwIfAborted();
			voice?.valid(db);
			claim = owner;
			if (run.jobId !== owner.jobId) throw Error("opening_job_changed");
			if (
				parkGenerationInTransaction(deps, db, run, owner, (jobId) => {
					run.jobId = jobId;
				})
			)
				return { status: "stale" as const, reason: "targets_pending" };
			inference = voice
				? (larm.requestFor?.(db, voice.utteranceId, "llm") ?? undefined)
				: (captureLlmRoute(deps, db, id, deadlineAtMs) ??
					larm.requestFor?.(db, id, "llm") ??
					undefined);
			if (!inference) throw Error("routed_turn_unavailable");
			larm.setContextPolicyInTransaction?.(db, inference, "exact");
			owned = bindTextAnswerAuthority(
				deps,
				db,
				{ ...run, revision: 1 },
				inference,
				owner,
				active,
			);
			// Project existing context without advancing its cut, consuming notices or recording a prompt.
			// Neither the pending words nor a run are inserted. No writer spans a model call.
			db.exec("SAVEPOINT dialogue_opening");
			try {
				unresolved =
					deps.steward?.takeUnresolvedTargetsInTransaction(
						db,
						conversationId,
						"preview",
					) ?? [];
				const prepared = createPrepare(deps, {
					owned,
					unresolved,
					checkHistory,
					preview: { run, text: sent.text, requestId: inference },
				})(db, owner);
				if (prepared.status !== "ready") throw Error(prepared.reason);
				return prepared;
			} finally {
				db.exec("ROLLBACK TO dialogue_opening");
				db.exec("RELEASE dialogue_opening");
			}
		},
		async decide(input: GenerateInput, work: boolean, receipt?: Receipt) {
			if (phase === "accepted") return;
			if (phase !== "pending") return admitted.promise;
			store.read(current);
			if (work) {
				choice = await detailedOpening(deps, sent, projects, signal);
				store.read(current);
				if (choice.project) {
					phase = "ended";
					release();
					if (!voice) void larm.cancelSubject?.(id).catch(() => {});
					selection.resolve(choice);
					throw new PrivateOpening();
				}
			}
			phase = "admitting";
			selection.resolve({
				project: false,
				adopt(db, actual) {
					current(db);
					if (
						actual.id !== id ||
						actual.jobId !== claim.jobId ||
						actual.inputMessageId !== run.inputMessageId ||
						actual.status !== "queued" ||
						actual.specialistSessionId ||
						source(deps, db, conversationId, actual.inputMessageId)?.message
							.text !== sent.text
					)
						throw Error("work_intake_source_changed");
					if (choice && !choice.project) choice.adopt(db, actual);
					const notices =
						deps.steward?.takeUnresolvedTargetsInTransaction(
							db,
							conversationId,
							new Set(unresolved.map(({ id }) => id)),
						) ?? [];
					if (
						notices.length !== unresolved.length ||
						notices.some(
							({ id, what }, i) =>
								id !== unresolved[i]?.id || what !== unresolved[i]?.what,
						)
					)
						throw Error("work_intake_source_changed");
					const next = createPrepare(deps, { owned, unresolved, checkHistory })(
						db,
						claim,
					);
					if (next.status !== "ready") throw Error(next.reason);
					const accepted = next.input;
					// Receipt authority requires a running job. The queued row is only an intermediate
					// state inside this transaction, before createPrepare performs the transition.
					if (
						(receipt &&
							(receipt.requestId !== inference ||
								!larm.validateReceiptInTransaction?.(db, receipt))) ||
						accepted.requestId !== inference ||
						!isDeepStrictEqual(
							openingEvidence(input),
							openingEvidence(accepted),
						) ||
						generationStale(deps, db, input)
					)
						throw Error("work_intake_source_changed");
					// Resume only once the whole multi-domain transaction has committed.
					stop = store.onCommit(() => {
						if (store.read((tx) => byId(tx, id))?.status !== "running") return;
						Object.assign(input, accepted);
						phase = "accepted";
						release();
						admitted.resolve();
					});
				},
				async discard() {
					fail(Error("opening_not_accepted"));
				},
			});
			return admitted.promise;
		},
	};
}

export function openingIntent(
	deps: DialogueDeps,
	sent: PublicSubmit,
	projects: ProjectContext,
	signal: AbortSignal,
	voice?: Voice,
) {
	const opening = reservation(deps, sent, projects, signal, voice);
	(deps.openings ??= new Map()).set(opening.run.id, opening);
	return opening.start();
}
