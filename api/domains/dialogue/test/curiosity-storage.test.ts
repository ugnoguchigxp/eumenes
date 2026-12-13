import { expect, test } from "bun:test";
import { join } from "node:path";
import { readdirSync } from "node:fs";
import type { Graph } from "eumenes-curiosity/graph";
import { openStore } from "../../../infrastructure/sqlite";
import { curiosityStorage } from "..";
import {
	dialogueMigrationList,
	openDialogueStore,
	removeDialogueStore,
} from "./store.fixture";

const scope = { principal: "alice", scope: "lab" };
const graph: Graph = {
	scope,
	revision: "1",
	asOf: 10,
	coverage: "complete",
	nodes: [],
	links: [],
	sources: [],
	attempts: [],
	blocked: [],
	unresolved: [],
};
const part = { ...scope, conversationId: "ao", snapshot: "first" };
const vectors = new Map([["digest", [0.5, 0.25]]]);

test("Curiosity, conversation and the rest of Dialogue have one host-owned SQLite and commit together", async () => {
	const fixture = openDialogueStore("dialogue-curiosity-store-");
	let { store } = fixture;
	try {
		const tables = store.readSnapshot((db) =>
			db.query("SELECT name FROM sqlite_schema WHERE type='table'").all(),
		);
		for (const name of [
			"dialogue_runs",
			"dialogue_curiosity_graphs",
			"dialogue_curiosity_vectors",
		])
			expect(tables).toContainEqual({ name });
		expect(
			store
				.read((db) => db.query("PRAGMA database_list").all())
				.map((row) => (row as { name: string }).name),
		).toEqual(["main"]);
		expect(() => store.read((db) => curiosityStorage.save(db, graph))).toThrow(
			"curiosity_transaction_required",
		);
		await store.write((db) => {
			curiosityStorage.save(db, graph);
			curiosityStorage.sync(db, part, "space", vectors);
		});
		await expect(
			store.write((db) => {
				curiosityStorage.save(db, { ...graph, revision: "2" });
				expect(curiosityStorage.vectors(db, part, "space").size).toBe(0);
				throw new Error("rollback");
			}),
		).rejects.toThrow("rollback");
		await store.close();
		expect(
			readdirSync(fixture.dir).filter((f) => /\.sqlite3?$/.test(f)),
		).toEqual(["db.sqlite3"]);
		store = openStore(join(fixture.dir, "db.sqlite3"), dialogueMigrationList());
		store.readSnapshot((db) => {
			expect(curiosityStorage.previous(db, scope)).toEqual(graph);
			expect(curiosityStorage.vectors(db, part, "space")).toEqual(vectors);
		});
		await store.write((db) =>
			curiosityStorage.save(db, { ...graph, revision: "2" }),
		);
		expect(
			store.readSnapshot(
				(db) => curiosityStorage.vectors(db, part, "space").size,
			),
		).toBe(0);
	} finally {
		await store.close();
		removeDialogueStore(fixture.dir);
	}
});

test("a changed grant, space or scope cannot expose or evict a different principal's graph or vectors", async () => {
	const { dir, store } = openDialogueStore("dialogue-curiosity-partitions-");
	const other = { ...scope, principal: "bob" };
	const otherPart = { ...part, ...other, snapshot: "second" };
	try {
		await store.write((db) => {
			curiosityStorage.save(db, graph);
			curiosityStorage.save(db, { ...graph, scope: other });
			curiosityStorage.sync(db, part, "space", vectors);
			curiosityStorage.sync(db, otherPart, "space", vectors);
			expect(
				curiosityStorage.vectors(db, { ...part, snapshot: "second" }, "space")
					.size,
			).toBe(0);
			expect(curiosityStorage.vectors(db, part, "next").size).toBe(0);
			curiosityStorage.sync(db, part, "next", vectors);
			expect(curiosityStorage.vectors(db, part, "space").size).toBe(0);
			curiosityStorage.forget(db, scope);
		});
		store.readSnapshot((db) => {
			expect(curiosityStorage.previous(db, scope)).toBeUndefined();
			expect(curiosityStorage.vectors(db, part, "next").size).toBe(0);
			expect(curiosityStorage.previous(db, other)?.scope).toEqual(other);
			expect(curiosityStorage.vectors(db, otherPart, "space")).toEqual(vectors);
		});
	} finally {
		await store.close();
		removeDialogueStore(dir);
	}
});
