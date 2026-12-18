import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { checkedDiscovery } from "eumenes-agency/agenda";
import {
	openDialogueStore,
	removeDialogueStore,
} from "../../domains/dialogue/test/store.fixture";
import { discoveryReceipts, discoveryJournal } from "../../domains/dialogue";
import { pendingActions } from "../../domains/goals";
import { PRINCIPAL } from "../../domains/memory/contracts";
import { createIdleWatch } from "./registered-goals";
import { readKnowledge, rememberDiscovery } from "./curiosity-knowledge";
import {
	createDiscoveryChecks,
	type DiscoveryCheckPorts,
} from "./curiosity-checks";
import {
	observation,
	localMethod,
	discovery,
	flags,
} from "./curiosity-knowledge.fixture";
import type { SourceMethod } from "./curiosity-material";

const integration = test.skipIf(
	!existsSync(
		join(
			import.meta.dir,
			"../../../node_modules/eumenes-curiosity/dist/graph/index.js",
		),
	),
);
async function fixture(answer: boolean) {
	const f = openDialogueStore("local-discovery-");
	let reads = 0,
		enabled = true,
		daily = 3,
		at = 10;
	const engine = await import("eumenes-curiosity/graph");
	const method = localMethod(() => {
		reads++;
		return answer;
	});
	const data = {
		observations: [observation("sample")],
		methods: [method],
		nextAt: null,
	};
	const now = () => at;
	const config = { ...flags, external: true };
	const ports: DiscoveryCheckPorts = {
		store: f.store,
		engine,
		idle: createIdleWatch(undefined, now),
		now,
		availability: () => ({
			idleId: "idle",
			enabled,
			stopped: false,
			conversations: "clear",
			work: "clear",
			resources: "free",
		}),
		limits: () => ({
			dailyLimit: daily,
			timeZone: "Asia/Tokyo",
			dailyCostLimit: 0,
			runCostLimit: 0,
			maxConcurrent: 1,
			durationMs: 90000,
		}),
		allowed: () => enabled,
		inFlight: new Set(),
		knowledge: (db) => readKnowledge(db, engine, data, at, config),
	};
	async function record(m: SourceMethod) {
		data.methods = [m];
		return f.store.write((db) => {
			const before = ports.knowledge(db)!;
			const plan = discovery("sample");
			plan.question!.methodRefs = [m.ref];
			plan.question!.alternatives = [
				{ prediction: true, decision: "continue" },
				{ prediction: false, decision: "reconsider" },
			];
			const checked = checkedDiscovery(before.context, plan)!;
			return rememberDiscovery(db, engine, before, checked, at, true);
		});
	}
	return {
		f,
		ports,
		record,
		method,
		data,
		reads: () => reads,
		enable: (on: boolean) => (enabled = on),
		limit: (n: number) => (daily = n),
		clock: (ms: number) => (at = ms),
		close: async () => {
			await f.store.close();
			removeDialogueStore(f.dir);
		},
	};
}
integration(
	"the receipt is unique across hosts; the original determines the answer and refuted alternative",
	async () => {
		for (const answer of [false, true]) {
			const x = await fixture(answer);
			try {
				const { id } = await x.record(x.method);
				expect(x.reads()).toBe(0);
				const worker = createDiscoveryChecks(x.ports);
				x.limit(0);
				await worker.step();
				expect(x.reads()).toBe(0);
				x.limit(3);
				const other = createDiscoveryChecks({
					...x.ports,
					inFlight: new Set(),
				});
				const results = await Promise.all([worker.step(), other.step()]);
				expect(results.some((r) => r.status === "adopted")).toBe(true);
				expect(x.reads()).toBe(1);
				const state = x.f.store.readSnapshot((db) => x.ports.knowledge(db)!);
				expect(state.graph.nodes.find((n) => n.id === id)).toMatchObject({
					status: "settled",
					answers: [{ kind: "boolean", value: answer }],
				});
				expect(state.graph.assessments?.[0]?.observations[0]?.refuted).toEqual([
					answer ? "h1" : "h0",
				]);
				expect(
					state.context.observations.some(
						(o) => o.origin === "check" && o.fresh,
					),
				).toBe(true);
				await createDiscoveryChecks(x.ports).step();
				expect(x.reads()).toBe(1);
				x.f.store.read((db) => {
					expect(discoveryReceipts(db).map((r) => r.phase)).toEqual(["done"]);
					expect(pendingActions(db, PRINCIPAL)).toBe(0);
					expect(discoveryJournal(db).claims).toHaveLength(1);
				});
			} finally {
				await x.close();
			}
		}
	},
);
integration(
	"a public owner sees only an authorized handle; lost acceptance is queried before any resend",
	async () => {
		const x = await fixture(true);
		try {
			const method: SourceMethod = {
				...x.method,
				type: "public",
				publicRef: "entry",
			};
			await x.record(method);
			let calls = 0,
				queries = 0;
			const seen: string[] = [];
			const p: DiscoveryCheckPorts = {
				...x.ports,
				publicOwner: {
					permitted: () => true,
					async read(input) {
						calls++;
						seen.push(...Object.keys(input));
						throw Error("receipt lost");
					},
					async lookup() {
						queries++;
						return {
							status: "complete",
							receiptId: "id",
							value: { kind: "boolean", value: false },
							proof: "given",
							observedAt: 10,
						};
					},
					async cancel() {
						return true;
					},
				},
			};
			await createDiscoveryChecks(p).step();
			expect(calls).toBe(1);
			expect(seen.sort()).toEqual([
				"methodRef",
				"operationId",
				"propositionId",
				"publicRef",
				"version",
			]);
			expect((await createDiscoveryChecks(p).step()).status).toBe("adopted");
			expect([calls, queries]).toEqual([1, 1]);
		} finally {
			await x.close();
		}
	},
);

