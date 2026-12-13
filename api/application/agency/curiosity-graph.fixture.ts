import type { LlmPort } from "eumenes-agency";
import type { Interpretation } from "./curiosity-interpretation";
import type { Database } from "bun:sqlite";
import type {
	Claim,
	Graph,
	Inquiry,
	World,
	Target,
	Proposal,
} from "eumenes-curiosity/graph";
import { installCuriosityFixture } from "../../domains/dialogue/test/curiosity-receipts.fixture";
import { curiosityStorage } from "../../domains/dialogue";
import { migrations } from "../migrations";
import { createWorldQuery } from "../../domains/world";
import {
	addMessage,
	currentRef,
	NOW,
	openHarness,
	PURPOSE,
	SCOPE,
} from "../../domains/world/test/fixture";
import { relate } from "../../domains/world/test/query-fixture";
import { createIdleWatch } from "./registered-goals";
import { captureCuriosityWorld } from "./curiosity-world";
import { createGraphDrive, type GraphPorts } from "./curiosity-graph";
import type { CuriosityAvailability } from "./curiosity-input";

const access = { principal: SCOPE.principal, scopeKeys: [SCOPE.scopeKey] };
const ref = (id: string, version = "1") => ({ id, version });
export const room: Target = {
	subject: "venue",
	predicate: "available",
	kind: "boolean",
};
export const original: Target = {
	subject: "papers",
	predicate: "same_origin",
	kind: "boolean",
};
export const anchor: Target = {
	subject: "papers",
	predicate: "published",
	kind: "boolean",
};
const proof = (
	target: Target,
	value: boolean,
	source = ref("register"),
): Claim => ({
	target,
	value: { kind: "boolean", value },
	source,
	proof: source.id,
	observedAt: NOW,
	origin: "verified",
});
export async function graphFixture(
	mode: GraphPorts["mode"] = "active",
	material?: { draft: string; subject: string; llm: LlmPort },
) {
	const h = await openHarness({}, { migrations });
	const { store } = h;
	const ledger = await store.write(installCuriosityFixture);
	const state: CuriosityAvailability = {
		idleId: "first",
		enabled: true,
		stopped: false,
		conversations: "clear",
		work: "clear",
		resources: "free",
	};
	const progress = {
		reads: [] as Inquiry[],
		adopted: 0,
		inputs: 0,
		lookups: 0,
		cancelled: 0,
	};
	const controls = {
		granted: true,
		uncertain: false,
		focus: room,
		afterRead: undefined as
			undefined | ((signal: AbortSignal) => Promise<void>),
	};
	const limits = { maxCost: 4, maxDepth: 6, maxNodes: 64 };
	const facts: Claim[] = [];
	const proposals: Proposal[] = [];
	const interpretation = (db: Database): Interpretation | null =>
		JSON.parse(ledger.previous(db, "review") ?? "null");
	const published = { ...anchor, subject: material?.subject ?? anchor.subject };
	if (material) {
		controls.focus = published;
		facts.push(proof(published, true, ref("archive")));
	}
	const owner = (db: Database): Claim | undefined =>
		JSON.parse(ledger.previous(db, "owner") ?? "null");
	const previous = (db: Database): Graph | undefined =>
		curiosityStorage.previous(db, {
			principal: SCOPE.principal,
			scope: SCOPE.scopeKey,
		});
	const query = createWorldQuery({
		store,
		world: h.world,
		purpose: PURPOSE,
		now: () => NOW,
		resourceStates(db) {
			const claim = owner(db);
			return claim?.target.subject === room.subject &&
				claim.value.kind === "boolean"
				? [
						{
							entityId: room.subject,
							state: claim.value.value ? "available" : "unavailable",
						},
					]
				: [];
		},
	});
	const listeners = new Set<() => void>();
	const readInput = (db: Database) => {
		progress.inputs++;
		if (!controls.granted) return null;
		const evidence = owner(db);
		const interpreted = interpretation(db)?.proposal;
		const local: Omit<World, "scope" | "asOf" | "coverage"> = {
			revision: evidence?.source.version ?? "0",
			sources: [evidence?.source ?? ref("register"), ref("archive")],
			edges: [],
			claims: evidence ? [...facts, evidence] : facts,
			proposals: interpreted ? [...proposals, interpreted] : proposals,
			methods: [room, original].map((t) => ({
				...ref("lookup-" + t.predicate),
				scope: SCOPE.scopeKey,
				kind: "direct",
				subject: t.subject,
				predicate: t.predicate,
				output: t.kind,
				permitted: true,
				cost: 1,
				sourceId: "register",
			})),
		};
		const world = captureCuriosityWorld(
			query,
			db,
			access,
			SCOPE.scopeKey,
			local,
		);
		return world ? { input: { world }, limits } : null;
	};
	const ports: GraphPorts = {
		...ledger,
		store,
		mode,
		now: () => NOW,
		idle: createIdleWatch(undefined, () => NOW),
		maxDurationMs: material ? 90000 : 10000,
		...(material
			? {
					reasoning: {
						llm: material.llm,
						material: (db: Database) =>
							interpretation(db)
								? null
								: {
										anchor: published,
										source: ref("archive"),
										draft: material.draft,
									},
						record(db: Database, result: Interpretation) {
							ledger.save(db, "review", result);
						},
					},
				}
			: {}),
		inFlight: new Set(),
		availability: () => state,
		input: readInput,
		focus: (_, id) => (id === "ao" ? { entity: controls.focus.subject } : null),
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		permitted: () => controls.granted,
		async lookup() {
			progress.lookups++;
			return { status: "unknown" };
		},
		async read(c, signal) {
			progress.reads.push(c);
			if (controls.uncertain) throw new Error("receipt_unknown");
			if (controls.afterRead) await controls.afterRead(signal);
			if (signal.aborted) progress.cancelled++;
			signal.throwIfAborted();
			return {
				status: "complete",
				receiptId: "R-" + progress.reads.length,
				operationKey: c.operationKey,
				result: {
					status: "found",
					scope: c.scope,
					method: ref(c.method.id, c.method.version),
					operationKey: c.operationKey,
					claim: proof(c.target, c.target.subject === original.subject),
				},
			};
		},
		finish(db, req, id, p) {
			return ledger.finish(
				db,
				req,
				id,
				p.status === "proposed"
					? { ref: p.claim.source.id }
					: { reason: p.reason },
			);
		},
		accept(db, claim) {
			ledger.save(db, "owner", claim);
			progress.adopted++;
			return true;
		},
	};
	const drive = await createGraphDrive(ports);
	return {
		drive,
		progress,
		state,
		limits,
		controls,
		ports,
		h,
		proposals,
		facts,
		graph: () => store.readSnapshot(previous),
		review: () => store.readSnapshot(interpretation),
		world: () => store.readSnapshot((db) => readInput(db)?.input.world),
		notify() {
			for (const fn of listeners) fn();
		},
		async relations() {
			await addMessage(h, "archive-entry", "synthetic record", "assistant");
			const source = currentRef(h, "archive-entry");
			for (const id of ["meeting", "recording"])
				await relate(h, source, id, id, room.subject, "depends_on", {
					observedAt: NOW,
				});
		},
		compare(distinct: boolean) {
			controls.focus = original;
			facts.push(proof(anchor, true, ref("archive")));
			proposals.push({
				target: original,
				anchor,
				basis: [ref("archive")],
				alternatives: [
					{
						id: "common",
						prediction: { kind: "boolean", value: true },
						decision: "count once",
					},
					{
						id: "independent",
						prediction: { kind: "boolean", value: !distinct },
						decision: "count separately",
					},
				],
			});
		},
		async correct() {
			await store.write((db) =>
				ledger.save(db, "owner", proof(room, true, ref("register", "2"))),
			);
		},
		close: () => h.cleanup(),
	};
}
