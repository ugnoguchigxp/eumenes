import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LlmPort } from "eumenes-agency";
import { openStore, type SqliteStore } from "../../infrastructure/sqlite";
import {
	acceptBackgroundAdoptions,
	createBackgroundAdoption,
	type BackgroundAdoptionInference,
} from "./background-adoption";
import { createAgencyLlmPort } from "./llm-port";
import type {
	BackgroundControlInference,
	Receipt,
} from "../../domains/inference";
import { z } from "zod";

const dirs: string[] = [];
const stores: SqliteStore[] = [];
afterEach(async () => {
	for (const store of stores.splice(0)) await store.close();
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function createHarness() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-bg-adoption-"));
	dirs.push(dir);
	const store = openStore(join(dir, "db.sqlite3"), [
		{
			id: "test/0001-init",
			sql: "CREATE TABLE items(id TEXT PRIMARY KEY, value TEXT NOT NULL);",
		},
	]);
	stores.push(store);
	let seq = 0;
	const acceptedIds: string[] = [];
	const rejectedIds: string[] = [];
	let rejectNextAccept = false;
	const inference: BackgroundControlInference & {
		acceptInTransaction(db: unknown, receipt: Receipt): boolean;
		rejectControlInTransaction(
			db: unknown,
			receipt: Receipt,
			reason: string,
		): void;
	} = {
		captureBackgroundControlInTransaction() {
			return `req-${++seq}`;
		},
		async executeControl(requestId) {
			return {
				requestId,
				attemptId: `att-${seq}`,
				value: JSON.stringify({ answer: "ok" }),
			};
		},
		acceptInTransaction(_db, receipt) {
			if (rejectNextAccept) return false;
			acceptedIds.push(receipt.requestId);
			return true;
		},
		rejectControlInTransaction(_db, receipt) {
			rejectedIds.push(receipt.requestId);
		},
	};
	return {
		store,
		inference,
		acceptedIds,
		rejectedIds,
		setRejectNextAccept(value: boolean) {
			rejectNextAccept = value;
		},
	};
}

test("receipts stay unaccepted until acceptInTransaction commits inside the owning transaction", async () => {
	const h = createHarness();
	const adoption = createBackgroundAdoption(h.inference);
	const port: LlmPort = createAgencyLlmPort({
		pending: adoption,
		store: h.store,
		inference: h.inference,
		next: () => ({ decisionId: `dec-${Date.now()}`, generation: 1 }),
	});
	const res = await port.complete(
		{
			purpose: "select",
			system: "sys",
			prompt: "prompt",
			schema: z.object({ answer: z.string() }),
			maxOutputTokens: 100,
		},
		new AbortController().signal,
	);
	expect(res.value).toEqual({ answer: "ok" });
	// Not yet accepted on return — held inside adoption.
	expect(h.acceptedIds).toEqual([]);
	expect(adoption.count()).toBe(1);

	// Commit together with business row in a single store.write transaction.
	const committed = await h.store.write((db) => {
		if (!adoption.acceptInTransaction(db)) return false;
		db.query("INSERT INTO items VALUES(?,?)").run("item-1", res.value.answer);
		return true;
	});
	expect(committed).toBe(true);
	adoption.markCommitted();
	expect(h.acceptedIds).toEqual(["req-1"]);
	expect(adoption.count()).toBe(0);
	expect(
		h.store.readSnapshot((db) => db.query("SELECT id, value FROM items").all()),
	).toEqual([{ id: "item-1", value: "ok" }]);
});

test("rejected receipt prevents business write and discardAll closes unaccepted receipts", async () => {
	const h = createHarness();
	const adoption = createBackgroundAdoption(h.inference);
	const port = createAgencyLlmPort({
		pending: adoption,
		store: h.store,
		inference: h.inference,
		next: () => ({ decisionId: "dec-reject", generation: 1 }),
	});
	await port.complete(
		{
			purpose: "select",
			system: "sys",
			prompt: "prompt",
			schema: z.object({ answer: z.string() }),
			maxOutputTokens: 100,
		},
		new AbortController().signal,
	);
	h.setRejectNextAccept(true);
	const committed = await h.store.write((db) => {
		if (!adoption.acceptInTransaction(db)) return false;
		db.query("INSERT INTO items VALUES(?,?)").run("item-stale", "bad");
		return true;
	});
	expect(committed).toBe(false);
	expect(
		h.store.readSnapshot((db) => db.query("SELECT id FROM items").all()),
	).toEqual([]);
	await adoption.discardAll(h.store);
	expect(h.rejectedIds).toEqual(["req-1"]);
	expect(adoption.count()).toBe(0);
});

test("rolled-back transaction keeps held receipt unconsumed until retry or discard", async () => {
	const h = createHarness();
	const adoption = createBackgroundAdoption(h.inference);
	const port = createAgencyLlmPort({
		pending: adoption,
		store: h.store,
		inference: h.inference,
		next: () => ({ decisionId: "dec-rollback", generation: 1 }),
	});
	await port.complete(
		{
			purpose: "select",
			system: "sys",
			prompt: "prompt",
			schema: z.object({ answer: z.string() }),
			maxOutputTokens: 100,
		},
		new AbortController().signal,
	);
	await expect(
		h.store.write((db) => {
			expect(adoption.acceptInTransaction(db)).toBe(true);
			db.query("INSERT INTO items VALUES(?,?)").run("item-rb", "tmp");
			throw new Error("simulated_rollback");
		}),
	).rejects.toThrow("simulated_rollback");
	// Because markCommitted() was never called, the receipt is still held.
	expect(adoption.count()).toBe(1);
	expect(
		h.store.readSnapshot((db) => db.query("SELECT id FROM items").all()),
	).toEqual([]);
	await adoption.discardAll(h.store);
	expect(h.rejectedIds).toEqual(["req-1"]);
	expect(adoption.count()).toBe(0);
});

test.each(["within one turn", "across checkpoint scopes"])(
	"a later refusal leaves no earlier receipt accepted %s",
	async (scope) => {
		const { store } = createHarness();
		const inference: BackgroundAdoptionInference = {
			acceptInTransaction(db, receipt) {
				if (receipt.requestId === "second") return false;
				db.query("INSERT INTO items VALUES(?,?)").run(
					receipt.requestId,
					"accepted",
				);
				return true;
			},
		};
		const first = createBackgroundAdoption(inference);
		const second =
			scope === "within one turn" ? first : createBackgroundAdoption(inference);
		await store.write((db) => {
			for (const [requestId, adoption] of [
				["first", first],
				["second", second],
			] as const) {
				expect(adoption.bind(db, requestId, requestId, [])).toBe(true);
				expect(
					adoption.receive(
						{ requestId, attemptId: requestId, value: "ok" },
						new AbortController().signal,
						{},
					),
				).toBe(true);
			}
		});
		const adoptions = first === second ? [first] : [first, second];
		expect(
			await store.write((db) => acceptBackgroundAdoptions(db, adoptions)),
		).toBe(false);
		expect(store.read((db) => db.query("SELECT * FROM items").all())).toEqual(
			[],
		);
	},
);
