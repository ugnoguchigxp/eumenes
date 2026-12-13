import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import type { Notice } from "../../../api/domains/dialogue/contracts";
import type { AppDialogue, RecordObservedResult } from "../../contracts";
import type { CancellablePlanningInference } from "../../../api/domains/inference";
import type {
	AdapterResult,
	DomainAdapter,
} from "../../../api/domains/tool-runtime";
import {
	createOthello,
	othelloPlay,
	type OthelloFinishedGame,
} from "../domain";
import type { QueueService } from "../../../api/domains/queue";
import type { SqliteStore } from "../../../api/infrastructure/sqlite";
import { getLogger } from "../../../api/infrastructure/logger";
import { toErrorCode } from "../../../api/infrastructure/error-code";
import { registerOthelloOpponent } from "./othello-opponent";

export const OTHELLO_ADAPTER_REF = "adapter:othello@1";
const artifactRevisionId = "artifact:othello.board@2";
const launcherReceiptId = "launcher";
export const describeOthelloAdapter = () => ({
	owner: "othello",
	operations: new Map([
		["othello.open", { inputSchemaRef: "builtin:emptyInput", effect: "read" }],
		[
			"othello.move",
			{ inputSchemaRef: "schema:othello-move@1", effect: "write" },
		],
		[
			"othello.start",
			{ inputSchemaRef: "schema:othello-start@2", effect: "write" },
		],
		[
			"othello.retry-opponent",
			{ inputSchemaRef: "schema:othello-retry@1", effect: "write" },
		],
		[
			"othello.play",
			{ inputSchemaRef: "builtin:othelloPlay", effect: "write" },
		],
		["othello.board", { inputSchemaRef: "builtin:emptyInput", effect: "read" }],
	] as const),
	queries: new Set(["query:othello.game@1"]),
	inputAdapters: new Map(),
	projections: new Set(["projection:othello.open@1"]),
	availability: "availability:othello@1",
	instant: true,
});

export type OthelloPorts = {
	othello?: ReturnType<typeof createOthello>;
	/** The writer the conversation's moves are saved with (absent: the conversation cannot move). */
	store?: SqliteStore;
	/** With `inference`: the conversation can play the other side (absent: only the search AI). */
	queue?: QueueService;
	inference?: CancellablePlanningInference;
	/** The conversation's notice input, once the dialogue exists (absent: nothing is told). */
	dialogue?: () => AppDialogue | undefined;
	recordObservedResult?: RecordObservedResult;
};

/**
 * The Othello screen and the conversation that plays along or against the user. The user's moves and new games come
 * from the screen, and each one is told to the conversation the screen is open in. The conversation places the
 * user's disc only through `othello.play`, on the board revision it saw; in a game it plays against the user, its own
 * moves are chosen by a job (`othello-opponent.ts`) and told when placed.
 */
const othelloOutcomes = {
	user: "利用者の勝ち",
	ai: "利用者の負け",
	draw: "引き分け",
} as const;

/** Memory's source of finished Othello games (the namespace of their evidence). */
export const OTHELLO_RESULT_SOURCE = "othello";
const othelloOutcomeText = (finished: OthelloFinishedGame) =>
	`オセロの対局結果 ${othelloOutcomes[finished.winner]}（利用者 ${finished.user}石、相手 ${finished.ai}石）`;

