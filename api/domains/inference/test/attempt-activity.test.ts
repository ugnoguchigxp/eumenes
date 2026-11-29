import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type SqliteStore } from "../../../infrastructure/sqlite";
import type { Purpose, Settings } from "../../settings/contracts";
import { migrations } from "../repository";
import { migrations as settingsMigrations } from "../../settings";
import { createActivityReader } from "../service/activity";
import { createInferenceMemoryLedger } from "../service/memory-ledger";

let store: SqliteStore, dir: string;
afterEach(async () => {
	if (store) await store.close();
	if (dir) rmSync(dir, { recursive: true, force: true });
});

function seed(
	rows: [
		subject: string,
		purpose: Purpose,
		status: "running" | "succeeded" | "failed",
		ended: number | null,
		reason?: string,
	][],
) {
	dir = mkdtempSync(join(tmpdir(), "attempt-activity-"));
	store = openStore(join(dir, "db"), [...settingsMigrations, ...migrations]);
	const ledger = createInferenceMemoryLedger(store, {
		activeIds: () => new Set(),
		onCommitted: () => {},
	});
	rows.forEach(([subject, purpose, status, ended, reason], i) => {
		const requestId = ledger.captureRequest(null, {
			subject,
			purpose,
			deadline: Date.now() + 60_000,
			snapshot: {} as Settings,
		});
		const attemptId = `a${i}`;
		ledger.startAttempt({
			id: attemptId,
			requestId,
			source: "larm",
			connectionId: null,
			connectionName: null,
			connectionKind: null,
			resourceId: null,
			model: null,
			reason: null,
			started: 1,
			sessionRole: null,
			taskId: null,
			billingPath: "larm",
			refs: null,
		});
		if (status === "succeeded")
			ledger.finishAttemptSucceeded(attemptId, ended ?? 1, null);
		else if (status === "failed")
			ledger.finishAttemptFailed(attemptId, reason ?? "failed", ended ?? 1);
	});
	return createActivityReader(ledger);
}

test("groups attempts by purpose and ignores probes and cancellations", () => {
	const reader = seed([
		["conversation:1", "llm", "running", null],
		["conversation:2", "llm", "succeeded", 500],
		["conversation:3", "llm", "failed", 600, "inference_failed"],
		["conversation:4", "llm", "failed", 700, "cancelled"],
		["voice:3", "asr", "succeeded", 50],
		["probe:tts", "tts", "failed", 900, "larm_failed"],
	]);
	const activity = reader.attemptActivity(100);
	expect(activity.llm).toEqual({
		running: 1,
		lastSuccessAt: 500,
		lastFailure: { at: 600, reason: "inference_failed" },
	});
	// Outcomes before the window are not reported; probes are never service traffic.
	expect(activity.asr).toEqual({
		running: 0,
		lastSuccessAt: null,
		lastFailure: null,
	});
	expect(activity.tts.lastFailure).toBeNull();
});
