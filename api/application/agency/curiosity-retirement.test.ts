import { expect, test } from "bun:test";
import {
	discoveryReceipts,
	saveDiscoveryReceipt,
	type DiscoveryReceipt,
} from "../../domains/dialogue";
import {
	reserveActionInTransaction,
	advanceActionInTransaction,
	actionBasis,
	pendingActions,
} from "../../domains/goals";
import { PRINCIPAL } from "../../domains/memory/contracts";
import { agendaFixture } from "./always-on.fixture";

test("restarting without a discovery engine frees a local or unsent check, never a public acceptance of unknown outcome", async () => {
	for (const kind of ["reserved", "local", "public"] as const) {
		const f = await agendaFixture();
		try {
			await f.start();
			const settings = f.h.settings.get();
			settings.agency.initiative = {
				memoryChanges: false,
				goalInitiative: false,
				curiosity: "off",
				experience: false,
				automaticReports: false,
				dailyCostLimit: 0,
				runCostLimit: 0,
			};
			await f.h.settings.apply({
				requestId: crypto.randomUUID(),
				expectedRevision: settings.revision,
				settings,
				keys: [],
			});
			const request = {
				principal: PRINCIPAL,
				runKey: "run",
				operationId: "id",
				authority: "basis",
				target: "observation",
				method: "read",
				evidence: "v1",
				cost: 0,
				durationMs: 5000,
			};
			const row: DiscoveryReceipt = {
				operation: request.operationId,
				phase: "reserved",
				source: "source",
				result: null,
				receipt: null,
				lineage: {
					roots: ["origin"],
					sources: ["source"],
					kind: kind === "local" ? "local" : "public",
				},
			};
			await f.h.store.write((db) => {
				const reserved = reserveActionInTransaction(
					db,
					request,
					{
						timeZone: "Asia/Tokyo",
						dailyLimit: 5,
						maxConcurrent: 1,
						durationMs: 90000,
						runCostLimit: 0,
						dailyCostLimit: 0,
					},
					10,
				);
				expect(reserved.status).toBe("reserved");
				saveDiscoveryReceipt(db, row);
				if (kind === "reserved") return;
				expect(
					advanceActionInTransaction(db, request, {
						state: "sent",
						basis: actionBasis(request),
						now: 11,
					}),
				).toBe(true);
				saveDiscoveryReceipt(db, { ...row, phase: "sent" });
				expect(
					advanceActionInTransaction(db, request, {
						state: "accepted",
						receipt: row.operation,
					}),
				).toBe(true);
				// A forgotten payload is already erased. The same ID can be a remote receipt.
				saveDiscoveryReceipt(db, {
					...row,
					phase: "accepted",
					receipt: row.operation,
				});
			});
			expect(f.h.store.read((db) => pendingActions(db, PRINCIPAL))).toBe(1);
			await f.restart();
			await f.restart();
			expect(f.h.store.read(discoveryReceipts).map((r) => r.phase)).toEqual([
				kind === "reserved"
					? "released"
					: kind === "local"
						? "cancelled"
						: "accepted",
			]);
			expect(f.h.store.read((db) => pendingActions(db, PRINCIPAL))).toBe(
				kind === "public" ? 1 : 0,
			);
			expect(f.requests).toHaveLength(0);
		} finally {
			await f.close();
		}
	}
});
