import { expect, test } from "bun:test";
import {
	boot,
	QUESTION,
	invoke,
	SCOPE,
	workerError,
} from "./world-research.fixture";

const reads = [
	["world.find", { names: ["音声サービス"] }],
	["world.query", { mode: "snapshot", entityIds: ["svc-1"] }],
	["world.documents", { query: "資料" }],
] as const;
for (const [tool, args] of reads)
	test.each(["not_found", "failed"] as const)(
		tool + " after an unavailable read: report %s",
		async (outcome) => {
			const summary =
				outcome === "not_found"
					? "対象の記録はありません。"
					: "照会に失敗しました。";
			const h = await boot(
				[
					() => invoke(tool, args),
					() => ({
						action: "finish",
						report: {
							outcome,
							summary,
							claims: [],
							limitations: [],
						},
					}),
				],
				{ feed: false },
			);
			const accepted = await h.store.write((db) =>
				h.world.curation.forgetEntitiesInTransaction(db, {
					scope: SCOPE,
					entityIds: ["svc-1"],
				}),
			);
			if (accepted.status !== "accepted") throw new Error(accepted.status);
			const { execution } = await h.ask(QUESTION);
			expect(h.world.lifecycle.forgetStatus(accepted.forgetId)?.state).toBe(
				"pending",
			);
			const packet = h.packets[1]!;
			const operation = packet.operations[0]!;
			expect(operation).toMatchObject(
				tool === "world.query"
					? {
							tool,
							state: "succeeded",
							failures: [{ url: "world", code: "world_unavailable" }],
						}
					: { tool, state: "failed", errorCode: "world_unavailable" },
			);
			expect(operation.notes?.entities).toBeUndefined();
			expect(packet.observations).toEqual([]);
			if (outcome === "not_found") {
				expect(h.reported()).not.toContain(summary);
				expect(execution.status).toBe("failed");
				expect(workerError(h)).toEqual({ error_code: "evidence_invalidated" });
			} else {
				expect(execution.status).toBe("partial");
				expect(h.reported()).toContain(summary);
			}
		},
	);
