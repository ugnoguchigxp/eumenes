import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { migrations } from "../repository";
import { migrations as settingsMigrations } from "../../settings";

test("deployed session migration stays immutable; references upgrade and 0015 migrates recent errors into inference_errors", async () => {
	const session = migrations.find(
		(m) => m.id === "inference/0009-agent-sessions",
	)!;
	expect(createHash("sha256").update(session.sql).digest("hex")).toBe(
		"10de4df6b2de8cda77efb16297b3b6b915c2a372ea975abcd99f8a4c1539e20b",
	);
	const dir = mkdtempSync(join(tmpdir(), "eumenes-session-upgrade-"));
	const path = join(dir, "test.db");
	const now = Date.now();
	const old = now - 35 * 86_400_000;
	let store = openStore(path, [
		...settingsMigrations,
		...migrations.slice(
			0,
			migrations.findIndex((m) => m.id === "inference/0010-attempt-refs"),
		),
	]);
	try {
		await store.write((db) => {
			db.query(
				"INSERT INTO inference_requests(id,subject,purpose,snapshot,deadline) VALUES('r','prior','llm','{\"secret\":true}',123)",
			).run();
			db.query(
				"INSERT INTO inference_attempts(id,request_id,source,status,started,accepted) VALUES('a-ok','r','larm','succeeded',?,1)",
			).run(now);
			db.query(
				"INSERT INTO inference_attempts(id,request_id,source,status,reason,started,ended,accepted) VALUES('a-err','r','larm','failed','larm_http_500',?,?,0)",
			).run(now, now + 50);
			db.query(
				"INSERT INTO inference_attempts(id,request_id,source,status,reason,started,ended,accepted) VALUES('a-cancel','r','larm','failed','cancelled',?,?,0)",
			).run(now, now + 10);
			db.query(
				"INSERT INTO inference_attempts(id,request_id,source,status,reason,started,ended,accepted) VALUES('a-old','r','larm','failed','stale_error',?,?,0)",
			).run(old, old + 10);
		});
		await store.close();
		// First check up through 0014 (legacy tables and revocable index intact).
		const throughLegacy = [
			...settingsMigrations,
			...migrations.slice(
				0,
				migrations.findIndex((m) => m.id === "inference/0015-errors-only"),
			),
		];
		store = openStore(path, throughLegacy);
		expect(
			store.read((db) =>
				db
					.query(
						"SELECT name FROM sqlite_master WHERE name='inference_attempts_revocable'",
					)
					.all(),
			),
		).toHaveLength(1);
		await store.close();
		// Upgrade through 0015-errors-only: recent non-cancelled errors migrate, legacy tables drop.
		store = openStore(path, [...settingsMigrations, ...migrations]);
		expect(
			store.read((db) =>
				db
					.query(
						"SELECT id,request_id,subject,status,reason FROM inference_errors",
					)
					.all(),
			),
		).toEqual([
			{
				id: "a-err",
				request_id: "r",
				subject: "prior",
				status: "failed",
				reason: "larm_http_500",
			},
		]);
		expect(
			store.read((db) =>
				db
					.query(
						"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('inference_requests','inference_attempts','inference_background_controls')",
					)
					.all(),
			),
		).toEqual([]);
		// Reopening is idempotent and preserves migrated errors.
		await store.close();
		store = openStore(path, [...settingsMigrations, ...migrations]);
		expect(
			store.read((db) =>
				db.query("SELECT count(*) n FROM inference_errors").get(),
			),
		).toEqual({ n: 1 });
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
