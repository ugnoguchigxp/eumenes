import type { Database } from "bun:sqlite";
import { StaleAnswerInput } from "../../inference";
import type { Run } from "../contracts";
import { byId } from "../repository";
import type { DialogueDeps } from "./context";
import {
	conversationPrefixFrom,
	moveCutInTransaction,
	pendingMessageIdsInTransaction,
	type ConversationPrefix,
} from "./conversation-input";
import {
	planHistory,
	summaryRefsValid,
	type WorkingLimits,
} from "./summary-format";

type Projection = Parameters<typeof conversationPrefixFrom>[3];

/** The main thread may be selected after fitting. No cut, activation or thread binding until adoption. */
export function codexBoundary(
	deps: DialogueDeps,
	run: Run,
	input: Projection,
	prefix: ConversationPrefix,
	limits: WorkingLimits,
	signal: AbortSignal,
) {
	const { conversationId } = run;
	const store = deps.conversation.input;
	const base = prefix.cut;
	let thread: string | undefined;
	let candidate: ReturnType<typeof project> | undefined;
	function validate(db: Database) {
		signal.throwIfAborted();
		const current = byId(db, run.id);
		const cut = store.cutInTransaction(db, conversationId);
		if (
			!base ||
			!cut ||
			current?.status !== "running" ||
			current.revision !== run.revision ||
			cut.revision !== base.revision ||
			cut.seq !== base.seq ||
			cut.codexThreadId !== base.codexThreadId ||
			!summaryRefsValid(
				deps,
				db,
				conversationId,
				prefix.summarySourceRefs ?? [],
			)
		)
			throw new StaleAnswerInput();
		return cut;
	}
	function project(db: Database) {
		const cut = validate(db);
		const pending = new Set([
			...input.pending,
			...pendingMessageIdsInTransaction(deps, db, conversationId),
		]);
		const shown = prefix.recent.filter(
			(u) => u.speaker !== "user" || !u.messageId || !pending.has(u.messageId),
		);
		const last = store
			.latestUtterancesInTransaction(db, conversationId, pending.size + 1)
			.findLast(
				(u) =>
					u.speaker !== "user" || !u.messageId || !pending.has(u.messageId),
			);
		const through = last?.seq ?? cut.seq;
		if (through <= cut.seq) return;
		// Never advance past a new, unseen exchange that arrived while the model was running.
		if (
			shown.length &&
			shown.at(-1)!.seq < through &&
			!prefix.recent.some((u) => u.seq === through)
		)
			throw new StaleAnswerInput();
		const nowMs = Date.parse(deps.clock());
		const history = planHistory(
			deps,
			db,
			conversationId,
			cut,
			shown,
			new Date(nowMs).toISOString(),
			{ limits, through },
		);
		// Transient screen turns deliberately contribute no summary material.
		if (shown.some((u) => !u.screenScope) && !history.summary)
			throw new StaleAnswerInput();
		const next = conversationPrefixFrom(deps, db, conversationId, {
			...input,
			assignRefs: false,
			pending,
			utterances: shown,
			preview: history,
		});
		return { history, next, nowMs };
	}
	return {
		preview(threadId?: string) {
			if (threadId !== undefined) thread = threadId;
			candidate ??= deps.store.readSnapshot(project);
			return candidate?.next;
		},
		async confirm() {
			if (!candidate && (!thread || thread === base?.codexThreadId)) {
				deps.store.readSnapshot(validate);
				return;
			}
			const adopted = await deps.store.write((db) => {
				validate(db);
				if (candidate) {
					const { history, nowMs, next } = candidate;
					const checked = project(db);
					if (
						!checked ||
						checked.history.seq !== history.seq ||
						checked.next.summary !== next.summary ||
						JSON.stringify(checked.next.summarySourceRefs) !==
							JSON.stringify(next.summarySourceRefs) ||
						checked.next.memory !== next.memory
					)
						throw new StaleAnswerInput();
					history.apply(db);
					moveCutInTransaction(deps, db, conversationId, {
						...input,
						seq: history.seq,
						nowMs,
						freezeMemory: true,
					});
				}
				if (thread)
					store.bindCodexThreadInTransaction(db, conversationId, thread);
				const cut = store.cutInTransaction(db, conversationId);
				return { ...(candidate?.next ?? prefix), cut };
			});
			return adopted;
		},
	};
}
