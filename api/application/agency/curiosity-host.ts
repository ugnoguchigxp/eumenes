import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { createIdleWatch } from "./registered-goals";
import { curiosityHold, type CuriosityAvailability } from "./curiosity-input";

// The host needs only the identity and cost of a proposal. The package owns
// question discovery, interpretation of its evidence and resolution.
type Ref = { id: string; version: string };
const contextFields = [
	"principal",
	"scope",
	"target",
	"trace",
	"clock",
	"unit",
	"condition",
] as const;
type Context = Record<(typeof contextFields)[number], string>;
function matches(actual: Context, expected: Context) {
	return contextFields.every(
		(key) =>
			typeof actual[key] === "string" &&
			actual[key].length > 0 &&
			actual[key] === expected[key],
	);
}

function validCandidate(candidate: CuriosityCandidate, context: Context) {
	const { method } = candidate;
	return (
		candidate.origin === "curiosity" &&
		[
			candidate.operationKey,
			candidate.inputVersion,
			candidate.questionId,
			method.id,
			method.version,
			method.source.id,
			method.source.version,
		].every((id) => typeof id === "string" && id.trim().length > 0) &&
		Number.isFinite(method.cost) &&
		method.cost >= 0 &&
		matches(candidate.check.context, context)
	);
}
export type CuriosityCandidate = {
	origin: "curiosity";
	questionId: string;
	inputVersion: string;
	operationKey: string;
	check: { context: Context };
	method: Ref & { cost: number; source: Ref };
};
type Limits = { maxCost: number; maxNodes: number; maxDepth: number };
type Evaluation<C> =
	| { status: "candidate"; candidate: C }
	| { status: "none" | "deferred"; reason: string };
type Resolution =
	{ status: "proposed" } | { status: "rejected"; reason: string };
type Result = { operationKey: string; method: Ref };

export type CuriosityReceipt<R> = {
	operationKey: string;
	receiptId: string;
} & ({ status: "pending" } | { status: "complete"; result: R });

export type CuriosityReservation = {
	operationKey: string;
	questionId: string;
	inputVersion: string;
	sourceId: string;
	principal: string;
	idleId: string;
	binding: string;
	cost: number;
};

type Claim =
	| { status: "reserved" | "recover"; receiptId: string | null }
	| { status: "blocked"; reason: string };

type Replay<C, R, P> = {
	mode: "replay" | "active";
	// All writes are serialized by the same store. reserve also guards
	// the idle interval across different keys. finish must consume a receipt once.
	// Shared by the hosts of one owner. An in-progress send can still look
	// absent to lookup. It must settle before a recovery is allowed.
	inFlight: Set<string>;
	reserve(db: Database, request: CuriosityReservation, budget: number): Claim;
	withinBudget(
		db: Database,
		request: CuriosityReservation,
		budget: number,
	): boolean;
	discard(db: Database, request: CuriosityReservation, unsent?: boolean): void;
	remember(
		db: Database,
		request: CuriosityReservation,
		receiptId: string,
	): boolean;
	finish(
		db: Database,
		request: CuriosityReservation,
		receiptId: string,
		proposal: P,
	): boolean;
	// The host supplies a read-only, idempotent owner. No fallback
	// to dialogue research, user tickets, external services or goal registration.
	lookup(
		key: string,
		signal: AbortSignal,
	): Promise<CuriosityReceipt<R> | { status: "unknown" | "absent" }>;
	read(candidate: C, signal: AbortSignal): Promise<CuriosityReceipt<R>>;
	permitted(db: Database, candidate: C): boolean;
};

export type CuriosityHost<
	I,
	C extends CuriosityCandidate,
	R extends Result,
	P extends Resolution,
> = {
	store: Pick<SqliteStore, "readSnapshot" | "write">;
	idle: Pick<
		ReturnType<typeof createIdleWatch>,
		"generation" | "until" | "duringTurn"
	>;
	availability(db: Database): CuriosityAvailability | null;
	// A new revision is required on invalidation, including revoke/regrant.
	capture(
		db: Database,
	): { context: Context; revision: string; current: I; limits: Limits } | null;
	now(): number;
	maxDurationMs: number;
	engine?: {
		evaluate(input: I & { limits: Limits }): Evaluation<C>;
		resolve(input: { candidate: C; current: I; result: R; limits: Limits }): P;
	};
} & ({ mode: "observe" | "off" } | Replay<C, R, P>);

