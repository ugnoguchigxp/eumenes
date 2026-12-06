import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { othelloPlay } from "../../domains/capabilities";
import type { Notice } from "../../domains/dialogue/contracts";
import type { InferencePort } from "../../domains/inference";
import type { AdapterResult, DomainAdapter } from "../../domains/tool-runtime";
import { createOthello } from "../../domains/othello";
import type { QueueService } from "../../domains/queue";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { getLogger } from "../../infrastructure/logger";
import { toErrorCode } from "../../infrastructure/error-code";
import { registerOthelloOpponent } from "./othello-opponent";

export const OTHELLO_ADAPTER_REF = "adapter:othello@1";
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

/** The dialogue's notice input, once it exists. */
export type OthelloDialogue = {
	notify(notice: Notice): Promise<unknown>;
	notifyInTransaction(db: Database, notice: Notice): unknown;
};

export type OthelloPorts = {
	othello?: ReturnType<typeof createOthello>;
	/** The writer the conversation's moves are saved with (absent: the conversation cannot move). */
	store?: SqliteStore;
	/** With `inference`: the conversation can play the other side (absent: only the search AI). */
	queue?: QueueService;
	inference?: InferencePort;
	/** The conversation's notice input, once the dialogue exists (absent: nothing is told). */
	dialogue?: () => OthelloDialogue | undefined;
};

/**
 * The Othello screen and the conversation that plays along or against the user. The user's moves and new games come
 * from the screen, and each one is told to the conversation the screen is open in. The conversation places the
 * user's disc only through `othello.play`, on the board revision it saw; in a game it plays against the user, its own
 * moves are chosen by a job (`othello-opponent.ts`) and told when placed.
 */
export function createOthelloAdapter(ports: OthelloPorts = {}): DomainAdapter {
	const othello = ports.othello ?? createOthello();
	// The newest othello notice of each conversation: a newer one withdraws it while it has not started.
	const lastNotice = new Map<string, string>();
	const opponent =
		ports.store && ports.queue && ports.inference
			? registerOthelloOpponent({
					othello,
					store: ports.store,
					queue: ports.queue,
					inference: ports.inference,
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
				return othello.moveInTransaction(db, requestId, input);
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
			let notice: Notice | null = null;
			if (
				!scheduled &&
				origin.conversationId &&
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
				if (operationName === "othello.board") {
					signal.throwIfAborted();
					const answer = store.read((db) =>
						othello.boardAnswerInTransaction(db),
					);
					return { ok: true, answer };
				}
				if (operationName !== "othello.play")
					return { ok: false, code: "othello_unavailable" };
				const parsed = othelloPlay.safeParse(input);
				if (!parsed.success)
					return { ok: false, code: "invalid_othello_input" };
				signal.throwIfAborted();
				context?.assertCurrent?.();
				try {
					const answer = await store.write((db) =>
						othello.playInTransaction(
							db,
							`conversation:${crypto.randomUUID()}`,
							parsed.data,
						),
					);
					return { ok: true, answer };
				} catch (error) {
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
