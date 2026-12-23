import { expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { loadConfig } from "../../infrastructure/config";
import { waitFor } from "../../infrastructure/wait-for";
import { createLifecycleRunner } from "../lifecycle";
import { createLifecycles } from "../server-lifecycles";
import { buildServices } from "../server-services";
import * as agency from "./always-on-host";
import { agendaFixture } from "./always-on.fixture";

test("the server leaves curiosity disconnected across a settings change and a restart with an enabled stage", async () => {
	const dir = mkdtempSync(join(tmpdir(), "curiosity-disconnected-"));
	const config = loadConfig({
		EUMENES_DB: join(dir, "db.sqlite3"),
		EUMENES_TOOLCHAIN_ENABLED: "0",
		EUMENES_CLAUDE_WORK_RUNNER_AUTOSTART: "0",
		EUMENES_WORLD: "protect",
	});
	const hosts = spyOn(agency, "createAlwaysOnHost");
	try {
		for (const restart of [false, true]) {
			const services = await buildServices(config);
			try {
				await services.memory.recover();
				await services.agency.recover();
				services.agency.start();
				if (!restart) {
					const settings = services.settings.get();
					settings.agency.initiative = {
						memoryChanges: true,
						goalInitiative: true,
						curiosity: "share",
						experience: true,
						automaticReports: true,
						timeZone: "Asia/Tokyo",
						dailyCostLimit: 0,
						runCostLimit: 0,
					};
					await services.settings.apply({
						settings,
						requestId: crypto.randomUUID(),
						expectedRevision: settings.revision,
						keys: [],
					});
					await waitFor(() => hosts.mock.calls.length === 2);
				}
				expect(services.settings.get().agency.initiative?.curiosity).toBe(
					"share",
				);
				expect(hosts.mock.calls.length).toBe(restart ? 3 : 2);
				for (const [deps] of hosts.mock.calls) {
					expect(deps.curiosity).toBeUndefined();
					expect(deps.cancelDiscoveryNote).toBeFunction();
					expect(deps.agendaGoals).toBeDefined();
				}
			} finally {
				const items = createLifecycles(services, { name: "http", close() {} });
				expect(await createLifecycleRunner(items).closeAll(15_000)).toBe(true);
			}
		}
	} finally {
		hosts.mockRestore();
		rmSync(dir, { recursive: true, force: true });
	}
}, 30_000);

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
