import { expect, test } from "bun:test";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { checkedDiscovery } from "eumenes-agency/agenda";
import {
	openDialogueStore,
	dialogueMigrationList,
	removeDialogueStore,
} from "../../domains/dialogue/test/store.fixture";
import { openStore } from "../../infrastructure/sqlite";
import {
	discoveryJournal,
	interestRecords,
	setInitiativeControl,
} from "../../domains/dialogue";
import {
	handle,
	readKnowledge,
	rememberDiscovery,
} from "./curiosity-knowledge";
import {
	discovery,
	flags,
	observation,
	target,
	localMethod,
} from "./curiosity-knowledge.fixture";

const integration = test.skipIf(
	!existsSync(
		join(
			import.meta.dir,
			"../../../node_modules/eumenes-curiosity/dist/graph/index.js",
		),
	),
);
integration(
	"an unexplained observation with zero methods and no hypotheses remains open across sessions; independent evidence, aliases and periods",
	async () => {
		const engine = await import("eumenes-curiosity/graph");
		const f = openDialogueStore("graph-learning-");
		let store = f.store;
		const data = {
			observations: [observation("a")],
			methods: [],
			nextAt: null,
		};
		const snapshot = () =>
			store.readSnapshot((db) => readKnowledge(db, engine, data, 5, flags)!);
		const save = (p: ReturnType<typeof discovery>) =>
			store.write((db) => {
				const state = readKnowledge(db, engine, data, 5, flags)!;
				const checked = checkedDiscovery(state.context, p);
				expect(checked).toBeTruthy();
				return rememberDiscovery(db, engine, state, checked!, 5, true);
			});
		try {
			const first = await save(discovery("a"));
			expect(first.graph.unresolved).toEqual([first.id!]);
			expect(first.graph.nodes.find((n) => n.id === first.id)).toMatchObject({
				status: "open",
				answers: [],
				evidence: [],
				methods: [],
			});
			expect(
				engine.selectInquiry(first.graph, {
					allowed: true,
					enabled: true,
					maxCost: 1,
				}).candidate,
			).toBeUndefined();
			await store.close();
			store = openStore(join(f.dir, "db.sqlite3"), dialogueMigrationList());
			const before = snapshot();
			expect(before.context.knowledge[0]).toMatchObject({
				ref: handle(first.id!),
				status: "open",
				answers: [],
			});
			const it = before.interests[0]!.interest;
			for (const [ref, root] of [
				["copy", "a"],
				["new", "other"],
			] as const) {
				data.observations.push(observation(ref, root, 2));
				const plan = discovery(ref);
				plan.question!.sameAs = handle(first.id!);
				plan.question!.needed = "other words";
				plan.interest!.existing = { id: it.id, revision: it.revision };
				plan.interest!.status = "active";
				plan.interest!.counterexample = true;
				const result = await save(plan);
				expect(result.id).toBe(first.id);
				expect(result.graph.unresolved).toEqual([first.id!]);
				expect(snapshot().interests[0]!.interest.status).toBe(
					root === "a" ? "emerging" : "active",
				);
			}
			expect(snapshot().interests[0]?.interest.evidence).toEqual(["a", "new"]);
			expect(snapshot().interests[0]?.exceptions).toEqual(["new evidence"]);
			data.observations.push(observation("later", "later", 3));
			const later = discovery("later", { ...target, period: "p2" });
			later.interest = null;
			later.question!.related = handle(first.id!);
			const second = await save(later);
			expect(second.id).not.toBe(first.id);
			expect(second.graph.unresolved).toHaveLength(2);
			await store.write((db) =>
				setInitiativeControl(db, 5, {
					operationId: crypto.randomUUID(),
					target: { scope: "interest", id: it.id },
					expectedRevision: 0,
					kind: "experience",
					action: { type: "stop", untilMs: null },
				}),
			);
			expect(snapshot().interests).toEqual([]);
			expect(snapshot().graph.unresolved).not.toContain(first.id!);
			expect(store.read((db) => interestRecords(db))).toHaveLength(1);
		} finally {
			await store.close();
			removeDialogueStore(f.dir);
		}
	},
);
integration(
	"proposal and hypotheses are not proof; resolving a stale writer neither overwrites the graph nor promotes an interest",
	async () => {
		const engine = await import("eumenes-curiosity/graph");
		const f = openDialogueStore("graph-settle-");
		try {
			const method = localMethod(() => false),
				data = {
					observations: [observation("sample")],
					methods: [method],
					nextAt: null,
				};
			const before = f.store.readSnapshot((db) =>
				readKnowledge(db, engine, data, 2, flags)!,
			);
			const plan = discovery("sample");
			plan.question!.methodRefs = [method.ref];
			plan.question!.alternatives = [
				{ prediction: true, decision: "reuse" },
				{ prediction: false, decision: "review" },
			];
			const checked = checkedDiscovery(before.context, plan)!;
			expect(checked).toBeTruthy();
			const result = await f.store.write((db) =>
				rememberDiscovery(db, engine, before, checked, 2, true),
			);
			const c = engine.selectInquiry(result.graph, {
				allowed: true,
				enabled: true,
				maxCost: 0,
			}).candidate;
			expect(c?.questionId).toEqual(result.id!);
			expect(
				result.graph.nodes.find((n) => n.id === result.id)?.evidence,
			).toEqual([]);
			await expect(
				f.store.write((db) =>
					rememberDiscovery(db, engine, before, checked, 3, true),
				),
			).rejects.toThrow();
			expect(f.store.read((db) => discoveryJournal(db)).revision).toBe(1);
		} finally {
			await f.store.close();
			removeDialogueStore(f.dir);
		}
	},
);

