import { openCuriosityFixture } from "../../domains/dialogue/test/curiosity-receipts.fixture";
import {
	createCuriosityHost,
	type CuriosityCandidate,
	type CuriosityHost,
	type CuriosityReceipt,
} from "./curiosity-host";
import type { CuriosityAvailability } from "./curiosity-input";
import { createIdleWatch } from "./registered-goals";

type Match = { operationKey: string; method: { id: string; version: string } };
type Proposal =
	{ status: "proposed"; ref: string } | { status: "rejected"; reason: string };
type Ports = CuriosityHost<
	{ snapshot: { version: string } },
	CuriosityCandidate,
	Match,
	Proposal
>;

// Script the *boundary*, never the discovery algorithm. These tests measure
// host decisions only and cannot count as acceptance of a tarball.
export function curiosityFixture() {
	const db = openCuriosityFixture();
	const availability: CuriosityAvailability = {
		idleId: "window-1",
		enabled: true,
		stopped: false,
		conversations: "clear",
		work: "clear",
		resources: "free",
	};
	const context = {
		principal: "person",
		scope: "scope",
		target: "trace",
		trace: "run",
		clock: "monotonic",
		unit: "ms",
		condition: "lab",
	};
	const candidate: CuriosityCandidate = {
		origin: "curiosity",
		questionId: "question",
		inputVersion: "v1",
		operationKey: "op-1",
		check: { context: { ...context } },
		method: {
			id: "mock",
			version: "v1",
			cost: 1,
			source: { id: "ref", version: "v1" },
		},
	};
	const limits = { maxCost: 2, maxNodes: 10, maxDepth: 1 };
	const state = {
		now: 1000,
		revision: "1",
		permitted: true,
		foreground: false,
		snapshots: 0,
		evaluations: 0,
		resolutions: 0,
		reads: 0,
		lookups: 0,
		owner: new Map<string, CuriosityReceipt<Match>>(),
	};
	let activity: () => void = () => {};
	let speech: () => void = () => {};
	const now = () => state.now;
	const idle = createIdleWatch(
		{
			foregroundBusy: () => state.foreground,
			onActivity(listener) {
				activity = listener;
				return () => {};
			},
		},
		now,
		(listener) => {
			speech = listener;
			return () => {};
		},
	);
	function ports() {
		const replay: Ports = {
			mode: "replay",
			store: db.store,
			idle,
			now,
			maxDurationMs: 500,
			availability: () => availability,
			capture() {
				state.snapshots++;
				return {
					context: { ...context },
					revision: state.revision,
					limits: { ...limits },
					current: { snapshot: { version: state.revision } },
				};
			},
			engine: {
				evaluate() {
					state.evaluations++;
					return { status: "candidate", candidate: structuredClone(candidate) };
				},
				resolve() {
					state.resolutions++;
					return { status: "proposed", ref: "verified-ref" };
				},
			},
			permitted: (_db, c) =>
				state.permitted && c.method.id === "mock" && c.method.version === "v1",
			inFlight: db.inFlight,
			withinBudget: db.withinBudget,
			reserve: db.reserve,
			remember: db.remember,
			discard: db.discard,
			finish: (tx, req, id, p) => db.finish(tx, req, id, p),
			async lookup(key) {
				state.lookups++;
				return state.owner.get(key) ?? { status: "absent" };
			},
			async read({ operationKey, method }, signal) {
				signal.throwIfAborted();
				const known = state.owner.get(operationKey);
				if (known) return known;
				state.reads++;
				const receipt = {
					operationKey,
					receiptId: "receipt-" + operationKey,
					status: "complete" as const,
					result: {
						operationKey,
						method: { id: method.id, version: method.version },
					},
				};
				state.owner.set(operationKey, receipt);
				return receipt;
			},
		};
		return replay;
	}
	return {
		db,
		context,
		state,
		candidate,
		availability,
		limits,
		ports,
		setBusy(busy: boolean) {
			state.foreground = busy;
			activity();
		},
		speech() {
			speech();
		},
		host() {
			return createCuriosityHost(ports());
		},
		close: db.close,
	};
}

export async function withCuriosity(
	run: (f: ReturnType<typeof curiosityFixture>) => Promise<void>,
) {
	const f = curiosityFixture();
	try {
		await run(f);
	} finally {
		await f.close();
	}
}
