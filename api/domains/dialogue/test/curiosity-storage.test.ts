import { loadVerifiedGraph } from "../../../../scripts/verify-curiosity";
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

test("0062 → 0066 → legacy → 0066 preserves open knowledge and controls; divergent rollback is refused and forgetting clears both", async () => {
	const { dir, store: initial } = openDialogueStore("curiosity-rollback-");
	let store = initial;
	const { setInitiativeControl, readInitiativeControl } =
		await import("../repository/initiative");
	const old = {
		...graph,
		unresolved: ["unanswered"],
		blocked: ["withdrawn"],
		sources: [
			{ id: "a", version: "1" },
			{ id: "b", version: "2" },
		],
		attempts: [
			{
				operationKey: "op",
				sourceKey: "a:1",
				basis: [{ id: "a", version: "1" }],
				reason: "absent",
			},
		],
	};
	try {
		await store.write((db) => {
			db.query("INSERT INTO dialogue_curiosity_graphs VALUES(?,?,?)").run(
				scope.principal,
				scope.scope,
				JSON.stringify(old),
			);
			setInitiativeControl(db, 10, {
				operationId: crypto.randomUUID(),
				target: { scope: "profile" },
				kind: "all",
				expectedRevision: 0,
				action: { type: "stop", untilMs: null },
			});
		});
		for (const reader of [
			curiosityStorage.legacy,
			curiosityStorage.previous,
			curiosityStorage.legacy,
			curiosityStorage.previous,
		]) {
			await store.close();
			store = openStore(join(dir, "db.sqlite3"), dialogueMigrationList());
			await store.write((db) => {
				expect(reader(db, scope)).toEqual(old);
				expect(readInitiativeControl(db, 20).all).toBe(true);
				if (reader === curiosityStorage.previous)
					curiosityStorage.save(db, old);
			});
		}
		await store.write((db) => {
			curiosityStorage.save(db, { ...old, revision: "new" });
			expect(() => curiosityStorage.legacy(db, scope)).toThrow(
				"curiosity_legacy_unsafe",
			);
			curiosityStorage.forget(db, scope);
			expect(curiosityStorage.legacy(db, scope)).toBeUndefined();
			expect(curiosityStorage.previous(db, scope)).toBeUndefined();
			expect(readInitiativeControl(db, 30).all).toBe(true);
		});
	} finally {
		await store.close();
		removeDialogueStore(dir);
	}
});

// Exercise the actual two shipped graph engines against one isolated SQLite
// file. The legacy bytes must remain usable without trusting derived answers.
test("0.3 → candidate → 0.3 → candidate reconciles two independent proofs, an unknown and scoped withdrawal", async () => {
	const { readFileSync } = await import("node:fs");
	const { readInitiativeControl, setInitiativeControl } =
		await import("../repository/initiative");
	const { saveDiscoveryReceipt, discoveryReceipts } =
		await import("../repository/discovery");
	const vendor = join(import.meta.dir, "../../../../vendor/curiosity");
	const manifest = JSON.parse(
		readFileSync(join(vendor, "manifest.json"), "utf8"),
	);
	const root = openDialogueStore("curiosity-real-migration-");
	let store = root.store;
	async function load(artifact: string, sha: string) {
		if (!/^eumenes-curiosity-[0-9a-z.-]+\.tgz$/.test(artifact))
			throw Error("unexpected_artifact");
		const pack = readFileSync(join(vendor, artifact));
		return loadVerifiedGraph(pack, sha, join(root.dir, artifact));
	}
	try {
		const legacy = await load(
			manifest.derivedFrom,
			"5dc9af464e1aabb61195e045659c26846e2216a86fb05a15c9598d10ba5ce38a",
		);
		const current = await load(manifest.artifact, manifest.sha256);
		expect(Object.keys(legacy)).not.toContain("compileGraph");
		expect(Object.keys(current)).toContain("compileGraph");
		const sources = ["first", "independent"].map((id) => ({
			id,
			version: "1",
		}));
		const target = {
			subject: "exhibit",
			predicate: "changed",
			kind: "boolean",
		} as const;
		const gap = {
			subject: "exhibit",
			predicate: "cause",
			kind: "string",
		} as const;
		const world: import("eumenes-curiosity/graph").World = {
			scope,
			revision: "version-1",
			asOf: 7,
			coverage: "complete",
			sources,
			claims: sources.map((source) => ({
				source,
				target,
				value: { kind: "boolean", value: false },
				proof: "proof-" + source.id,
				observedAt: 6,
				origin: "verified",
			})),
			edges: [
				{
					id: "needs",
					version: "1",
					source: sources[0]!,
					from: "exhibit",
					to: "analysis",
					relation: "requires",
					requires: [{ target: gap }],
				},
			],
			methods: [],
		};
		const origin = legacy.reconcileGraph({ world }).graph;
		const unknown = legacy.propositionId(scope, gap);
		expect(origin.unresolved).toContain(unknown);
		await store.write((db) => {
			db.query("INSERT INTO dialogue_curiosity_graphs VALUES(?,?,?)").run(
				scope.principal,
				scope.scope,
				JSON.stringify(origin),
			);
			setInitiativeControl(db, 8, {
				target: { scope: "conversation", id: "quiet" },
				operationId: crypto.randomUUID(),
				expectedRevision: 0,
				kind: "experience",
				action: { type: "stop", untilMs: null },
			});
			saveDiscoveryReceipt(db, {
				phase: "reserved",
				operation: "retained",
				source: "excluded",
				result: null,
				receipt: null,
			});
		});
		for (const engine of [legacy, current, legacy, current]) {
			await store.close();
			store = openStore(join(root.dir, "db.sqlite3"), dialogueMigrationList());
			await store.write((db) => {
				const prev =
					engine === legacy
						? curiosityStorage.legacy(db, scope)
						: curiosityStorage.previous(db, scope);
				expect(prev).toEqual(origin);
				const next = engine.reconcileGraph({ world, previous: prev! }).graph;
				expect(next.unresolved).toContain(unknown);
				expect(next.nodes.find((n) => n.id === unknown)).toMatchObject({
					status: "open",
					answers: [],
				});
				const observed = next.nodes.find(
					(n) => n.id === engine.propositionId(scope, target),
				)!;
				expect(observed.status).toBe("settled");
				expect(observed.evidence.map((c) => c.proof).sort()).toEqual([
					"proof-first",
					"proof-independent",
				]);
				expect(
					readInitiativeControl(db, 10, { conversationId: "quiet" }).experience,
				).toBe(true);
				expect(discoveryReceipts(db)).toMatchObject([
					{ phase: "reserved", operation: "retained", source: "excluded" },
				]);
				if (engine === current) curiosityStorage.save(db, prev!);
			});
		}
		await store.write((db) => {
			const withdrawal = {
				...world,
				revision: "2",
				claims: [],
				sources: sources.slice(0, 1),
			};
			const next = current.reconcileGraph({
				world: withdrawal,
				previous: origin,
			}).graph;
			expect(
				next.nodes.some((n) =>
					n.evidence.some((c) => c.source.id === "independent"),
				),
			).toBe(false);
			curiosityStorage.save(db, next);
			expect(() => curiosityStorage.legacy(db, scope)).toThrow(
				"curiosity_legacy_unsafe",
			);
			curiosityStorage.forget(db, scope);
			expect(curiosityStorage.legacy(db, scope)).toBeUndefined();
			expect(curiosityStorage.previous(db, scope)).toBeUndefined();
		});
	} finally {
		await store.close();
		removeDialogueStore(root.dir);
	}
});
