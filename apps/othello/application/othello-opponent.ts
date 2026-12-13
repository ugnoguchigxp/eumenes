import type { Database } from "bun:sqlite";
import { z } from "zod";
import type {
	Notice,
	ScreenObservation,
} from "../../../api/domains/dialogue/contracts";
import type { CancellablePlanningInference } from "../../../api/domains/inference";
import type { createOthello } from "../domain";
import type { QueueService } from "../../../api/domains/queue";
import { toErrorCode } from "../../../api/infrastructure/error-code";
import { getLogger } from "../../../api/infrastructure/logger";
import type { SqliteStore } from "../../../api/infrastructure/sqlite";
import { appContext } from "../../system-context";

export const OTHELLO_OPPONENT_KIND = "othello.opponent-move";
/** One move of the conversation may take this long; past it the game waits for the screen to ask again. */
export const OPPONENT_MOVE_MS = 60_000;
const REMARK_MAX = 80;

type Payload = { revision: number; conversationId: string };
type Prepared = Payload & {
	task: string;
	cells: string[];
	screenSessionId: string;
};
type Chosen = { cell: string; remark: string };

export type OthelloOpponentPorts = {
	othello: ReturnType<typeof createOthello>;
	store: Pick<SqliteStore, "write">;
	queue: QueueService;
	inference: CancellablePlanningInference;
	screenOf(conversationId: string): ScreenObservation | undefined;
	withOutcomeConversation<T>(
		conversationId: string | undefined,
		fn: () => T,
	): T;
	/** The conversation's notice input, once the dialogue exists. */
	notifyInTransaction: () =>
		((db: Database, notice: Notice) => unknown) | undefined;
	/** The notice of the same game this one replaces when it has not started (the conversation hears the newest). */
	lastNotice: Map<string, string>;
};

/**
 * The conversation playing the other side of an Othello game: when the game waits for its move, a job asks the
 * conversation's model to choose one of the legal cells (the output schema lists only those), the domain checks it
 * on the revision it was chosen at and places it, and the conversation is told the move in the same transaction. A
 * model that chooses nothing in time leaves the game on its turn, marked stalled; the screen asks again.
 */
