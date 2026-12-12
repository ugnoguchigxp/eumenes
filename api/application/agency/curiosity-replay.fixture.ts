import { createHash } from "node:crypto";
import type { Database } from "bun:sqlite";
import { openCuriosityFixture } from "../../domains/dialogue/test/curiosity-receipts.fixture";
import {
	type CuriosityCandidate,
	type CuriosityHost,
	type CuriosityReceipt,
} from "./curiosity-host";
import { createIdleWatch } from "./registered-goals";

// The installed declarations are independently compiled in the isolated
// consumer. These projections describe only what this host test reads.
type Point = { event: string; ordinal?: number };
export type Candidate = CuriosityCandidate & {
	check: { point: Point };
	reasons: string[];
	evidence: Ref[];
};
type Attempt = { operationKey: string; reason: string; sourceKey?: string };
type Ref = { id: string; version: string };
type State = {
	context: typeof context;
	reports: { id: string; dependsOn: string[]; evidence: Ref[] }[];
	attempts: Attempt[];
	open?: Candidate;
	values: {
		id: string;
		intervalId: string;
		part: string;
		value: number;
		fraction?: number;
		evidence: Ref[];
		estimated: boolean;
	}[];
	blocked: string[];
};
type Evaluation = {
	state: State;
	inspected: number;
	recomputed: string[];
	invalidated: { questions: string[]; values: string[]; reports: string[] };
} & (
	| { status: "candidate"; candidate: Candidate }
	| { status: "none" | "deferred"; reason: string }
);
type Observation = ReturnType<typeof observation>;
type Result = {
	operationKey: string;
	method: { id: string; version: string };
} & (
	| { status: "found"; observation: Observation }
	| {
			status: "failed";
			reason: "unavailable" | "unmeasured" | "expired" | "contradiction";
	  }
);
type Proposal =
	| { status: "proposed"; observation: Observation; next: Evaluation }
	| { status: "rejected"; reason: string; attempt: Attempt };
type Current = {
	snapshot: ReturnType<typeof snapshot>;
	previous?: State;
	changes?: { changed?: string[]; forgotten?: string[]; revoked?: string[] };
};
export type Engine = {
	evaluate(input: Current & { limits: typeof limits }): Evaluation;
	resolve(input: {
		candidate: Candidate;
		current: Current;
		result: Result;
		limits: typeof limits;
	}): Proposal;
};

export const context = {
	principal: "fixture",
	scope: "device",
	target: "playback",
	condition: "lab",
	trace: "trace-10",
	clock: "monotonic",
	unit: "ms",
};
export const limits = { maxDepth: 1, maxCost: 1, maxNodes: 16 };
export const ref = (id: string, version = "1") => ({ id, version });
export const arrival = { event: "host_arrival", ordinal: 0 };
const ready = { event: "text_final" },
	play = { event: "playback_start" };
