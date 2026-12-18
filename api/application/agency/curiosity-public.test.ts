import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { checkedDiscovery } from "eumenes-agency/agenda";
import {
	fixture,
	NOTE_TEXT,
} from "../../domains/web-note/test/web-note.fixture";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import {
	createAgencyStatePort,
	discoveryReceipts,
	discoveryJournal,
	forgetDiscoveryInTransaction,
	curiosityStorage,
	discoveryScope,
} from "../../domains/dialogue";
import { pendingActions } from "../../domains/goals";
import { PRINCIPAL } from "../../domains/memory/contracts";
import { waitFor } from "../../infrastructure/wait-for";
import { createIdleWatch } from "./registered-goals";
import { readKnowledge, rememberDiscovery } from "./curiosity-knowledge";
import { discovery, flags, observation } from "./curiosity-knowledge.fixture";
import {
	createDiscoveryChecks,
	type DiscoveryCheckPorts,
} from "./curiosity-checks";
import { approvedPublicMethods, publicNoteOwner } from "./curiosity-public";
import type { Materials } from "./curiosity-material";
const integration = test.skipIf(
	!existsSync(
		join(
			import.meta.dir,
			"../../../node_modules/eumenes-curiosity/dist/graph/index.js",
		),
	),
);
integration(
	"an approved public question survives lost acknowledgment through the real queue and one cited note, without private words or automatic speech",
	() => exercisePublicNotes(false),
);
integration(
	"forgetting before a lost acknowledgment is reconciled erases and fences the pending web note",
	() => exercisePublicNotes(true),
);
async function exercisePublicNotes(forgetPending: boolean) {
	const at = Date.UTC(2026, 10, 11);
	let authorized = true;
	const turns: string[] = [];
	const f = await fixture({
		at,
		publicResearch: {
			entriesInTransaction: () => [
				{
					publicRef: "approved:sun",
					version: "1",
					observation: "private-observation",
					title: "日の出",
					request: "七里ヶ浜の公開された日の出時刻",
					cost: 2,
					durationMs: 60_000,
					validUntil: at + 80_000,
					toolchainRevisionId: "toolchain:web.note@7",
					bindingRevisionId: "binding:web.note@3",
				},
			],
			authorizeInTransaction: () => authorized,
			async turn(call) {
				turns.push(call.prompt);
				return { text: NOTE_TEXT, searches: 1, usage: null };
			},
		},
	});
	const { store, service, now } = f;
	try {
		const engine = await import("eumenes-curiosity/graph");
		const port = service.discovery;
		const base = (): Materials => ({
			observations: [
				{
					...observation("private-observation", "private-origin", at - 1),
					text: "private words",
				},
			],
			methods: [],
			nextAt: null,
		});
		const owner = publicNoteOwner(store, port);
		let sent = 0;
		const deps: DiscoveryCheckPorts = {
			store,
			engine,
			idle: createIdleWatch(undefined, now),
			now,
			availability: () => ({
				idleId: "idle",
				enabled: true,
				stopped: false,
				conversations: "clear",
				work: "clear",
				resources: "free",
			}),
			limits: () => ({
				dailyLimit: 2,
				timeZone: "Asia/Tokyo",
				dailyCostLimit: 2,
				runCostLimit: 2,
				maxConcurrent: 1,
				durationMs: 90_000,
			}),
			allowed: () => true,
			inFlight: new Set(),
			knowledge: (db) =>
				readKnowledge(
					db,
					engine,
					approvedPublicMethods(db, port, base()),
					now(),
					{ ...flags, external: true, share: false },
				),
			publicOwner: {
				...owner,
				async read(...args) {
					sent++;
					await owner.read(...args);
					throw Error("lost acceptance");
				},
			},
		};
		await store.write((db) => {
			const state = deps.knowledge(db)!;
			expect(state.context.methods).toHaveLength(1);
			const m = state.methods[0]!;
			const plan = discovery("private-observation", m.target);
			plan.question!.methodRefs = [m.ref];
			plan.interest = null;
			const checked = checkedDiscovery(state.context, plan)!;
			rememberDiscovery(db, engine, state, checked, at, false);
		});
		await createDiscoveryChecks(deps).step();
		expect(sent).toBe(1);
		const row = store.read(discoveryReceipts)[0]!;
		expect(row).toMatchObject({ phase: "sent", receipt: null });
		expect(store.read((db) => pendingActions(db, PRINCIPAL))).toBe(1);
		const saved = await owner.lookup(
			row.operation,
			new AbortController().signal,
		);
		expect(saved.status).toBe("pending");
		if (!("receiptId" in saved)) throw Error("missing receipt");
		if (forgetPending) {
			const control = createAgencyStatePort({
				now,
				cancelDiscoveryNote: port.cancelInTransaction,
			});
			expect(f.state(saved.receiptId)).not.toBeNull();
			await store.write((db) =>
				control.forgetInTransaction(db, {
					messageIds: ["message-private-observation"],
					itemIds: [],
				}),
			);
			expect(f.state(saved.receiptId)).toBeNull();
			expect(store.read(discoveryJournal).questions).toHaveLength(0);
			expect(
				store.readSnapshot((db) => port.lookupInTransaction(db, row.operation)),
			).toMatchObject({ status: "complete", note: null });
			await createDiscoveryChecks(deps).reconcile(
				new AbortController().signal,
				() => {},
			);
			expect(store.read(discoveryReceipts)).toMatchObject([
				{ phase: "cancelled", result: null },
			]);
			expect(store.read((db) => pendingActions(db, PRINCIPAL))).toBe(0);
			expect(turns).toHaveLength(0);
			expect(sent).toBe(1);
			return;
		}
		f.run();
		await waitFor(
			() =>
				store.readSnapshot(
					(db) => port.lookupInTransaction(db, row.operation)?.status,
				) === "complete",
		);
		expect(await createDiscoveryChecks(deps).step()).toMatchObject({
			status: "adopted",
		});
		expect(turns).toHaveLength(1);
		expect(turns[0]).not.toContain("private");
		const journal = store.read(discoveryJournal);
		expect(journal.claims).toHaveLength(1);
		expect(journal.claims[0]).toMatchObject({
			value: {
				kind: "string",
				value: "2026年11月12日の日の出は6時12分ごろ。",
			},
			target: {
				subject: "private-observation",
				predicate: "出典付き公開調査メモに記載された要約",
			},
		});
		expect(store.read((db) => pendingActions(db, PRINCIPAL))).toBe(0);
		expect(store.read(discoveryReceipts)).toMatchObject([{ phase: "done" }]);
		await createDiscoveryChecks(deps).step();
		expect(sent).toBe(1);
		expect(f.calls).toHaveLength(0);
		expect(f.notices).toHaveLength(0);
		// An accepted note remains citable beyond the execution window,
		// but never beyond the source's permission.
		f.advance(61_000);
		const snapshot = () => store.readSnapshot((db) => deps.knowledge(db)!);
		expect(
			snapshot().observations.find((o) => o.origin === "check"),
		).toMatchObject({
			citations: [
				"https://www.jma.go.jp/sunrise",
				"https://example.com/almanac",
			],
		});
		expect(JSON.stringify(snapshot().context)).toContain("6時12分");
		const question = journal.questions[0]!.id;
		expect(snapshot().graph.nodes.find((n) => n.id === question)).toMatchObject(
			{
				status: "settled",
				answers: [journal.claims[0]!.value],
			},
		);
		authorized = false;
		expect(JSON.stringify(snapshot().context)).not.toContain("6時12分");
		expect(snapshot().observations.some((o) => o.origin === "check")).toBe(
			false,
		);
		const withdrawn = snapshot().graph.nodes;
		expect(withdrawn.find((n) => n.id === question)).toMatchObject({
			status: "open",
			answers: [],
			evidence: [],
		});
		expect(
			withdrawn.find(
				(n) =>
					n.target.subject === "private-observation" &&
					n.target.predicate === "記録が存在する",
			),
		).toMatchObject({
			status: "settled",
			answers: [{ kind: "boolean", value: true }],
		});
		expect(JSON.stringify(withdrawn)).not.toContain("6時12分");
		expect(snapshot().expired).toHaveLength(1);
		await store.write((db) =>
			expect(
				forgetDiscoveryInTransaction(
					db,
					new Set(deps.knowledge(db)!.expired),
					undefined,
					owner.retireInTransaction,
				),
			).toBe(true),
		);
		expect(f.state(saved.receiptId)).toBeNull();
		authorized = true;
		expect(
			store.readSnapshot((db) => port.lookupInTransaction(db, row.operation)),
		).toMatchObject({
			status: "complete",
			note: null,
		});
		expect(snapshot().expired).toEqual([]);
		expect(snapshot().graph.nodes.find((n) => n.id === question)?.status).toBe(
			"open",
		);
		expect(store.read(discoveryJournal).claims).toEqual([]);
		expect(
			store.read((db) => curiosityStorage.previous(db, discoveryScope())),
		).toBeUndefined();
		await f.queue.close(100);
		f.service.close();
		await store.close();
		const reopened = openStore(join(f.dir, "db"), migrations);
		try {
			const state = reopened.readSnapshot((db) =>
				readKnowledge(db, engine, base(), now(), {
					...flags,
					external: false,
					share: false,
				})!,
			);
			expect(JSON.stringify(state.graph)).not.toContain("6時12分");
			expect(state.graph.nodes.find((n) => n.id === question)?.status).toBe(
				"open",
			);
			expect(reopened.read(discoveryReceipts)).toMatchObject([
				{ phase: "done", result: null },
			]);
		} finally {
			await reopened.close();
		}
		expect(turns).toHaveLength(1);
	} finally {
		await f.close();
	}
}
