import { expect, test } from "bun:test";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { memoryTestMigrations, setupMemory } from "./memory.fixture";
import { createMemoryService } from "..";
import {
	finishRemovedResults,
	previewResultRemoval,
	removeResults,
} from "../service/retired-results";

const sources = new Map([
	["board", "Board"],
	["match", "Match"],
]);

test("pending external references keep the two shells until the consumer confirms release", async () => {
	const h = await setupMemory({ observedSources: sources });
	try {
		await h.store.write((db) => {
			for (const i of [1, 2])
				h.memory.recordObservedResultInTransaction(db, {
					source: "board",
					id: String(i),
					ordinal: i,
					text: "result " + i,
				});
		});
		const ids = h.memory.list().map((i) => i.id);
		const external = Array.from({ length: 14 }, (_, i) => ({
			providerRef: "agency",
			externalId: "checkpoint-" + i,
		}));
		await h.store.write((db) =>
			h.memory.referenceInputs.registerInTransaction(
				db,
				external.map((row) => ({
					...row,
					dependsOn: ids.map((id) => ({ type: "state_item" as const, id })),
				})),
			),
		);
		const plan = h.store.read((db) => previewResultRemoval(db, sources));
		const pending = await h.store.write((db) =>
			removeResults(db, h.memory, sources, plan),
		);
		if (typeof pending === "number") throw new Error("expected pending");
		expect(pending.itemIds.toSorted()).toEqual(ids.toSorted());
		const finish = () =>
			h.store.write((db) => finishRemovedResults(db, pending));
		await expect(finish()).rejects.toThrow("result_references_pending");
		expect((await h.memory.recover()).healthy).toBe(true);
		await h.store.write((db) => {
			h.memory.referenceInputs.unregisterInTransaction(db, external);
			h.memory.referenceInputs.confirmDeletionInTransaction(
				db,
				[pending.forgetId],
				"agency",
				external.map((x) => x.externalId).slice(1),
			);
		});
		await expect(finish()).rejects.toThrow("result_references_pending");
		expect(
			h.store.read((db) =>
				db
					.query("SELECT 1 FROM memory_state_item WHERE status='forgotten'")
					.all(),
			),
		).toHaveLength(2);
		await h.store.write((db) =>
			h.memory.referenceInputs.confirmDeletionInTransaction(
				db,
				[pending.forgetId],
				"agency",
				[external[0]!.externalId],
			),
		);
		expect(await finish()).toBe(2);
		expect((await h.memory.recover()).healthy).toBe(true);
		expect(
			h.store.read((db) => db.query("SELECT 1 FROM memory_state_item").all()),
		).toHaveLength(0);
	} finally {
		await h.close();
	}
});

test("only untouched automatic final results leave State, events and search, once, across recovery", async () => {
	const h = await setupMemory({ observedSources: sources });
	try {
		const manual = await h.seed("Board final 42", "favorite.game");
		const { userId } = await h.exchange("final 42", "okay");
		await h.store.write((db) => {
			for (let i = 1; i <= 8; i++)
				h.memory.recordObservedResultInTransaction(db, {
					source: i === 2 ? "match" : "board",
					id: String(i),
					ordinal: i,
					text: "final " + i,
				});
		});
		const id = (n: number) =>
			h.memory.list().find((i) => i.text === "final " + n)!.id;
		const ids = [id(1), id(2)];
		const keep = [3, 4, 5, 6, 7, 8].map(id);
		await h.store.write((db) => {
			db.query(
				"UPDATE memory_state_item SET origin='user_confirmed' WHERE item_id=?",
			).run(keep[0]!);
			db.query(
				"UPDATE memory_state_item SET origin='user_edited' WHERE item_id=?",
			).run(keep[1]!);
			db.query(
				"INSERT INTO memory_item_merge(item_id,source_id) VALUES (?,?)",
			).run(keep[2]!, manual.id);
			db.query("UPDATE memory_state_item SET revision=2 WHERE item_id=?").run(
				keep[3]!,
			);
			db.query(
				"UPDATE memory_state_evidence SET kind='message', namespace='conversation' WHERE item_id=?",
			).run(keep[4]!);
			db.query(
				"UPDATE memory_state_evidence SET digest='unverified' WHERE item_id=?",
			).run(keep[5]!);
		});
		const before = h.memory.list(true).filter((i) => !ids.includes(i.id));
		const preview = () =>
			h.store.read((db) => previewResultRemoval(db, sources));
		const plan = preview();
		expect(plan.count).toBe(2);
		expect(plan.bySource).toEqual({ board: 1, match: 1 });
		const remove = (expected: typeof plan) =>
			h.store.write((db) => removeResults(db, h.memory, sources, expected));
		await expect(remove({ ...plan, digest: "stale" })).rejects.toThrow(
			"result_selection_changed",
		);
		expect(preview()).toEqual(plan);
		expect(await remove(plan)).toBe(2);
		expect(h.memory.list(true)).toEqual(before);
		expect(
			h.store.read(
				(db) => h.conversation.messageInTransaction(db, userId)?.message.text,
			),
		).toBe("final 42");
		expect(await remove(preview())).toBe(0);
		expect((await h.memory.recover()).healthy).toBe(true);
		await h.store.close();
		const store = openStore(join(h.dir, "db.sqlite3"), memoryTestMigrations);
		try {
			const memory = createMemoryService(store, h.conversation, h.continuity, {
				observedSources: sources,
				journalPath: join(h.dir, "journal.jsonl"),
			});
			expect((await memory.recover()).healthy).toBe(true);
			expect(memory.list(true)).toEqual(before);
			store.read((db) => {
				for (const key of ids) {
					for (const table of [
						"item",
						"event",
						"attribute",
						"evidence",
						"search_row",
					])
						expect(
							db
								.query(
									"SELECT 1 FROM memory_state_" + table + " WHERE item_id=?",
								)
								.get(key),
						).toBeNull();
					expect(
						db
							.query(
								"SELECT 1 FROM memory_tombstone WHERE target_type='state_item' AND target_id=?",
							)
							.get(key),
					).toBeTruthy();
				}
				expect(
					db
						.query(
							"SELECT 1 FROM memory_state_fts WHERE doc LIKE '%final 1' OR doc LIKE '%final 2'",
						)
						.all(),
				).toEqual([]);
				expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
			});
		} finally {
			await store.close();
		}
	} finally {
		await h.close();
	}
});

test("legacy final scores stay owner-visible but out of the steward and recall", async () => {
	const h = await setupMemory({ observedSources: sources });
	try {
		await h.store.write((db) =>
			h.memory.recordObservedResultInTransaction(db, {
				source: "board",
				id: "8",
				ordinal: 8,
				text: "final eighth",
			}),
		);
		expect(h.memory.list()).toHaveLength(1);
		expect(
			h.store.read((db) => h.memory.stateItemsInTransaction(db)),
		).toHaveLength(0);
		expect(
			h.memory.recall({
				text: "eighth",
				limit: 10,
				shown: new Set(),
				omitShown: false,
				minScore: 0,
			})?.items,
		).toHaveLength(0);
	} finally {
		await h.close();
	}
});