export function observation(
	point: Point,
	value: number,
	source = ref(point.event),
) {
	return {
		context: { ...context },
		point,
		source,
		observedAt: 30,
		proof: "fixture",
		origin: "measured",
		value,
	};
}
export function snapshot(mode: "A" | "B" | "C" = "C") {
	const comparison = {
		purpose: "latency",
		condition: context.condition,
		metric: "duration",
		baseline: 1900,
		direction: "min",
	};
	const observations = [
		observation({ event: "speech_end" }, 0),
		observation({ event: "asr" }, 250),
		observation({ event: "token" }, 650),
		observation(ready, 900),
		observation(play, 1900),
	];
	const interval = (id: string, start: Point, split: Point, end: Point) => ({
		...ref(id),
		purpose: comparison.purpose,
		start,
		split,
		end,
		impact: 1,
		updates: [id],
		instrumented: true,
	});
	const trials =
		mode === "A"
			? []
			: [1900, 1920, 1910].map((result, i) => ({
					...comparison,
					result,
					operationId: "setting-" + i,
					hypothesisId: "generation",
					source: ref("trial-" + i),
					evidence: [] as Ref[],
					counterevidence: [] as Ref[],
				}));
	const direct = {
		...ref("trace"),
		kind: "direct",
		capability: "exact_lookup",
		unit: "ms",
		scope: context.scope,
		cost: 1,
		input: "trace_and_ordinal",
		output: "number",
		permitted: true,
		sourceId: "events",
		events: ["send", "browser", ...(mode === "C" ? [] : [arrival.event])],
	};
	const reused = {
		...direct,
		...ref("matcher"),
		kind: "reuse",
		events: [arrival.event],
		asset: {
			originalUse: "deduplication",
			rejectedBecause: "not all messages were recorded",
			limitation: "incomplete_history",
			verification: ref("lookup-proof"),
			verifiedVersion: "1",
		},
	};
	return {
		context: { ...context },
		contractVersion: 1,
		asOf: 100,
		coverage: "complete",
		comparison,
		observations,
		sources: [
			...observations.map((o) => o.source),
			...trials.map((t) => t.source),
			ref("events"),
			ref("lookup-proof"),
		],
		roots: ["parent"],
		definitions: [
			{
				...interval("parent", ready, arrival, play),
				before: "first",
				after: "second",
			},
			interval("first", ready, { event: "send" }, arrival),
			interval("second", arrival, { event: "browser" }, play),
		],
		hypotheses: [
			{
				id: "generation",
				intervalId: "parent",
				longer: "before",
				decision: "inspect generation",
			},
			{
				id: "delivery",
				intervalId: "parent",
				longer: "after",
				decision: "inspect delivery",
			},
		],
		trials,
		methods: mode === "C" ? [direct, reused] : [direct],
	};
}

export function candidate(result: Evaluation) {
	if (result.status !== "candidate")
		throw new Error("expected candidate: " + result.reason);
	return result.candidate;
}

type Saved = { state: State; observations: Observation[] };
function empty(scope: typeof context): Saved {
	return {
		state: {
			context: scope,
			blocked: [],
			attempts: [],
			values: [],
			reports: [],
		},
		observations: [],
	};
}

// Forgetting is a host responsibility even without an engine. Remove only
// dependencies of revoked sources, including indirect, cyclic report links.
function withhold(saved: Saved, ids: string[]) {
	const state = saved.state;
	const blocked = new Set([...state.blocked, ...ids]);
	state.blocked = [...blocked].sort();
	const removed = new Set<string>();
	const lost = (refs: Ref[]) => refs.some((r) => blocked.has(r.id));
	saved.observations = saved.observations.filter(
		(o) => !blocked.has(o.source.id),
	);
	state.values = state.values.filter((v) => {
		if (!lost(v.evidence)) return true;
		removed.add(v.id);
		return false;
	});
	if (state.open && lost(state.open.evidence)) {
		removed.add(state.open.questionId);
		delete state.open;
	}
	const dependent = new Map<string, string[]>();
	for (const report of state.reports) {
		if (lost(report.evidence)) removed.add(report.id);
		for (const parent of report.dependsOn) {
			const children = dependent.get(parent) ?? [];
			children.push(report.id);
			dependent.set(parent, children);
		}
	}
	for (const id of removed) {
		for (const child of dependent.get(id) ?? []) removed.add(child);
	}
	state.reports = state.reports.filter((r) => !removed.has(r.id));
}

