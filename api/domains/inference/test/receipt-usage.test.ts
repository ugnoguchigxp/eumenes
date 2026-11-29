import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { migrations } from "../repository";
import { migrations as settingsMigrations } from "../../settings";
import { createInferenceMemoryLedger } from "../service/memory-ledger";
import { createUsageReader } from "../service/usage";
import { seedUsageFixture } from "./usage.fixture";

test("receipt usage matches both identities outside latest-N and preserves missing usage", async () => {
	const dir = mkdtempSync(join(tmpdir(), "receipt-usage-")),
		store = openStore(join(dir, "db"), [...settingsMigrations, ...migrations]);
	try {
		const ledger = createInferenceMemoryLedger(store, {
			activeIds: () => new Set(),
			onCommitted: () => {},
		});
		const seeded = seedUsageFixture(ledger);
		const reader = createUsageReader(store, ledger);
		const receipt = { ...seeded[0]!, value: "" };
		expect(reader.usage().some((u) => u.id === receipt.attemptId)).toBe(false);
		expect(
			store.read((db) => reader.usageOfInTransaction(db, receipt)),
		).toMatchObject({
			model: "fixture-model-000",
			inputTokens: 120,
			outputTokens: 48,
		});
		expect(reader.attemptUsage(receipt.attemptId)).toMatchObject({
			model: "fixture-model-000",
			inputTokens: 120,
			outputTokens: 48,
		});
		expect(
			store.read((db) =>
				reader.usageOfInTransaction(db, {
					...receipt,
					requestId: seeded[1]!.requestId,
				}),
			),
		).toBeNull();
		ledger.updateAttemptUsage(receipt.attemptId, {
			inputTokens: null,
			outputTokens: null,
			cacheReadTokens: null,
			cacheCreationTokens: null,
			reasoningTokens: null,
			costUsd: null,
			billingPath: "larm",
		});
		expect(
			store.read((db) => reader.usageOfInTransaction(db, receipt)),
		).toMatchObject({
			inputTokens: null,
			outputTokens: null,
		});
		ledger.close();
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