const held = (reason: string) => ({ status: "held" as const, reason });

function binding(
	candidate: CuriosityCandidate,
	revision: string,
	generation: number,
) {
	const {
		check: { context },
		method,
	} = candidate;
	return JSON.stringify([
		...contextFields.map((key) => context[key]),
		generation,
		revision,
		candidate.questionId,
		candidate.inputVersion,
		method.id,
		method.version,
		method.source.id,
		method.source.version,
		method.cost,
	]);
}

// Scheduling and package loading belong to the caller. One call can inspect or dispatch at most one probe.
export function createCuriosityHost<
	I,
	C extends CuriosityCandidate,
	R extends Result,
	P extends Resolution,
>(ports?: CuriosityHost<I, C, R, P>) {
	let running: AbortController | undefined;
	let closed = false;
	async function step() {
		if (closed || !ports || ports.mode === "off" || !ports.engine)
			return { status: "disabled" as const };
		if (running) return held("in_flight");
		const {
			idle,
			store,
			engine,
			now,
			maxDurationMs,
			availability,
			capture: readInput,
		} = ports;
		const controller = new AbortController();
		let turnSignal = controller.signal;
		let reservation: CuriosityReservation | undefined;
		let unsent = false;
		let activeKey: string | undefined;
		running = controller;
		try {
			if (idle.until() !== null) return held("foreground");
			const generation = idle.generation();
			const deadline = now() + maxDurationMs;
			if (
				!Number.isFinite(deadline) ||
				!Number.isFinite(maxDurationMs) ||
				maxDurationMs <= 0
			)
				return held("limit");
			return await idle.duringTurn(controller.signal, async (signal) => {
				turnSignal = signal;
				const stale = () =>
					signal.aborted ||
					generation !== idle.generation() ||
					idle.until() !== null ||
					!(now() < deadline);
				function capture(db: Database) {
					if (stale()) return held("interrupted");
					const available = availability(db);
					const reason = curiosityHold(available);
					if (!available || reason !== null) return held(reason || "unknown");
					const input = readInput(db);
					if (typeof input?.revision !== "string" || !input.revision)
						return held("unavailable");
					const { maxNodes, maxDepth, maxCost } = input.limits;
					if (!(
						Number.isSafeInteger(maxNodes) &&
						maxNodes > 0 &&
						Number.isSafeInteger(maxDepth) &&
						maxDepth >= 0 &&
						Number.isFinite(maxCost) &&
						maxCost >= 0
					))
						return held("limit");
					if (stale()) return held("interrupted");
					return {
						status: "ready" as const,
						...input,
						idleId: available.idleId,
					};
				}
				const initial = store.readSnapshot(capture);
				if (initial.status === "held") return initial;
				const evaluation = engine.evaluate({
					...initial.current,
					limits: initial.limits,
				});
				if (stale()) return held("interrupted");
				if (evaluation.status !== "candidate")
					return (evaluation.status === "none" ||
						evaluation.status === "deferred") &&
						evaluation.reason
						? evaluation
						: held("mismatch");
				const { candidate } = evaluation;
				const {
					method,
					check: { context },
					operationKey,
				} = candidate;
				if (!validCandidate(candidate, initial.context))
					return held("mismatch");
				if (method.cost > initial.limits.maxCost) return held("budget");
				if (ports.mode !== "replay" && ports.mode !== "active")
					return evaluation;
				const replay = ports;
				if (replay.inFlight.has(operationKey)) return held("in_flight");
				replay.inFlight.add(operationKey);
				activeKey = operationKey;
				const { idleId, revision } = initial;
				const request = {
					operationKey,
					questionId: candidate.questionId,
					inputVersion: candidate.inputVersion,
					sourceId: method.source.id,
					principal: context.principal,
					idleId: initial.idleId,
					binding: binding(candidate, initial.revision, generation),
					cost: method.cost,
				};
				function check(db: Database) {
					const fresh = capture(db);
					if (fresh.status === "held") return fresh;
					if (
						fresh.idleId !== idleId ||
						fresh.revision !== revision ||
						!matches(fresh.context, context) ||
						binding(candidate, revision, generation) !== request.binding ||
						candidate.operationKey !== operationKey ||
						replay.permitted(db, candidate) !== true
					)
						return held("stale");
					if (
						method.cost > fresh.limits.maxCost ||
						(reservation &&
							!replay.withinBudget(db, request, fresh.limits.maxCost))
					)
						return held("budget");
					if (stale()) return held("interrupted");
					return fresh;
				}
				const claim = await store.write((db) => {
					const ready = check(db);
					return ready.status === "held"
						? ready
						: replay.reserve(db, request, ready.limits.maxCost);
				});
				if (claim.status === "held" || claim.status === "blocked")
					return held(claim.reason);
				reservation = request;
				unsent = claim.status === "reserved";
				let receipt: CuriosityReceipt<R> | undefined;
				if (claim.status === "recover") {
					const ready = store.readSnapshot(check);
					if (ready.status === "held") return ready;
					const found = await replay
						.lookup(operationKey, signal)
						.catch(() => ({ status: "unknown" as const }));
					if (found.status === "complete" || found.status === "pending")
						receipt = found;
					else if (found.status !== "absent" || claim.receiptId !== null)
						return held("receipt_unknown");
					else unsent = true;
				}
				if (!receipt) {
					const ready = store.readSnapshot(check);
					if (ready.status === "held") {
						await store.write((db) => replay.discard(db, request, unsent));
						return ready;
					}
					unsent = false;
					receipt = await replay.read(candidate, signal);
				}
				const { receiptId } = receipt;
				if (
					typeof receiptId !== "string" ||
					!receiptId ||
					(receipt.status !== "pending" && receipt.status !== "complete") ||
					receipt.operationKey !== operationKey ||
					(claim.receiptId !== null && claim.receiptId !== receiptId)
				)
					return held("receipt_unknown");
				const saved = await store.write((db) => {
					if (!replay.remember(db, request, receiptId))
						throw new Error("receipt_not_saved");
					const ready = check(db);
					if (ready.status === "held") {
						replay.discard(db, request);
						return ready;
					}
					return null;
				});
				if (saved) return saved;
				if (receipt.status === "pending") return held("pending");
				const { result } = receipt;
				if (
					result.operationKey !== operationKey ||
					result.method.id !== method.id ||
					result.method.version !== method.version
				)
					return held("mismatch");
				return store.write((db) => {
					const fresh = check(db);
					if (fresh.status === "held") {
						replay.discard(db, request);
						return fresh;
					}
					const proposal = engine.resolve({
						candidate,
						current: fresh.current,
						result,
						limits: fresh.limits,
					});
					if (stale()) {
						replay.discard(db, request);
						return held("interrupted");
					}
					if (
						proposal.status !== "proposed" &&
						(proposal.status !== "rejected" || !proposal.reason)
					)
						return held("mismatch");
					// Returning a held value after a failed write would commit
					// partial state. Abort the transaction before it can publish.
					if (!replay.finish(db, request, receiptId, proposal) || stale())
						throw new Error("adoption_not_committed");
					return proposal.status === "proposed"
						? { status: "adopted" as const, proposal }
						: { status: "rejected" as const, reason: proposal.reason };
				});
			});
		} catch {
			// A failed read may have reached its owner. Never issue a second
			// operation from the catch path or expose provider errors to a conversation.
			if (controller.signal.aborted || turnSignal.aborted) {
				const request = reservation;
				if (request && (ports.mode === "replay" || ports.mode === "active")) {
					await store
						.write((db) => ports.discard(db, request, unsent))
						.catch(() => {});
				}
				return held("interrupted");
			}
			return held("unavailable");
		} finally {
			if (activeKey && (ports.mode === "replay" || ports.mode === "active"))
				ports.inFlight.delete(activeKey);
			running = undefined;
		}
	}
	return {
		step,
		interrupt: () => running?.abort(),
		close() {
			closed = true;
			running?.abort();
		},
	};
}