// Only synthetic inputs and the temporary dialogue writer are connected.
// Reopening uses both the adopted observations and the library checkpoint.
export function openReplay(engine: Engine, value: number) {
	const db = openCuriosityFixture();
	const s = snapshot();
	const now = () => s.asOf;
	const owner = new Map<string, CuriosityReceipt<Result>>();
	const progress = { reads: 0, enabled: true, idleId: "idle" };
	const budget = { ...limits };
	const scope = () => JSON.stringify(s.context);
	function saved(tx: Database): Saved {
		const row = db.previous(tx, scope());
		return row ? JSON.parse(row) : empty(s.context);
	}
	function available(tx: Database) {
		const row = saved(tx);
		row.observations = row.observations.filter(
			(o) =>
				!row.state.blocked.includes(o.source.id) &&
				s.sources.some(
					(r) => r.id === o.source.id && r.version === o.source.version,
				),
		);
		return row;
	}
	function current(tx: Database): Current {
		const row = available(tx);
		const allowed = (r: Ref) => !row.state.blocked.includes(r.id);
		return {
			snapshot: {
				...s,
				sources: s.sources.filter(allowed),
				observations: [
					...s.observations.filter((o) => allowed(o.source)),
					...row.observations,
				],
			},
			previous: row.state,
		};
	}
	const ports = {
		mode: "replay",
		engine,
		get store() {
			return db.store;
		},
		idle: createIdleWatch(undefined, now),
		now,
		maxDurationMs: 100,
		availability: () => ({
			enabled: progress.enabled,
			stopped: false,
			idleId: progress.idleId,
			resources: "free",
			work: "clear",
			conversations: "clear",
		}),
		capture(tx) {
			const input = current(tx);
			return {
				context: { ...s.context },
				current: input,
				limits: { ...budget },
				revision: createHash("sha256")
					.update(JSON.stringify(input))
					.digest("hex"),
			};
		},
		permitted: (_tx, c) =>
			s.sources.some(
				(r) =>
					r.id === c.method.source.id && r.version === c.method.source.version,
			) &&
			s.methods.some(
				(m) =>
					m.permitted &&
					m.id === c.method.id &&
					m.version === c.method.version &&
					m.scope === s.context.scope &&
					m.cost === c.method.cost &&
					m.sourceId === c.method.source.id,
			),
		inFlight: db.inFlight,
		withinBudget: db.withinBudget,
		reserve: db.reserve,
		remember: db.remember,
		discard: db.discard,
		lookup: async (key) => owner.get(key) ?? { status: "absent" },
		async read(c, signal) {
			signal.throwIfAborted();
			const known = owner.get(c.operationKey);
			if (known) return known;
			progress.reads++;
			if (c.check.point.event !== arrival.event || c.check.point.ordinal !== 0)
				throw new Error("no matching event");
			const receipt: CuriosityReceipt<Result> = {
				status: "complete",
				receiptId: "receipt-" + progress.reads,
				operationKey: c.operationKey,
				result: {
					status: "found",
					operationKey: c.operationKey,
					method: ref(c.method.id, c.method.version),
					observation: observation(arrival, value, { ...c.method.source }),
				},
			};
			owner.set(c.operationKey, receipt);
			return receipt;
		},
		finish(tx, request, id, proposal) {
			const row = available(tx);
			if (proposal.status === "proposed") {
				row.state = proposal.next.state;
				row.observations.push(proposal.observation);
			} else {
				const { attempt } = proposal;
				if (
					attempt.operationKey !== request.operationKey ||
					attempt.reason !== proposal.reason
				)
					throw new Error("invalid rejection");
				row.state.attempts.push(attempt);
				if (row.state.open?.operationKey === request.operationKey)
					delete row.state.open;
			}
			const ok = db.finish(
				tx,
				request,
				id,
				proposal.status === "proposed"
					? { ref: proposal.observation.source.id }
					: { reason: proposal.reason },
			);
			if (ok) db.save(tx, scope(), row);
			return ok;
		},
	} satisfies CuriosityHost<Current, Candidate, Result, Proposal>;
	return {
		db,
		s,
		ports,
		progress,
		budget,
		checkpoint: () => db.store.readSnapshot(saved),
		seedReports: (reports: State["reports"]) =>
			db.store.write((tx) => {
				const row = saved(tx);
				row.state.reports = reports;
				db.save(tx, scope(), row);
			}),
		refresh: async (changes?: Current["changes"]) => {
			const ids = [...(changes?.forgotten ?? []), ...(changes?.revoked ?? [])];
			if ((!progress.enabled || !ports.engine) && !ids.length) return null;
			return db.store.write((tx) => {
				if (!progress.enabled || !ports.engine) {
					if (ids.length) {
						const row = saved(tx);
						withhold(row, ids);
						db.save(tx, scope(), row);
					}
					return null;
				}
				const row = available(tx);
				const next = ports.engine.evaluate({
					...current(tx),
					changes,
					limits: budget,
				});
				row.state = next.state;
				row.observations = row.observations.filter(
					(o) => !next.state.blocked.includes(o.source.id),
				);
				db.save(tx, scope(), row);
				return next;
			});
		},
	};
}