integration(
	"revocation, timeout and a lost external receipt never free an unresolved send or repeat it",
	async () => {
		const x = await fixture(true);
		try {
			const method: SourceMethod = {
				...x.method,
				type: "public",
				publicRef: "entry",
			};
			await x.record(method);
			let attempts = 0,
				lookups = 0,
				canCancel = false,
				cancels = 0;
			const p: DiscoveryCheckPorts = {
				...x.ports,
				publicOwner: {
					permitted: () => true,
					async read() {
						attempts++;
						return { receiptId: "approved", status: "pending" };
					},
					async lookup() {
						lookups++;
						return { status: "unknown" };
					},
					async cancel() {
						cancels++;
						return canCancel;
					},
				},
			};
			const worker = createDiscoveryChecks(p);
			expect(await worker.step()).toMatchObject({
				status: "held",
				reason: "pending",
			});
			const free = () => x.f.store.read((db) => pendingActions(db, PRINCIPAL));
			let at = 0;
			const recover = () =>
				worker.reconcile(new AbortController().signal, (deadline) => {
					at = deadline;
				});
			await recover();
			expect(at).toBe(5010);
			x.clock(at);
			x.enable(false);
			await recover();
			expect(free()).toBe(1);
			expect([attempts, cancels, lookups]).toEqual([1, 1, 1]);
			canCancel = true;
			await recover();
			expect(free()).toBe(0);
			expect(x.f.store.read((db) => discoveryReceipts(db)[0]?.phase)).toBe(
				"cancelled",
			);
			x.enable(true);
			await createDiscoveryChecks(p).step();
			expect(attempts).toBe(1);
			expect(x.f.store.read((db) => discoveryJournal(db).claims)).toEqual([]);
		} finally {
			await x.close();
		}
	},
);

integration(
	"a methodless question can use a later exact local source. A skipped method and a different period never run",
	async () => {
		for (const declined of [false, true]) {
			const x = await fixture(true);
			try {
				const method = x.method;
				if (!declined) x.data.methods = [];
				await x.f.store.write((db) => {
					const state = x.ports.knowledge(db)!;
					const plan = discovery("sample");
					const checked = checkedDiscovery(state.context, plan)!;
					return rememberDiscovery(
						db,
						x.ports.engine,
						state,
						checked,
						10,
						true,
					);
				});
				const worker = createDiscoveryChecks(x.ports);
				await worker.step();
				expect(x.reads()).toBe(0);
				x.data.methods = [
					{ ...method, target: { ...method.target, period: "p2" } },
				];
				await worker.step();
				expect(x.reads()).toBe(0);
				x.data.methods = [method];
				const restarted = createDiscoveryChecks(x.ports);
				await restarted.step();
				await restarted.step();
				expect(x.reads()).toBe(declined ? 0 : 1);
				const journal = x.f.store.read((db) => discoveryJournal(db));
				expect(journal.questions).toHaveLength(1);
				expect(journal.claims).toHaveLength(declined ? 0 : 1);
			} finally {
				await x.close();
			}
		}
	},
);

integration(
	"a follow-up inherits the initial evidence after restart. Only a single independent check may extend it",
	async () => {
		const x = await fixture(true);
		try {
			await x.record(x.method);
			expect((await createDiscoveryChecks(x.ports).step()).status).toBe(
				"adopted",
			);
			const reads: string[] = [];
			for (const [i, name] of ["second", "third"].entries()) {
				x.clock(11 + i);
				const target = { ...x.method.target, predicate: name };
				const method = localMethod(
					() => {
						reads.push(name);
						return false;
					},
					name,
					target,
				);
				const duplicate = localMethod(
					() => {
						reads.push("duplicate");
						return true;
					},
					"copy-" + name,
					target,
				);
				duplicate.origins = x.method.origins;
				x.data.methods.push(duplicate, method);
				await x.f.store.write((db) => {
					const state = x.ports.knowledge(db)!;
					const check = state.context.observations.find(
						(o) => o.origin === "check" && o.fresh,
					)!;
					const plan = discovery(check.ref, target);
					plan.interest = null;
					plan.question!.methodRefs = [duplicate.ref, method.ref];
					const checked = checkedDiscovery(state.context, plan);
					expect(checked).toBeTruthy();
					return rememberDiscovery(
						db,
						x.ports.engine,
						state,
						checked!,
						11 + i,
						false,
					);
				});
				const next = createDiscoveryChecks({ ...x.ports, inFlight: new Set() });
				await next.step();
				expect(reads).toEqual(["second"]);
			}
			const journal = x.f.store.read((db) => discoveryJournal(db));
			expect(journal.questions).toHaveLength(3);
			expect(journal.claims).toHaveLength(2);
			expect(x.f.store.read((db) => discoveryReceipts(db))).toHaveLength(2);
		} finally {
			await x.close();
		}
	},
);

