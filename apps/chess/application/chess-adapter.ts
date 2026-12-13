import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import type { Notice } from "../../../api/domains/dialogue/contracts";
import type { AppDialogue, RecordObservedResult } from "../../contracts";
import type { CancellablePlanningInference } from "../../../api/domains/inference";
import type {
	AdapterResult,
	DomainAdapter,
} from "../../../api/domains/tool-runtime";
import { createChess, chessPlay, type ChessFinishedGame } from "../domain";
import type { QueueService } from "../../../api/domains/queue";
import type { SqliteStore } from "../../../api/infrastructure/sqlite";
import { getLogger } from "../../../api/infrastructure/logger";
import { toErrorCode } from "../../../api/infrastructure/error-code";
import { registerChessOpponent } from "./chess-opponent";

export const CHESS_ADAPTER_REF = "adapter:chess@1";
const artifactRevisionId = "artifact:chess.board@1";
const launcherReceiptId = "launcher";
export const describeChessAdapter = () => ({
	owner: "chess",
	operations: new Map([
		["chess.open", { inputSchemaRef: "builtin:emptyInput", effect: "read" }],
		["chess.move", { inputSchemaRef: "schema:chess-move@1", effect: "write" }],
		[
			"chess.start",
			{ inputSchemaRef: "schema:chess-start@1", effect: "write" },
		],
		[
			"chess.retry-opponent",
			{ inputSchemaRef: "schema:chess-retry@1", effect: "write" },
		],
		["chess.play", { inputSchemaRef: "builtin:chessPlay", effect: "write" }],
		["chess.board", { inputSchemaRef: "builtin:emptyInput", effect: "read" }],
	] as const),
	queries: new Set(["query:chess.game@1"]),
	inputAdapters: new Map(),
	projections: new Set(["projection:chess.open@1"]),
	availability: "availability:chess@1",
	instant: true,
});

export type ChessPorts = {
	chess?: ReturnType<typeof createChess>;
	/** The writer the conversation's moves are saved with (absent: the conversation cannot move). */
	store?: SqliteStore;
	/** With `inference`: the conversation can play the other side (absent: only the search AI). */
	queue?: QueueService;
	inference?: CancellablePlanningInference;
	/** The conversation's notice input, once the dialogue exists (absent: nothing is told). */
	dialogue?: () => AppDialogue | undefined;
	recordObservedResult?: RecordObservedResult;
};

const chessOutcomes = {
	user: "利用者の勝ち",
	ai: "利用者の負け",
	draw: "引き分け",
} as const;

const chessDrawReasons = {
	stalemate: "ステイルメイト",
	insufficient: "駒不足",
	fifty: "50手ルール",
	repetition: "同一局面3回",
} as const;

/** Memory's source of finished chess games (the namespace of their evidence). */
export const CHESS_RESULT_SOURCE = "chess";

function formatChessOutcome(finished: ChessFinishedGame): string {
	const detail =
		finished.reason === "checkmate"
			? "チェックメイト"
			: chessDrawReasons[finished.reason];
	return `チェスの対局結果 ${chessOutcomes[finished.winner]}（${detail}）`;
}

/**
 * The Chess screen and the conversation that plays along or against the user. The user's moves and new games come
 * from the screen, and each one is told to the conversation the screen is open in. The conversation places the
 * user's pieces only through `chess.play`, on the board revision it saw; in a game it plays against the user, its own
 * moves are chosen by a job (`chess-opponent.ts`) and told when placed.
 */
export function createChessAdapter(ports: ChessPorts = {}): DomainAdapter {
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
	const chess =
		ports.chess ??
		createChess({
			recordResultInTransaction(db, finished) {
				ports.recordObservedResult?.(db, {
					source: CHESS_RESULT_SOURCE,
					id: String(finished.revision),
					ordinal: finished.revision,
					text: formatChessOutcome(finished),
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
						"チェス",
						formatChessOutcome(finished),
					);
			},
		});
	// The newest chess notice of each conversation: a newer one withdraws it while it has not started.
	const lastNotice = new Map<string, string>();
	const opponent =
		ports.store && ports.queue && ports.inference
			? registerChessOpponent({
					chess,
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
				owner: "chess",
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
				kind: "chess",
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
			case "chess.move":
				return withOutcomeConversation(conversationId, () =>
					chess.moveInTransaction(db, requestId, input),
				);
			case "chess.start":
				// No job can ask the conversation for its moves here: no game against it starts.
				return chess.startInTransaction(
					db,
					requestId,
					input,
					opponent ? conversationId : undefined,
				);
			case "chess.retry-opponent":
				return chess.retryOpponentInTransaction(db, requestId, input);
			default:
				throw new Error("capability_unavailable");
		}
	}
	return {
		ref: CHESS_ADAPTER_REF,
		describe: describeChessAdapter,
		availableInTransaction: () => true,
		snapshotInTransaction: () => ({}),
		invokeInTransaction(db, request) {
			pending.delete(request.requestId);
			if (request.operationName === "chess.open") return launcherResult(false);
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
				request.operationName !== "chess.retry-opponent"
			) {
				// Both inputs were validated by the write above.
				const input = request.input as {
					move?: string;
					userColor?: "white" | "black";
				};
				const requestId = `chess-screen:${request.requestId}`;
				const supersedes = lastNotice.get(origin.conversationId);
				notice = {
					requestId,
					conversationId: origin.conversationId,
					screen,
					text: chess.screenNoticeInTransaction(
						db,
						input.move
							? { kind: "moved", move: input.move }
							: { kind: "started", userColor: input.userColor ?? "white" },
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
				getLogger("chess").warn("chess.notice_failed", {
					reason: "notice_rejected",
				});
			});
		},
		readInTransaction(db, id) {
			if (id === launcherReceiptId) return launcherResult(true);
			const receipt = chess.readInTransaction(db, id);
			return receipt ? result(receipt.id, receipt, true) : null;
		},
		sourceInTransaction(db, query) {
			if (query !== "query:chess.game@1") return null;
			const data = chess.gameInTransaction(db);
			return { revision: data.revision, data };
		},
		// The conversation moves and reads the game only while the chess screen is open, and what is said meanwhile
		// stays in the conversation's history (no long-term memory of the moves).
		conversationScreen: {
			instantOperations: new Set(["chess.play", "chess.board"]),
			memory: "history_only",
		},
		screenFactsInTransaction: (db, screen) =>
			chess.conversationFactsInTransaction(db, screen),
		targetInput: () => ({}),
		instant: {
			async run(operationName, input, signal, context) {
				const { store } = ports;
				if (!store) return { ok: false, code: "chess_unavailable" };
				signal.throwIfAborted();
				const assertCurrent = context?.assertCurrent;
				if (!assertCurrent) return { ok: false, code: "screen_closed" };
				try {
					if (operationName === "chess.board") {
						const answer = store.read((db) => {
							assertCurrent(db);
							return chess.boardAnswerInTransaction(db);
						});
						return { ok: true, answer };
					}
					if (operationName !== "chess.play")
						return { ok: false, code: "chess_unavailable" };
					const parsed = chessPlay.safeParse(input);
					if (!parsed.success)
						return { ok: false, code: "invalid_chess_input" };
					const answer = await store.write((db) => {
						assertCurrent(db);
						return withOutcomeConversation(context?.conversationId, () =>
							chess.playInTransaction(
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
					getLogger("chess").warn("chess.play_failed", {
						reason: toErrorCode(error, "chess_unavailable"),
					});
					return { ok: false, code: "chess_unavailable" };
				}
			},
		},
	};
}
