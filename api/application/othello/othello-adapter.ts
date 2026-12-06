import { createHash } from "node:crypto";
import type { AdapterResult, DomainAdapter } from "../../domains/tool-runtime";
import { createOthello } from "../../domains/othello";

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
			{ inputSchemaRef: "schema:othello-start@1", effect: "write" },
		],
	] as const),
	queries: new Set(["query:othello.game@1"]),
	inputAdapters: new Map(),
	projections: new Set(["projection:othello.open@1"]),
	availability: "availability:othello@1",
});

/** The Othello screen: the user's moves and new games come only from the screen. */
export function createOthelloAdapter(othello = createOthello()): DomainAdapter {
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
	return {
		ref: OTHELLO_ADAPTER_REF,
		describe: describeOthelloAdapter,
		availableInTransaction: () => true,
		snapshotInTransaction: () => ({}),
		invokeInTransaction(db, request) {
			if (request.operationName === "othello.open")
				return launcherResult(false);
			if (request.origin.kind !== "ui")
				throw new Error("capability_unavailable");
			const saved =
				request.operationName === "othello.move"
					? othello.moveInTransaction(db, request.requestId, request.input)
					: request.operationName === "othello.start"
						? othello.startInTransaction(db, request.requestId, request.input)
						: null;
			if (!saved) throw new Error("capability_unavailable");
			return result(saved.receipt.id, saved.receipt, saved.replay);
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
	};
}
