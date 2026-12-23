import { expect, test } from "bun:test";
import { join } from "node:path";
import type { WorldQueryBasis } from "../../domains/world/contracts/query";
import { curiosityStorage, discoveryScope } from "../../domains/dialogue";
import {
	dialogueMigrationList,
	openDialogueStore,
	removeDialogueStore,
} from "../../domains/dialogue/test/store.fixture";
import { openStore } from "../../infrastructure/sqlite";
import { discoveryInput } from "./curiosity-graph-context";
import {
	discovery,
	flags,
	localMethod,
	observation,
} from "./curiosity-knowledge.fixture";
import {
	handle,
	readKnowledge,
	rememberDiscovery,
} from "./curiosity-knowledge";
import type { Materials } from "./curiosity-material";
import {
	searchDiscovery,
	type DiscoveryEmbedding,
} from "./curiosity-retrieval";
import { worldRelation } from "./curiosity-world-relation";

const source = {
	namespace: "conversation",
	kind: "message",
	representation: "text",
	id: "world-assertion-source",
	revision: "1",
	digest: "fixture-digest",
} as const;
function relation(result: "unknown" | "satisfied" | "violated", revision = 1) {
	const work = observation("work");
	const entry: WorldQueryBasis = {
		id: "relationship",
		revision,
		subjectId: "service",
		predicate: "depends_on",
		relation: { kind: "depends_on", objectId: "queue" },
		status: "active",
		freshness: "fresh",
		origin: "user_report",
		causalEligible: false,
		condition: { kind: "expression" },
		conditionEvaluation: { result, reasons: [] },
		refutations: [],
		evidence: [
			{
				evidenceId: "original",
				kind: "user_statement",
				stance: "supports",
				source,
				rootEvidenceId: "original",
			},
		],
		sources: [source],
	};
	return worldRelation(entry, "待ち行列を使うサービス", [work])!;
}

test("the active discovery input follows live conditions; correction and reopen discard the old relation", async () => {
	const engine = await import("eumenes-curiosity/graph");
	const f = openDialogueStore("curiosity-world-relations-");
	let store = f.store;
	const work = observation("work");
	const { signal } = new AbortController();
	const material: Materials = {
		methods: [],
		observations: [work],
		nextAt: null,
	};
	const read = () =>
		store.readSnapshot((db) => readKnowledge(db, engine, material, 5, flags)!);
	try {
		material.observations = [work, relation("unknown")];
		const unknown = await discoveryInput(read(), signal);
		expect(unknown.relations?.links).toContainEqual(
			expect.objectContaining({
				kind: "condition",
				state: "unknown",
			}),
		);
		expect(unknown.relations?.links.some((l) => l.kind === "requires")).toBe(
			false,
		);
		const current = relation("satisfied", 2);
		material.observations = [work, current];
		const to = current.worldRelation!.recordTarget;
		const method = localMethod(() => true, "world", to);
		material.methods = [method];
		const satisfied = await discoveryInput(read(), signal);
		const plan = discovery(work.ref, to);
		plan.question!.methodRefs = [method.ref];
		plan.interest = null;
		const saved = await store.write((db) =>
			rememberDiscovery(
				db,
				engine,
				readKnowledge(db, engine, material, 5, flags)!,
				plan,
				5,
				false,
			),
		);
		expect(satisfied.relations?.links).toContainEqual(
			expect.objectContaining({
				kind: "condition",
				state: "satisfied",
			}),
		);
		expect(satisfied.relations?.links).toContainEqual(
			expect.objectContaining({
				kind: "requires",
				to: handle(saved.id!),
				state: "unknown",
			}),
		);
		expect(
			engine.selectInquiry(saved.graph, {
				enabled: true,
				allowed: true,
				maxCost: 1,
			}).candidate?.questionId,
		).toBe(saved.id!);
		await store.close();
		store = openStore(join(f.dir, "db.sqlite3"), dialogueMigrationList());
		material.observations = [work, relation("violated", 3)];
		material.methods = [];
		const next = read();
		expect(next.expired).toContain(current.ref);
		expect(next.questions).toEqual([]);
		const violated = await discoveryInput(next, signal);
		expect(violated.relations?.links).toContainEqual(
			expect.objectContaining({
				kind: "condition",
				state: "violated",
			}),
		);
		expect(
			violated.relations?.links.some((l) => l.to === handle(saved.id!)),
		).toBe(false);
		material.observations = [relation("satisfied", 4)];
		expect((await discoveryInput(read(), signal)).relations).toBeUndefined();
	} finally {
		await store.close();
		removeDialogueStore(f.dir);
	}
});

test("discovery uses role-aware passages after reopen and rejects a revoked search before returning or caching", async () => {
	const f = openDialogueStore("curiosity-retrieval-");
	let store = f.store;
	try {
		const engine = await import("eumenes-curiosity/graph");
		const { createSearchIndex } = await import("eumenes-curiosity/search");
		const material = {
			observations: [observation("root")],
			methods: [],
			nextAt: null,
		};
		const state = store.readSnapshot((db) =>
			readKnowledge(db, engine, material, 5, flags)!,
		);
		const graph = state.graph;
		let granted = true;
		let revokeOnPassage = false;
		const roles: string[] = [];
		const provider = (): DiscoveryEmbedding => ({
			store,
			route: "saved-embedding-route",
			current: () => granted,
			async embed(texts, role) {
				roles.push(role);
				if (role === "passage" && revokeOnPassage) granted = false;
				return {
					space: {
						modelId: "fixture",
						artifactDigest: "fixture",
						revision: "v1",
						dimension: 2,
					},
					vectors: texts.map(() => [1, 0]),
				};
			},
		});
		const { signal } = new AbortController();
		const search = (control: string) =>
			searchDiscovery(
				createSearchIndex(graph, () => "観測した待ち行列"),
				graph,
				control,
				"待ち行列",
				provider(),
				signal,
			);
		expect((await search("first"))?.hits[0]?.embedding?.rank).toBe(1);
		expect(roles).toEqual(["query", "passage"]);
		await store.close();
		store = openStore(join(f.dir, "db.sqlite3"), dialogueMigrationList());
		await search("first");
		expect(roles).toEqual(["query", "passage", "query"]);
		revokeOnPassage = true;
		await expect(search("changed")).rejects.toThrow(
			"curiosity_search_invalidated",
		);
		granted = true;
		revokeOnPassage = false;
		expect((await search("changed"))?.hits[0]?.embedding?.rank).toBe(1);
		expect(roles.slice(-4)).toEqual(["query", "passage", "query", "passage"]);
		await store.write((db) => curiosityStorage.forget(db, discoveryScope()));
		await search("changed");
		expect(roles.slice(-2)).toEqual(["query", "passage"]);
	} finally {
		await store.close();
		removeDialogueStore(f.dir);
	}
});
