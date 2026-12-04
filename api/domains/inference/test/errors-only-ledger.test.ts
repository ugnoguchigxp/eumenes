import { afterEach, expect, test } from "bun:test";
import {
	hasPrunableInferenceErrors,
	insertInferenceError,
	pruneInferenceErrors,
} from "../repository";
import { cleanup, messages, setup } from "./inference.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

async function writerChanges(
	store: Awaited<ReturnType<typeof setup>>["store"],
): Promise<number> {
	return store.write(
		(db) => (db.query("SELECT total_changes() AS n").get() as { n: number }).n,
	);
}

test("normal inference and prewarm perform zero SQLite writes and update lastAccepted in memory", async () => {
	const h = await setup({ local: async () => "ok" });
	const before = await writerChanges(h.store);

	// 1. Captured answer -> execute -> accept
	const id = await h.store.write((db) =>
		h.inference.captureInTransaction(
			db,
			"normal-turn",
			"llm",
			Date.now() + 30_000,
		),
	);
	const receipt = await h.inference.executeRequest(
		id,
		messages,
		new AbortController().signal,
	);
	expect(
		await h.store.write((db) => h.inference.acceptInTransaction(db, receipt)),
	).toBe(true);

	// 2. Standalone answer
	expect(await h.inference.answer(messages, new AbortController().signal)).toBe(
		"ok",
	);

	// 3. Prewarm control cycle (rejectControlInTransaction with code="prewarm")
	const prewarmId = await h.store.write((db) =>
		h.inference.captureMaintenanceControlInTransaction(db, {
			subject: "prewarm:main:1",
			deadline: Date.now() + 10_000,
			maxOutputTokens: 1,
		}),
	);
	const prewarmReceipt = await h.inference.executeControl(
		prewarmId,
		messages,
		new AbortController().signal,
	);
	await h.store.write((db) =>
		h.inference.rejectControlInTransaction(db, prewarmReceipt, "prewarm"),
	);

	expect(await writerChanges(h.store)).toBe(before);
	expect(h.inference.errors()).toEqual([]);
	expect(h.inference.lastAccepted().llm).toEqual({
		source: "larm",
		model: h.settings.get().larm.profile ?? null,
		billingPath: "larm",
	});
});

test("attempt eviction keeps successful receipts until adoption", async () => {
	const { store, inference } = await setup({ local: async () => "ok" });
	const deadline = Date.now() + 60_000;
	const signal = new AbortController().signal;
	const capture = (subject: string) =>
		store.write((db) =>
			inference.captureInTransaction(db, subject, "llm", deadline),
		);
	const execute = (id: string) =>
		inference.executeRequest(id, messages, signal);

	const receipt = await execute(await capture("awaiting-adoption"));
	const other = await capture("other-request");
	for (let count = 0; count < 1_024; count++) await execute(other);

	// A new request triggers eviction while both older requests await adoption.
	await capture("new-request");
	expect(inference.inspectAttempts()).toHaveLength(1_025);
	await inference.cancelSubject("other-request");
	expect(inference.inspectAttempts(other)).toHaveLength(1_023);

	expect(
		await store.write((db) => inference.acceptInTransaction(db, receipt)),
	).toBe(true);
});

test("failures and non-prewarm control rejections persist to inference_errors without snapshot; cancellations do not", async () => {
	const h = await setup({
		local: async () => {
			throw new Error("larm_inference_500");
		},
	});
	const s = h.settings.get();
	s.routes.llm.mode = "larm-only";
	s.routes.llm.cloudAllowed = false;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: s.revision,
		settings: s,
		keys: [],
	});

	const failId = await h.store.write((db) =>
		h.inference.captureInTransaction(
			db,
			"failing-turn",
			"llm",
			Date.now() + 30_000,
		),
	);
	await expect(
		h.inference.executeRequest(failId, messages, new AbortController().signal),
	).rejects.toThrow("larm_inference_500");

	const errors = h.inference.errors();
	expect(errors).toHaveLength(1);
	expect(errors[0]).toMatchObject({
		requestId: failId,
		subject: "failing-turn",
		purpose: "llm",
		mode: "answer",
		source: "larm",
		status: "failed",
		reason: "larm_inference_500",
	});
	expect("snapshot" in (errors[0] as unknown as Record<string, unknown>)).toBe(
		false,
	);

	// Cancelled attempt does not write to inference_errors.
	const cancelController = new AbortController();
	const cancelH = await setup({
		local: async (_m, signal) =>
			new Promise<string>((_res, rej) => {
				cancelController.abort();
				signal.addEventListener("abort", () => rej(new Error("aborted")), {
					once: true,
				});
			}),
	});
	const beforeCancel = await writerChanges(cancelH.store);
	const cancelId = await cancelH.store.write((db) =>
		cancelH.inference.captureInTransaction(
			db,
			"cancelled-turn",
			"llm",
			Date.now() + 30_000,
		),
	);
	await expect(
		cancelH.inference.executeRequest(
			cancelId,
			messages,
			cancelController.signal,
		),
	).rejects.toThrow("cancelled");
	expect(cancelH.inference.errors()).toEqual([]);
	expect(await writerChanges(cancelH.store)).toBe(beforeCancel);
});