export function createOthelloAdapter(ports: OthelloPorts = {}): DomainAdapter {
	let outcomeConversationId: string | undefined;
	const withOutcomeConversation = <T>(
		conversationId: string | undefined,
		fn: () => T,
	): T => {
		const previous = outcomeConversationId;
		outcomeConversationId = conversationId;
		try {
			return fn();
		} finally {
			outcomeConversationId = previous;
		}
	};
	function screenOf(conversationId: string) {
		const screen = ports.dialogue?.()?.screenOf(conversationId);
		return screen?.artifactRevisionId === artifactRevisionId &&
			screen.phase === "ready"
			? screen
			: undefined;
	}
	const othello =
		ports.othello ??
		createOthello({
			recordResultInTransaction(db, finished) {
				const outcome = othelloOutcomeText(finished);
				ports.recordObservedResult?.(db, {
					source: OTHELLO_RESULT_SOURCE,
					id: String(finished.revision),
					ordinal: finished.revision,
					text: outcome,
				});
				if (!outcomeConversationId) return;
				const screen = screenOf(outcomeConversationId);
				if (!screen) return;
				ports
					.dialogue?.()
					?.recordScreenOutcomeInTransaction?.(
						db,
						outcomeConversationId,
						screen,
						"オセロ",
						outcome,
					);
			},
		});
	// The newest othello notice of each conversation: a newer one withdraws it while it has not started.
	const lastNotice = new Map<string, string>();
	const opponent =
		ports.store && ports.queue && ports.inference
			? registerOthelloOpponent({
					othello,
					store: ports.store,
					queue: ports.queue,
					inference: ports.inference,
					screenOf,
					withOutcomeConversation,
					notifyInTransaction: () => {
						const dialogue = ports.dialogue?.();
						return dialogue && dialogue.notifyInTransaction.bind(dialogue);
					},
					lastNotice,
				})
			: undefined;
	// What each screen write leaves to do once its transaction committed, by request id (a refused or rolled-back
	// request is never committed, and its entry is replaced if the same request comes again).
	const pending = new Map<
		string,
		{ notice: Notice | null; scheduled: boolean }
	>();
	function result(
		operationId: string,
		receipt: unknown,
		replay: boolean,
	): AdapterResult {
		return {
			receipt,
			replay,
			resultRefs: [],
			receiptRef: {
				owner: "othello",
				operationId,
				digest: createHash("sha256")
					.update(JSON.stringify(receipt))
					.digest("hex"),
			},
		};
	}
	function launcherResult(replay: boolean): AdapterResult {
		const receipt = { status: "ready_for_play" };
		return {
			...result(launcherReceiptId, receipt, replay),
			answerContext: {
				kind: "othello",
				result: JSON.stringify(receipt),
				truncated: false,
			},
		};
	}
	function screenWrite(
		db: Database,
		operationName: string,
		requestId: string,
		input: unknown,
		conversationId: string | undefined,
	) {
		switch (operationName) {
			case "othello.move":
				return withOutcomeConversation(conversationId, () =>
					othello.moveInTransaction(db, requestId, input),
				);
			case "othello.start":
				// No job can ask the conversation for its moves here: no game against it starts.
				return othello.startInTransaction(
					db,
					requestId,
					input,
					opponent ? conversationId : undefined,
				);
			case "othello.retry-opponent":
				return othello.retryOpponentInTransaction(db, requestId, input);
			default:
				throw new Error("capability_unavailable");
		}
	}
	return {
		ref: OTHELLO_ADAPTER_REF,
		describe: describeOthelloAdapter,
		availableInTransaction: () => true,
		conversationScreen: {
			instantOperations: new Set(["othello.play", "othello.board"]),
			memory: "history_only",
		},
		snapshotInTransaction: () => ({}),
		invokeInTransaction(db, request) {
			pending.delete(request.requestId);
			if (request.operationName === "othello.open")
				return launcherResult(false);
			const { origin } = request;
			if (origin.kind !== "ui") throw new Error("capability_unavailable");
			const saved = screenWrite(
				db,
				request.operationName,
				request.requestId,
				request.input,
				origin.conversationId,
			);
			if (saved.replay)
				return result(saved.receipt.id, saved.receipt, saved.replay);
			// The conversation to move: its move (and the notice of it) follows from the job.
			const scheduled = opponent?.scheduleInTransaction(db) ?? false;
			const screen = origin.conversationId
				? screenOf(origin.conversationId)
				: undefined;
			let notice: Notice | null = null;
			if (
				!scheduled &&
				origin.conversationId &&
				screen &&
				request.operationName !== "othello.retry-opponent"
			) {
				// Both inputs were validated by the write above.
				const input = request.input as {
					cell?: string;
					userColor?: "black" | "white";
				};
				const requestId = `othello-screen:${request.requestId}`;
				const supersedes = lastNotice.get(origin.conversationId);
				notice = {
					requestId,
					conversationId: origin.conversationId,
					screen,
					text: othello.screenNoticeInTransaction(
						db,
						input.cell
							? { kind: "moved", cell: input.cell }
							: { kind: "started", userColor: input.userColor ?? "black" },
					),
					...(supersedes ? { supersedes } : {}),
				};
			}
			pending.set(request.requestId, { notice, scheduled });
			return result(saved.receipt.id, saved.receipt, saved.replay);
		},
		afterCommit(requestId) {
			if (!requestId) return;
			const done = pending.get(requestId);
			pending.delete(requestId);
			if (!done) return;
			if (done.scheduled) ports.queue?.wake();
			const notice = done.notice;
			const dialogue = notice && ports.dialogue?.();
			if (!notice || !dialogue) return;
			if (
				screenOf(notice.conversationId)?.sessionId !== notice.screen?.sessionId
			)
				return;
			lastNotice.set(notice.conversationId, notice.requestId);
			void dialogue.notify(notice).catch(() => {
				getLogger("othello").warn("othello.notice_failed", {
					reason: "notice_rejected",
				});
			});
		},
		readInTransaction(db, id) {
			if (id === launcherReceiptId) return launcherResult(true);
			const receipt = othello.readInTransaction(db, id);
			return receipt ? result(receipt.id, receipt, true) : null;
		},
		sourceInTransaction(db, query) {
			if (query !== "query:othello.game@1") return null;
			const data = othello.gameInTransaction(db);
			return { revision: data.revision, data };
		},
		screenFactsInTransaction: (db, screen) =>
			othello.conversationFactsInTransaction(db, screen),
		targetInput: () => ({}),
		instant: {
			async run(operationName, input, signal, context) {
				const { store } = ports;
				if (!store) return { ok: false, code: "othello_unavailable" };
				signal.throwIfAborted();
				const assertCurrent = context?.assertCurrent;
				if (!assertCurrent) return { ok: false, code: "screen_closed" };
				try {
					if (operationName === "othello.board") {
						const answer = store.read((db) => {
							assertCurrent(db);
							return othello.boardAnswerInTransaction(db);
						});
						return { ok: true, answer };
					}
					if (operationName !== "othello.play")
						return { ok: false, code: "othello_unavailable" };
					const parsed = othelloPlay.safeParse(input);
					if (!parsed.success)
						return { ok: false, code: "invalid_othello_input" };
					const answer = await store.write((db) => {
						assertCurrent(db);
						return withOutcomeConversation(context?.conversationId, () =>
							othello.playInTransaction(
								db,
								`conversation:${crypto.randomUUID()}`,
								parsed.data,
							),
						);
					});
					return { ok: true, answer };
				} catch (error) {
					if (error instanceof Error && error.message === "screen_closed")
						return { ok: false, code: "screen_closed" };
					signal.throwIfAborted();
					// The code only (never the board or the conversation): why the move could not be saved.
					getLogger("othello").warn("othello.play_failed", {
						reason: toErrorCode(error, "othello_unavailable"),
					});
					return { ok: false, code: "othello_unavailable" };
				}
			},
		},
	};
}
