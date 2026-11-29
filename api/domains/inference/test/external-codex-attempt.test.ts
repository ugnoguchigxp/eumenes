import { afterEach, expect, test } from "bun:test";
import { cleanup, setup } from "./inference.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test("external Codex SDK attempt keeps success in memory (0 SQLite writes) and persists failures to inference_errors", async () => {
	const h = await setup();
	const changesBefore = h.store.read(
		(db) => (db.query("SELECT total_changes() AS n").get() as { n: number }).n,
	);
	await h.inference.recordExternalCodexAttempt!({
		subject: "web-note:one",
		model: "fixture-codex-model",
		started: 1_000,
		ended: 31_000,
		status: "succeeded",
		reason: null,
		usage: { input: 25_000, cachedInput: 20_000, output: 900, reasoning: 300 },
	});
	// Normal succeeded external attempt performs 0 SQLite writes.
	expect(h.inference.errors()).toEqual([]);
	expect(
		h.store.read(
			(db) =>
				(db.query("SELECT total_changes() AS n").get() as { n: number }).n,
		),
	).toBe(changesBefore);

	await h.inference.recordExternalCodexAttempt!({
		subject: "web-note:two",
		model: "fixture-codex-model",
		started: 2_000,
		ended: 3_000,
		status: "failed",
		reason: "web_note_codex_exit",
		usage: null,
	});
	// Failed external attempt is persisted to inference_errors without Settings snapshot.
	expect(h.inference.errors()).toMatchObject([
		{
			subject: "web-note:two",
			purpose: "llm",
			source: "cloud",
			model: "fixture-codex-model",
			status: "failed",
			reason: "web_note_codex_exit",
			billingPath: "codex",
			connectionKind: "codex-sdk",
			connectionName: "Codex SDK",
			sessionRole: "auxiliary",
		},
	]);
	// In-memory usage listing reflects both attempts.
	expect(
		h.inference
			.usage()
			.map((u) => [u.subject, u.status, u.billingPath])
			.sort(),
	).toEqual([
		["web-note:one", "succeeded", "codex"],
		["web-note:two", "failed", "codex"],
	]);
});