export function registerOthelloOpponent(ports: OthelloOpponentPorts) {
	const { othello, queue, inference } = ports;
	const log = getLogger("othello");
	/** Queues the conversation's move when the game waits for it (idempotent per revision). */
	function scheduleInTransaction(db: Database) {
		const waiting = othello.awaitingOpponentInTransaction(db);
		if (!waiting) return false;
		queue.enqueueInTransaction(db, {
			scope: "othello",
			kind: OTHELLO_OPPONENT_KIND,
			dedupeKey: `othello-opponent:${waiting.revision}`,
			payload: waiting,
			subjectRef: waiting.conversationId,
			lane: "interactive",
			concurrencyKey: "othello-opponent",
			maxAttempts: 2,
		});
		return true;
	}
	async function choose(input: Prepared, signal: AbortSignal): Promise<Chosen> {
		const { store } = ports;
		if (
			!inference.captureUserControlInTransaction ||
			!inference.executeControl ||
			!inference.acceptInTransaction
		)
			throw new Error("othello_opponent_unavailable");
		const outputSchema = {
			type: "object",
			additionalProperties: false,
			properties: {
				cell: { type: "string", enum: input.cells },
				remark: { type: "string" },
			},
			required: ["cell", "remark"],
		};
		const instructions = appContext("othello.contexts.opponent", {});
		const messages = [
			{ role: "system" as const, content: instructions },
			{ role: "user" as const, content: input.task },
		];
		const timeout = AbortSignal.timeout(OPPONENT_MOVE_MS);
		const id = await store.write((db) =>
			inference.captureUserControlInTransaction!(db, {
				subject: `othello-opponent:${input.revision}-${crypto.randomUUID()}`,
				deadline: Date.now() + OPPONENT_MOVE_MS,
				maxOutputTokens: 1024,
				route: "subagent",
				structuredOutput: true,
			}),
		);
		try {
			if (
				ports.screenOf(input.conversationId)?.sessionId !==
				input.screenSessionId
			)
				throw new Error("screen_closed");
			const receipt = await inference.executeControl(
				id,
				messages,
				AbortSignal.any([signal, timeout]),
				undefined,
				{
					sessionRole: "auxiliary",
					outputSchema,
					cloudOutputSchema: outputSchema,
				},
			);
			const accepted = await store.write((db) => {
				if (
					ports.screenOf(input.conversationId)?.sessionId !==
					input.screenSessionId
				)
					throw new Error("screen_closed");
				return !signal.aborted && inference.acceptInTransaction!(db, receipt);
			});
			if (!accepted) throw new Error("othello_opponent_stale");
			const value =
				typeof receipt.value === "string"
					? (JSON.parse(receipt.value) as unknown)
					: receipt.value;
			const parsed = z
				.object({ cell: z.enum(input.cells), remark: z.string() })
				.safeParse(value);
			if (!parsed.success) throw new Error("othello_opponent_invalid_choice");
			return {
				cell: parsed.data.cell,
				remark: parsed.data.remark.trim().slice(0, REMARK_MAX),
			};
		} catch (error) {
			await store.write((db) =>
				inference.cancelRequestsInTransaction?.(db, [id]),
			);
			if (timeout.aborted && !signal.aborted)
				throw new Error("othello_opponent_timeout");
			throw error;
		}
	}
	function tell(
		db: Database,
		conversationId: string,
		screen: ScreenObservation,
		text: string,
		key: string,
	) {
		const notify = ports.notifyInTransaction();
		if (!notify) return;
		const requestId = `othello-opponent:${key}`;
		const supersedes = ports.lastNotice.get(conversationId);
		try {
			// A savepoint: a notice the dialogue refuses leaves nothing behind, and the move stays placed.
			db.transaction(() =>
				notify(db, {
					requestId,
					conversationId,
					text,
					screen,
					...(supersedes ? { supersedes } : {}),
				}),
			)();
			ports.lastNotice.set(conversationId, requestId);
		} catch (error) {
			log.warn("othello.notice_failed", {
				reason: toErrorCode(error, "notice_rejected"),
			});
		}
	}
	queue.registerHandler<Payload, Prepared, Chosen>({
		kind: OTHELLO_OPPONENT_KIND,
		payloadVersions: [1],
		schema: z.strictObject({
			revision: z.number().int().nonnegative(),
			conversationId: z.string().min(1).max(120),
		}),
		// Choosing again after a restart is safe: the move is placed only on the revision it was chosen at. The second
		// attempt is only for that (a failed choice is not retried: `classify`).
		recovery: "replay_safe",
		prepareInTransaction(db, claim) {
			const turn = othello.opponentTurnInTransaction(
				db,
				claim.payload.revision,
			);
			if (!turn) return { status: "stale", reason: "othello_game_moved_on" };
			const screen = ports.screenOf(claim.payload.conversationId);
			if (!screen) {
				othello.opponentStalledInTransaction(
					db,
					claim.payload.revision,
					"screen_closed",
				);
				return { status: "stale", reason: "screen_closed" };
			}
			return {
				status: "ready",
				input: { ...claim.payload, ...turn, screenSessionId: screen.sessionId },
			};
		},
		execute: (input, { signal }) => choose(input, signal),
		classify: () => "fail",
		settleInTransaction(db, claim, input, outcome) {
			const { revision, conversationId } = claim.payload;
			const screen = ports.screenOf(conversationId);
			if (!screen || (input && screen.sessionId !== input.screenSessionId)) {
				othello.opponentStalledInTransaction(db, revision, "screen_closed");
				return "applied";
			}
			if (outcome.type !== "success") {
				const code =
					outcome.type === "expired"
						? "othello_opponent_timeout"
						: "errorCode" in outcome
							? outcome.errorCode
							: "othello_opponent_failed";
				// The code only (never the board or the model's answer).
				log.warn("othello.opponent_failed", { reason: code });
				othello.opponentStalledInTransaction(db, revision, code);
				return "applied";
			}
			let notice: string | null;
			try {
				notice = ports.withOutcomeConversation(conversationId, () =>
					othello.opponentMoveInTransaction(db, {
						revision,
						...outcome.result,
					}),
				).notice;
			} catch (error) {
				// The game moved on while the conversation chose (a new game, a retry): its choice is dropped.
				const code = toErrorCode(error, "othello_opponent_failed");
				if (code === "revision_conflict") return "stale";
				log.warn("othello.opponent_failed", { reason: code });
				othello.opponentStalledInTransaction(db, revision, code);
				return "applied";
			}
			// The user had to pass: the conversation is to move again; defer notifying until the user gets a turn or the game ends.
			const continues = scheduleInTransaction(db);
			if (!continues && notice)
				tell(db, conversationId, screen, notice, String(revision));
			return "applied";
		},
		afterCommit: () => queue.wake(),
		cancelInTransaction(db, job, reason) {
			othello.opponentStalledInTransaction(db, job.payload.revision, reason);
		},
	});
	return { scheduleInTransaction };
}