integration(
	"a stop on the initiating interest reaches all derived checks before another planning call; unrelated materials remain",
	async () => {
		const x = await fixture(true);
		try {
			const { interest } = await x.record(x.method);
			expect((await createDiscoveryChecks(x.ports).step()).status).toBe(
				"adopted",
			);
			const target = { ...x.method.target, predicate: "second" };
			const method = localMethod(() => false, "independent", target);
			x.data.methods.push(method);
			await x.f.store.write((db) => {
				const state = x.ports.knowledge(db)!;
				const result = state.context.observations.find(
					(o) => o.origin === "check",
				)!;
				const next = discovery(result.ref, target);
				next.interest = null;
				next.question!.methodRefs = [method.ref];
				return rememberDiscovery(
					db,
					x.ports.engine,
					state,
					checkedDiscovery(state.context, next)!,
					10,
					false,
				);
			});
			expect((await createDiscoveryChecks(x.ports).step()).status).toBe(
				"adopted",
			);
			const read = () => x.f.store.readSnapshot((db) => x.ports.knowledge(db)!);
			expect(
				read().context.observations.filter((o) => o.origin === "check"),
			).toHaveLength(2);
			const { setInitiativeControl } = await import("../../domains/dialogue");
			await x.f.store.write((db) =>
				setInitiativeControl(db, 10, {
					action: { type: "stop", untilMs: null },
					kind: "experience",
					operationId: crypto.randomUUID(),
					expectedRevision: 0,
					target: { scope: "interest", id: interest! as string },
				}),
			);
			x.data.observations.push(observation("unrelated"));
			const restricted = read();
			expect(restricted.context.observations.map((o) => o.ref)).toEqual([
				"unrelated",
			]);
			expect(restricted.context.knowledge).toEqual([]);
			expect(restricted.expired).toEqual([]);
			expect(restricted.journal.claims).toHaveLength(2);
		} finally {
			await x.close();
		}
	},
);

integration(
	"a revoked public check records its receipt but never commits the arriving evidence, even transiently",
	async () => {
		for (const afterLoss of [false, true]) {
			const x = await fixture(true);
			try {
				await x.record({ ...x.method, type: "public", publicRef: "entry" });
				const snapshots: string[] = [];
				const unwatch = x.f.store.onCommit(() =>
					snapshots.push(JSON.stringify(x.f.store.read(discoveryReceipts))),
				);
				const late = () => {
					x.enable(false);
					return {
						status: "complete" as const,
						receiptId: "owner-id",
						value: { kind: "boolean" as const, value: false },
						proof: "revoked evidence",
						observedAt: 10,
					};
				};
				const p: DiscoveryCheckPorts = {
					...x.ports,
					publicOwner: {
						permitted: () => true,
						async read() {
							if (afterLoss) throw Error("unknown");
							return late();
						},
						async lookup() {
							return late();
						},
						async cancel() {
							throw Error("not needed");
						},
					},
				};
				await createDiscoveryChecks(p).step();
				if (afterLoss) await createDiscoveryChecks(p).step();
				unwatch();
				expect(snapshots.length).toBeGreaterThan(0);
				expect(snapshots.some((s) => s.includes("revoked evidence"))).toBe(
					false,
				);
				expect(x.f.store.read(discoveryReceipts)[0]).toMatchObject({
					phase: "cancelled",
					receipt: "owner-id",
					result: null,
				});
				expect(x.f.store.read(discoveryJournal).claims).toEqual([]);
				expect(x.f.store.read((db) => pendingActions(db, PRINCIPAL))).toBe(0);
			} finally {
				await x.close();
			}
		}
	},
);

integration(
	"a public server echoing the operation id is not a locally completed read",
	async () => {
		const x = await fixture(true);
		try {
			await x.record({ ...x.method, type: "public", publicRef: "entry" });
			let cancellations = 0;
			const p: DiscoveryCheckPorts = {
				...x.ports,
				publicOwner: {
					permitted: () => true,
					async read({ operationId }) {
						return { status: "pending", receiptId: operationId };
					},
					async lookup() {
						return { status: "unknown" };
					},
					async cancel() {
						cancellations++;
						return false;
					},
				},
			};
			const worker = createDiscoveryChecks(p);
			await worker.step();
			x.enable(false);
			await worker.reconcile(new AbortController().signal, () => {});
			expect(cancellations).toBe(1);
			expect(x.f.store.read((db) => pendingActions(db, PRINCIPAL))).toBe(1);
			expect(x.f.store.read(discoveryReceipts)[0]?.phase).toBe("accepted");
		} finally {
			await x.close();
		}
	},
);