integration(
	"withdrawing a source removes dependent interpretations and leaves unrelated unknowns searchable after restart",
	async () => {
		const engine = await import("eumenes-curiosity/graph");
		const { forgetDiscoveryInTransaction } =
			await import("../../domains/dialogue");
		const { discoveryInput } = await import("./curiosity-graph-context");
		const f = openDialogueStore("graph-unlearn-");
		let store = f.store;
		const data = {
			observations: [observation("withdraw")],
			methods: [],
			nextAt: null,
		};
		try {
			const keep = observation("independent", "other", 2);
			const record = async (ref: string, subject: string) => {
				return store.write((db) => {
					const before = readKnowledge(db, engine, data, 3, flags)!;
					const plan = discovery(ref, { ...target, subject });
					plan.interest = null;
					return rememberDiscovery(
						db,
						engine,
						before,
						checkedDiscovery(before.context, plan)!,
						3,
						false,
					);
				});
			};
			const first = await record("withdraw", "secret material");
			data.observations.push(keep);
			const second = await record("independent", "spectroscopy");
			await store.write((db) =>
				forgetDiscoveryInTransaction(db, new Set(["message-withdraw"])),
			);
			await store.close();
			store = openStore(join(f.dir, "db.sqlite3"), dialogueMigrationList());
			data.observations = [
				keep,
				{ ...observation("third", "new", 4), text: "spectroscopy" },
			];
			const current = store.readSnapshot((db) =>
				readKnowledge(db, engine, data, 4, flags)!,
			);
			expect(current.graph.unresolved).toEqual([second.id!]);
			expect(current.graph.nodes.some((n) => n.id === first.id)).toBe(false);
			expect(JSON.stringify(current)).not.toContain("secret material");
			const { input } = await discoveryInput(
				current,
				new AbortController().signal,
			);
			expect(input.knowledge[0]?.ref).toBe(handle(second.id!));
			expect(
				input.observations.filter((o) => o.fresh).map((o) => o.ref),
			).toEqual(["third"]);
		} finally {
			await store.close();
			removeDialogueStore(f.dir);
		}
	},
);

integration(
	"a relationship needs a second user experience, preserves a counterexample, and respects a reversible stop independently of own interests",
	async () => {
		const engine = await import("eumenes-curiosity/graph");
		const { experienceFor } = await import("./curiosity-experience");
		const f = openDialogueStore("relationship-");
		let now = 1;
		function event(ref: string, root: string, kind: "user" | "inference") {
			return {
				...observation(ref, root, now),
				origin: kind,
				memoryRefs: ["memory:" + ref],
				text: "運河沿いの道順",
				conversationIds: ["here"],
			};
		}
		const data = {
			observations: [event("first", "one", "user")],
			methods: [],
			nextAt: null,
		};
		const read = () =>
			f.store.readSnapshot((db) =>
				readKnowledge(db, engine, data, now, flags)!,
			);
		const change = async (ref: string, why: string, extra: string[] = []) =>
			f.store.write((db) => {
				const before = readKnowledge(db, engine, data, now, flags)!;
				const old = before.interests[0]?.interest;
				const plan = discovery(ref);
				plan.evidenceRefs.push(...extra);
				plan.reason = why;
				plan.interest!.topic = "運河沿いの道順";
				plan.interest!.origin = "user_relation";
				plan.question = null;
				if (old) {
					plan.interest!.existing = { id: old.id, revision: old.revision };
					plan.interest!.status = "active";
					plan.interest!.counterexample = ref === "later";
				}
				const checked = checkedDiscovery(before.context, plan);
				expect(checked).toBeTruthy();
				return rememberDiscovery(db, engine, before, checked!, now, true);
			});
		try {
			const first = await change("first", "帰りは運河沿いを選ぶことがある");
			expect(first.interest).toBeTruthy();
			now = 2;
			data.observations.push(event("copy", "one", "user"));
			await change("copy", "同じ場面の言い換え");
			now = 3;
			data.observations.push(event("guess", "two", "inference"));
			await change("guess", "好みが続いているかもしれない", ["first"]);
			expect(read().interests[0]?.interest).toMatchObject({
				revision: 1,
				status: "emerging",
				evidence: ["first"],
			});
			now = 4;
			data.observations.push(event("later", "three", "user"));
			await change("later", "雨の日には屋根のある道を優先");
			const entry = read().interests[0]!;
			expect(entry.interest).toMatchObject({
				revision: 2,
				status: "active",
				origin: "user_relation",
				evidence: ["first", "later"],
			});
			expect(entry.exceptions).toEqual(["雨の日には屋根のある道を優先"]);
			const recall = () =>
				f.store.readSnapshot((db) =>
					experienceFor(
						db,
						"here",
						"運河沿いはどうしよう",
						readKnowledge(db, engine, data, now, flags)!,
						now,
					),
				);
			const recalled = recall();
			expect(recalled?.data).toMatchObject([
				{
					origin: "user_relation",
					history: [
						{ origin: "user", at: new Date(1).toISOString() },
						{ origin: "user", at: new Date(4).toISOString() },
					],
					exceptions: entry.exceptions,
				},
			]);
			expect(recalled?.refs.sort()).toEqual(["memory:first", "memory:later"]);
			await f.store.write((db) =>
				setInitiativeControl(db, now, {
					target: { scope: "conversation", id: "here" },
					kind: "experience",
					operationId: crypto.randomUUID(),
					expectedRevision: 0,
					action: { type: "stop", untilMs: 12 },
				}),
			);
			expect(read().nextAt).toBe(12);
			expect(recall()).toBeNull();
			now = 12;
			expect(read().nextAt).toBeNull();
			expect(recall()?.data).toEqual(recalled?.data);
		} finally {
			await f.store.close();
			removeDialogueStore(f.dir);
		}
	},
);