test("transaction rollback and SAVEPOINT rollback revert in-memory ledger mutations and inference_errors atomically", async () => {
	const h = await setup({ local: async () => '{"bad":true}' });
	let rolledBackId = "";
	await expect(
		h.store.write((db) => {
			rolledBackId = h.inference.captureInTransaction(
				db,
				"tx-rollback",
				"llm",
				Date.now() + 30_000,
			);
			// Reader never sees uncommitted staged request.
			expect(
				h.store.read((r) => h.inference.requestFor(r, "tx-rollback", "llm")),
			).toBeNull();
			// Writer sees staged request inside the same transaction.
			expect(h.inference.requestFor(db, "tx-rollback", "llm")).toBe(
				rolledBackId,
			);
			throw new Error("force_tx_rollback");
		}),
	).rejects.toThrow("force_tx_rollback");
	expect(
		h.store.read((r) => h.inference.requestFor(r, "tx-rollback", "llm")),
	).toBeNull();
	expect(h.inference.inspectRequest(rolledBackId)).toBeNull();

	// SAVEPOINT rollback reverts staged capture and rejected control error while preserving outer transaction work.
	const controlId = await h.store.write((db) =>
		h.inference.captureMaintenanceControlInTransaction(db, {
			subject: "sp-control",
			deadline: Date.now() + 30_000,
			maxOutputTokens: 256,
		}),
	);
	const receipt = await h.inference.executeControl(
		controlId,
		messages,
		new AbortController().signal,
	);
	let keptId = "";
	await h.store.write((db) => {
		keptId = h.inference.captureInTransaction(
			db,
			"sp-outer",
			"llm",
			Date.now() + 30_000,
		);
		db.exec("SAVEPOINT sp_reject");
		h.inference.rejectControlInTransaction(db, receipt, "invalid_json");
		expect(h.inference.validateReceiptInTransaction(db, receipt)).toBe(false);
		db.exec("ROLLBACK TO sp_reject");
		db.exec("RELEASE sp_reject");
		// After SAVEPOINT rollback, the control request is pending again and receipt is still valid!
		expect(h.inference.validateReceiptInTransaction(db, receipt)).toBe(true);
	});
	expect(h.inference.inspectRequest(keptId)?.status).toBe("pending");
	expect(h.inference.inspectRequest(controlId)?.status).toBe("pending");
	expect(h.inference.errors()).toEqual([]);
	// Accepting after savepoint rollback succeeds cleanly.
	expect(
		await h.store.write((db) => h.inference.acceptInTransaction(db, receipt)),
	).toBe(true);
});

test("inference_errors retention purge removes expired and excess rows, and recover() skips writes when idle", async () => {
	const h = await setup();
	const beforeRecover = await writerChanges(h.store);
	await h.inference.recover();
	expect(await writerChanges(h.store)).toBe(beforeRecover);

	const now = Date.now();
	expect(
		h.store.read((db) =>
			hasPrunableInferenceErrors(db, now, 30 * 86_400_000, 3),
		),
	).toBe(false);

	await h.store.write((db) => {
		const row = (id: string, started: number) => ({
			id,
			requestId: `req-${id}`,
			subject: `sub-${id}`,
			purpose: "llm" as const,
			mode: "answer" as const,
			source: "larm",
			connectionId: null,
			connectionName: null,
			connectionKind: null,
			resourceId: null,
			model: null,
			status: "failed" as const,
			reason: "err",
			started,
			ended: started + 1,
			inputTokens: null,
			outputTokens: null,
			billingPath: "larm",
			sessionRole: null,
			providerDetails: "[]",
		});
		insertInferenceError(db, row("expired", now - 31 * 86_400_000));
		for (let i = 1; i <= 5; i++)
			insertInferenceError(db, row(`recent-${i}`, now - (6 - i) * 1000));
	});

	expect(
		h.store.read((db) =>
			hasPrunableInferenceErrors(db, now, 30 * 86_400_000, 3),
		),
	).toBe(true);
	const removed = await h.store.write((db) =>
		pruneInferenceErrors(db, now, 30 * 86_400_000, 3),
	);
	expect(removed).toBe(3); // 1 expired + 2 oldest excess
	expect(h.inference.errors().map((e) => e.id)).toEqual([
		"recent-5",
		"recent-4",
		"recent-3",
	]);
	expect(
		h.store.read((db) =>
			hasPrunableInferenceErrors(db, now, 30 * 86_400_000, 3),
		),
	).toBe(false);
});
