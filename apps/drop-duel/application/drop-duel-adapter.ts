import { createHash } from "node:crypto";
import type { Notice } from "../../../api/domains/dialogue/contracts";
import { createDropDuel, type DropDuelReceipt } from "../domain";
import type {
	AdapterResult,
	DomainAdapter,
} from "../../../api/domains/tool-runtime";
import { getLogger } from "../../../api/infrastructure/logger";
import type { AppDialogue } from "../../contracts";

export const DROP_DUEL_ADAPTER_REF = "adapter:drop-duel@1";
const artifactRevisionId = "artifact:drop-duel.screen@2";
const launcherReceiptId = "launcher";

export const describeDropDuelAdapter = () => ({
	owner: "drop-duel",
	operations: new Map([
		[
			"drop-duel.open",
			{ inputSchemaRef: "builtin:emptyInput", effect: "read" },
		],
		[
			"drop-duel.phase",
			{ inputSchemaRef: "schema:drop-duel-phase@1", effect: "write" },
		],
	] as const),
	queries: new Set(["query:drop-duel.screen@1"]),
	inputAdapters: new Map(),
	projections: new Set(["projection:drop-duel.open@1"]),
	availability: "availability:drop-duel@1",
});

export type DropDuelPorts = {
	dropDuel?: ReturnType<typeof createDropDuel>;
	/** The conversation's notice input, once the dialogue exists (absent: nothing is told). */
	dialogue?: () => AppDialogue | undefined;
};

/**
 * The real-time duel screen and the conversation that is the user's opponent in it. The decision model on the
 * screen plays the conversation's side; the screen reports each notable phase, and the conversation the screen is
 * open in is told it and says one short thing. A newer phase withdraws an older notice the conversation has not
 * started answering, except that a game's end is never withdrawn by the next game's start.
 */
export function createDropDuelAdapter(
	ports: DropDuelPorts = {},
): DomainAdapter {
	const dropDuel = ports.dropDuel ?? createDropDuel();
	function screenOf(conversationId: string) {
		const screen = ports.dialogue?.()?.screenOf(conversationId);
		return screen?.artifactRevisionId === artifactRevisionId &&
			screen.phase === "ready"
			? screen
			: undefined;
	}
	const lastNotice = new Map<string, { requestId: string; end: boolean }>();
	const pending = new Map<string, Notice & { end: boolean }>();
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
				owner: "drop-duel",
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
				kind: "drop-duel",
				result: JSON.stringify(receipt),
				truncated: false,
			},
		};
	}
	function noticeFor(
		receipt: DropDuelReceipt,
		conversationId: string | undefined,
	) {
		const screen = conversationId ? screenOf(conversationId) : undefined;
		if (!conversationId || !screen) return null;
		const end = receipt.phase.kind === "end";
		const last = lastNotice.get(conversationId);
		const supersedes = last && (end || !last.end) ? last.requestId : undefined;
		return {
			requestId: `drop-duel-phase:${receipt.id}`,
			conversationId,
			screen,
			text: dropDuel.noticeOf(receipt),
			...(supersedes ? { supersedes } : {}),
			end,
		};
	}
	return {
		ref: DROP_DUEL_ADAPTER_REF,
		describe: describeDropDuelAdapter,
		availableInTransaction: () => true,
		conversationScreen: {
			instantOperations: new Set(),
			memory: "history_only",
			latestResultInTransaction: dropDuel.latestResultInTransaction,
		},
		snapshotInTransaction: () => ({}),
		invokeInTransaction(db, request) {
			pending.delete(request.requestId);
			if (request.operationName === "drop-duel.open")
				return launcherResult(false);
			const { origin } = request;
			if (origin.kind !== "ui" || request.operationName !== "drop-duel.phase")
				throw new Error("capability_unavailable");
			const saved = dropDuel.recordPhaseInTransaction(
				db,
				request.requestId,
				request.input,
			);
			if (!saved.replay) {
				const notice = noticeFor(saved.receipt, origin.conversationId);
				if (notice) pending.set(request.requestId, notice);
			}
			return result(saved.receipt.id, saved.receipt, saved.replay);
		},
		afterCommit(requestId) {
			if (!requestId) return;
			const done = pending.get(requestId);
			pending.delete(requestId);
			const dialogue = done && ports.dialogue?.();
			if (!done || !dialogue) return;
			if (screenOf(done.conversationId)?.sessionId !== done.screen?.sessionId)
				return;
			const { end, ...notice } = done;
			lastNotice.set(notice.conversationId, {
				requestId: notice.requestId,
				end,
			});
			void dialogue.notify(notice).catch(() => {
				getLogger("drop-duel").warn("drop_duel.notice_failed", {
					reason: "notice_rejected",
				});
			});
		},
		readInTransaction(db, id) {
			if (id === launcherReceiptId) return launcherResult(true);
			const receipt = dropDuel.readInTransaction(db, id);
			return receipt ? result(receipt.id, receipt, true) : null;
		},
		sourceInTransaction(_db, query) {
			if (query !== "query:drop-duel.screen@1") return null;
			const data = dropDuel.screenInTransaction();
			return { revision: data.revision, data };
		},
		screenFactsInTransaction: (db, screen) =>
			dropDuel.screenFactsInTransaction(db, screen.phase === "ready"),
		targetInput: () => ({}),
	};
}
