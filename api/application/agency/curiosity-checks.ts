import { sha256Hex } from "../../infrastructure/digest";
import { discoveryOrigin } from "./curiosity-provenance";
import { checkLineage, independentCheck } from "./curiosity-lineage";
import type { Database } from "bun:sqlite";
import type {
	Inquiry,
	EvidenceResult,
	Review,
	Answer,
	Policy,
} from "eumenes-curiosity/graph";
import {
	discoveryJournal,
	discoveryReceipts,
	saveDiscoveryReceipt,
	saveDiscoveryInTransaction,
	curiosityStorage,
	type DiscoveryReceipt,
} from "../../domains/dialogue";
import {
	actionBasis,
	actionReservation,
	reserveActionInTransaction,
	advanceActionInTransaction,
	type ActionLimits,
	type ActionRequest,
} from "../../domains/goals";
import { PRINCIPAL } from "../../domains/memory/contracts";
import {
	createCuriosityHost,
	type CuriosityHost,
	type CuriosityCandidate,
	type CuriosityReceipt,
} from "./curiosity-host";
import { curiosityHold } from "./curiosity-input";
import type { GraphEngine, Knowledge } from "./curiosity-knowledge";
import {
	fingerprint,
	shortRef,
	inspectLocal,
	type SourceMethod,
} from "./curiosity-material";

type Candidate = Inquiry & CuriosityCandidate;
type Host = CuriosityHost<
	{ state: Knowledge; completed: string[]; receipts: DiscoveryReceipt[] },
	Candidate,
	EvidenceResult,
	Review
>;
export type PublicResult = { receiptId: string } & (
	| { status: "pending" }
	| {
			status: "complete";
			value: Answer | null;
			proof: string;
			observedAt: number;
	  }
);
/** The public owner resolves an approved catalog entry. Neither the private
 * question nor its evidence, wording, conversation or owner crosses the port. */
export type PublicResearchOwner = {
	owner?: "web-note";
	retireInTransaction?(db: Database, operationId: string): boolean;
	permitted(
		db: Database,
		publicRef: string,
		version: string,
		cost: number,
		durationMs: number,
	): boolean;
	read(
		input: {
			operationId: string;
			propositionId: string;
			methodRef: string;
			version: string;
			publicRef: string;
		},
		signal: AbortSignal,
		current: (db: Database) => boolean,
	): Promise<PublicResult>;
	lookup(
		operationId: string,
		signal: AbortSignal,
	): Promise<PublicResult | { status: "unknown" | "absent" }>;
	cancel(operationId: string): Promise<boolean>;
};
export type DiscoveryCheckPorts = Pick<
	Host,
	"store" | "idle" | "now" | "availability"
> & {
	engine: GraphEngine;
	knowledge(db: Database): Knowledge | null;
	limits(db: Database): ActionLimits | null;
	allowed(db: Database): boolean;
	publicOwner?: PublicResearchOwner;
	inFlight: Set<string>;
};
const op = (id: string) => shortRef("investigate", id);
const key = (id: string) => ({ principal: PRINCIPAL, operationId: op(id) });
const find = (db: Database, id: string) =>
	discoveryReceipts(db).find((r) => r.operation === op(id));
const active = (r: DiscoveryReceipt) =>
	r.phase === "reserved" || r.phase === "sent" || r.phase === "accepted";
const policy = (maxCost: number, completed: string[]): Policy => ({
	allowed: true,
	enabled: true,
	maxCost,
	completed,
	strategy: "balance",
	remainingChecks: 1,
});

function quote(state: Knowledge, c: Inquiry, m: SourceMethod): ActionRequest {
	return {
		...key(c.operationKey),
		runKey: shortRef("probe", [c.questionId, c.sourceKey]),
		target: fingerprint(c.questionId),
		method: fingerprint([m.ref, m.source, m.origins]),
		evidence: fingerprint([c.inputVersion, c.basis]),
		authority: state.control,
		cost: m.cost,
		durationMs: m.durationMs,
	};
}
function receipt(
	c: Inquiry,
	row: DiscoveryReceipt,
): CuriosityReceipt<EvidenceResult> {
	if (!row.receipt) throw Error("missing_receipt");
	const base = { operationKey: c.operationKey, receiptId: row.receipt };
	return row.result
		? { ...base, status: "complete", result: row.result }
		: { ...base, status: "pending" };
}
function externalEvidence(c: Inquiry, r: PublicResult): EvidenceResult | null {
	if (r.status === "pending") return null;
	const base = {
		scope: c.scope,
		operationKey: c.operationKey,
		method: { id: c.method.id, version: c.method.version },
	};
	return r.value && r.proof
		? {
				...base,
				status: "found",
				claim: {
					target: c.target,
					value: r.value,
					source: c.method.source,
					proof: r.proof,
					observedAt: r.observedAt,
					origin: "verified",
				},
			}
		: { ...base, status: "failed", reason: "unavailable" };
}
function adoptReceipt(
	db: Database,
	c: Inquiry,
	id: string,
	result: EvidenceResult | null,
) {
	const old = find(db, c.operationKey);
	if (!old || !id || (old.receipt && old.receipt !== id))
		throw Error("receipt_changed");
	if (
		!advanceActionInTransaction(db, key(c.operationKey), {
			state: "accepted",
			receipt: id,
		})
	)
		throw Error("action_changed");
	const next = { ...old, phase: "accepted" as const, receipt: id, result };
	saveDiscoveryReceipt(db, next);
	return receipt(c, next);
}
function closeReceipt(
	db: Database,
	row: DiscoveryReceipt,
	phase: "cancelled" | "released" | "done" | "failed",
	retire?: PublicResearchOwner["retireInTransaction"],
) {
	if (
		(phase === "cancelled" || phase === "failed") &&
		row.lineage?.owner === "web-note" &&
		retire &&
		!retire(db, row.operation)
	)
		throw Error("discovery_note_retirement_failed");
	const receipt = row.receipt ?? row.operation;
	if (
		!advanceActionInTransaction(
			db,
			{ principal: PRINCIPAL, operationId: row.operation },
			phase === "released"
				? { state: phase, absent: true, senderStopped: true }
				: { state: phase, receipt },
		)
	)
		throw Error("reservation_changed");
	saveDiscoveryReceipt(db, { ...row, phase, result: null });
}
function readyMethod(p: DiscoveryCheckPorts, db: Database, c: Inquiry) {
	if (!p.allowed(db)) return;
	const state = p.knowledge(db);
	if (!state || state.expired.length || state.graph.revision !== c.revision)
		return;
	const m = state.methods.find(
		(m) =>
			m.ref === c.method.id &&
			m.source.id === c.method.source.id &&
			m.source.version === c.method.source.version,
	);
	const limits = p.limits(db);
	if (
		!m ||
		!limits ||
		m.cost > limits.runCostLimit ||
		m.cost > limits.dailyCostLimit ||
		m.durationMs > limits.durationMs ||
		limits.dailyLimit <= 0 ||
		limits.maxConcurrent <= 0
	)
		return;
	if (
		m.type === "public" &&
		(!p.publicOwner?.permitted(
			db,
			m.publicRef,
			m.source.version,
			m.cost,
			m.durationMs,
		) ||
			state.methods.some(
				(o) =>
					o.type === "local" &&
					p.engine.propositionId(c.scope, o.target) === c.questionId,
			))
	)
		return;
	return { state, m, limits, request: quote(state, c, m) };
}

// Hashed receipts survive erasure. Feed only the matching current source
// keys back to the graph so a completed first choice cannot starve another.
function choose(
	engine: GraphEngine,
	state: Knowledge,
	maxCost: number,
	completed: readonly string[],
	receipts: readonly DiscoveryReceipt[],
) {
	const done = new Set(completed);
	const skip = new Set<string>();
	for (;;) {
		const choice = engine.selectInquiry(
			state.graph,
			policy(maxCost, [...skip]),
		);
		const value = choice.candidate;
		if (
			!value ||
			(!done.has(fingerprint(value.sourceKey)) &&
				independentCheck(
					checkLineage(state, value),
					receipts,
					op(value.operationKey),
				))
		)
			return { ...choice, policy: policy(maxCost, [...skip]) };
		if (skip.has(value.sourceKey)) throw Error("completed_inquiry");
		skip.add(value.sourceKey);
	}
}
export const pendingChecks = (db: Database) =>
	discoveryReceipts(db).filter(active);

// A public owner can legitimately echo an operation ID as its receipt.
// Only a local read in the reservation writer or an actual result proves
// completion. Unknown external work must keep its slot until reconciled.
function canRetire(row: DiscoveryReceipt) {
	return (
		row.phase === "reserved" ||
		row.result !== null ||
		row.lineage?.kind === "local"
	);
}

/** The inactive host has no engine. Reconcile only work with a known outcome
 * and do not construct a worker, inspect memory or start a new check. */
export function retireInactiveChecks(
	db: Database,
	cancelWebNote?: (db: Database, operationId: string) => boolean,
) {
	for (const row of pendingChecks(db)) {
		if (
			row.lineage?.owner === "web-note" &&
			cancelWebNote &&
			row.phase !== "reserved"
				? cancelWebNote(db, row.operation)
				: canRetire(row)
		)
			closeReceipt(
				db,
				row,
				row.phase === "reserved" ? "released" : "cancelled",
			);
	}
}

/** Recovery reconciles a sent receipt before the foreground/idle gate. Stopping
 * prevents new work, but must not strand capacity or adopt a stale response. */
export async function reconcileDiscovery(
	p: DiscoveryCheckPorts,
	signal: AbortSignal,
	onDeadline: (at: number) => void,
) {
	const outstanding = p.store.readSnapshot(pendingChecks);
	for (const row of outstanding) {
		signal.throwIfAborted();
		const fresh = p.store.readSnapshot((db) => {
			const r = actionReservation(db, {
				operationId: row.operation,
				principal: PRINCIPAL,
			});
			if (!r || r.expires <= p.now() || !p.allowed(db)) return false;
			const live = p.knowledge(db),
				limits = p.limits(db);
			if (!live || live.expired.length || !limits) return false;
			const receipts = discoveryReceipts(db);
			const completed = receipts
				.filter((other) => !active(other))
				.map((other) => other.source);
			const c = choose(
				p.engine,
				live,
				Math.min(limits.runCostLimit, limits.dailyCostLimit),
				completed,
				receipts,
			).candidate;
			if (!c || op(c.operationKey) !== row.operation) return false;
			const quote = readyMethod(p, db, c);
			if (!quote || actionBasis(quote.request) !== r.basis) return false;
			onDeadline(r.expires);
			return true;
		});
		if (fresh) continue;
		const retire =
			row.lineage?.owner === "web-note" && p.publicOwner?.owner === "web-note"
				? p.publicOwner.retireInTransaction
				: undefined;
		let cancelled = !!retire || canRetire(row);
		if (
			!cancelled &&
			p.publicOwner &&
			row.lineage?.owner === p.publicOwner.owner
		) {
			cancelled = await p.publicOwner.cancel(row.operation).catch(() => false);
			if (!cancelled) {
				const old = await p.publicOwner
					.lookup(row.operation, signal)
					.catch(() => null);
				cancelled =
					!!old &&
					old.status === "complete" &&
					(!row.receipt || old.receiptId === row.receipt);
			}
		}
		if (!cancelled) continue;
		await p.store.write((db) => {
			const current = pendingChecks(db).find(
				(other) => other.operation === row.operation,
			);
			if (
				!current ||
				current.phase !== row.phase ||
				current.receipt !== row.receipt
			)
				return;
			closeReceipt(
				db,
				current,
				current.phase === "reserved" ? "released" : "cancelled",
				retire,
			);
		});
	}
}

function recordClaim(
	journal: ReturnType<typeof discoveryJournal>,
	c: Inquiry,
	row: DiscoveryReceipt,
	claim: Extract<Review, { status: "proposed" }>["claim"],
	authorized: Knowledge | null,
) {
	if (!authorized) return false;
	const proof = claim.proof;
	const inputs = authorized.questions
		.filter((q) => q.id === c.questionId)
		.flatMap((q) => q.proposal.basis.map((o) => o.id));
	const source = authorized.methods.find((m) => m.ref === c.method.id);
	if (!source) return false;
	const originIds = authorized.observations
		.filter((o) => o.causes.some((id) => source.origins.includes(id)))
		.map((o) => o.ref);
	// A newly available source may not have appeared in a planner
	// input yet. Track its dependencies now, without marking it seen.
	const roots = new Set([...inputs, ...originIds]);
	for (const o of authorized.observations)
		if (roots.has(o.ref) && !journal.origins.some((x) => x.ref === o.ref))
			journal.origins.push(discoveryOrigin(o));
	journal.proofs = [
		...(journal.proofs ?? []),
		{
			question: c.questionId,
			proof,
			output: shortRef("check", [proof, claim.source]),
			...(source.type === "local" && source.world && { world: true as const }),
			...(source.dependencies && { dependencies: [...source.dependencies] }),
			...(row.lineage?.owner === "web-note" && {
				operation: row.operation,
			}),
			inputs: [...roots],
		},
	];
	journal.claims.push(claim);
	return true;
}

/** One elected read. The knowledge snapshot was committed in a prior transaction.
 * The action budget and local receipt are reserved/consumed by the same writer. */
export function createDiscoveryChecks(p: DiscoveryCheckPorts) {
	let selected: Candidate | undefined;
	function match(id: string) {
		if (selected?.operationKey !== id) throw Error("changed_question");
		return selected;
	}
	function bound(db: Database, c: Inquiry) {
		const fresh = readyMethod(p, db, c);
		const row = actionReservation(db, key(c.operationKey));
		if (
			!fresh ||
			!row ||
			actionBasis(fresh.request) !== row.basis ||
			row.expires <= p.now() ||
			!["reserved", "sent", "accepted"].includes(row.state)
		)
			return;
		return { ...fresh, row };
	}
	// An external read and its lookup both run outside the writer. Revalidate
	// before saving even a temporary payload: a withdrawal may have just erased it.
	function receivePublic(
		c: Inquiry,
		result: PublicResult,
		signal: AbortSignal,
	) {
		return p.store.write((db) => {
			const authorized = bound(db, c);
			if (authorized && !signal.aborted)
				return adoptReceipt(
					db,
					c,
					result.receiptId,
					externalEvidence(c, result),
				);
			const saved = adoptReceipt(db, c, result.receiptId, null);
			if (!authorized && result.status === "complete")
				closeReceipt(
					db,
					find(db, c.operationKey)!,
					"cancelled",
					p.publicOwner?.retireInTransaction,
				);
			return saved;
		});
	}
	const ports: Host = {
		...p,
		mode: "active",
		maxDurationMs: 90_000,
		capture(db) {
			if (!p.allowed(db)) return null;
			const limits = p.limits(db),
				state = p.knowledge(db);
			if (!limits || !state || state.expired.length) return null;
			const { scope, revision } = state.graph;
			const context = {
				...scope,
				target: scope.scope,
				trace: "discovery",
				clock: "revision",
				unit: "typed",
				condition: "authorized",
			};
			const receipts = discoveryReceipts(db);
			const completed = receipts.filter((r) => !active(r)).map((r) => r.source);
			return {
				context,
				revision,
				current: { state, completed, receipts },
				limits: {
					maxNodes: state.graph.nodes.length + 1,
					maxDepth: 2,
					maxCost: Math.min(limits.dailyCostLimit, limits.runCostLimit),
				},
			};
		},
		engine: {
			evaluate({ state, limits, completed, receipts }) {
				const { graph } = state;
				const choice = choose(
					p.engine,
					state,
					limits.maxCost,
					completed,
					receipts,
				);
				const c = choice.candidate;
				if (!c || completed.includes(fingerprint(c.sourceKey)))
					return {
						status: "none",
						reason: choice.held[0]?.reason ?? "completed",
					};
				const context = {
					...graph.scope,
					target: graph.scope.scope,
					trace: "discovery",
					clock: "revision",
					unit: "typed",
					condition: "authorized",
				};
				selected = { ...c, check: { context } };
				return { status: "candidate", candidate: selected };
			},
			resolve({ current, candidate: { check: _check, ...c }, result, limits }) {
				return p.engine.reviewEvidence({
					graph: current.state.graph,
					candidate: c,
					result,
					// reviewEvidence rechecks the method against the current graph.
					// Apply exactly the same provenance exclusions as selection.
					policy: choose(
						p.engine,
						current.state,
						limits.maxCost,
						current.completed,
						current.receipts,
					).policy,
				});
			},
		},
		permitted(db, c) {
			return !!readyMethod(p, db, c);
		},
		reserve(db, input) {
			const c = match(input.operationKey);
			const fresh = readyMethod(p, db, c);
			if (!fresh) return { status: "blocked", reason: "stale" };
			const old = find(db, c.operationKey);
			if (old && !active(old))
				return { status: "blocked", reason: "completed" };
			if (
				discoveryReceipts(db).some(
					(r) =>
						r.source === fingerprint(c.sourceKey) &&
						r.operation !== op(c.operationKey),
				)
			)
				return { status: "blocked", reason: "already_checked" };
			const lineage = checkLineage(fresh.state, c);
			if (
				!lineage ||
				!independentCheck(lineage, discoveryReceipts(db), op(c.operationKey))
			)
				return { status: "blocked", reason: "discovery_limit" };
			const held = reserveActionInTransaction(
				db,
				fresh.request,
				fresh.limits,
				p.now(),
			);
			if (held.status === "refused")
				return { status: "blocked", reason: held.reason };
			if (held.status === "recover") {
				if (!old || held.reservation.basis !== actionBasis(fresh.request))
					return { status: "blocked", reason: "conflict" };
				return { status: "recover", receiptId: old.receipt };
			}
			saveDiscoveryReceipt(db, {
				operation: op(c.operationKey),
				source: fingerprint(c.sourceKey),
				lineage:
					fresh.m.type === "public" && p.publicOwner?.owner
						? {
								...lineage,
								owner: p.publicOwner.owner,
								questionHash: sha256Hex(c.questionId),
							}
						: lineage,
				phase: "reserved",
				receipt: null,
				result: null,
			});
			return { status: "reserved", receiptId: null };
		},
		withinBudget(db, input) {
			return !!bound(db, match(input.operationKey));
		},
		async read(c, signal) {
			const begun = await p.store.write((db) => {
				signal.throwIfAborted();
				const fresh = bound(db, c),
					row = find(db, c.operationKey);
				if (
					!fresh ||
					!row ||
					row.phase !== "reserved" ||
					curiosityHold(p.availability(db)) ||
					p.idle.until() !== null
				)
					throw Error("not_ready");
				if (
					!advanceActionInTransaction(db, key(c.operationKey), {
						state: "sent",
						basis: fresh.row.basis,
						now: p.now(),
					})
				)
					throw Error("changed_action");
				saveDiscoveryReceipt(db, { ...row, phase: "sent" });
				if (fresh.m.type === "public")
					return { publicRef: fresh.m.publicRef, expires: fresh.row.expires };
				const result = inspectLocal(db, fresh.m, c, p.now());
				signal.throwIfAborted();
				if (p.now() >= fresh.row.expires) throw Error("read_timeout");
				return { local: adoptReceipt(db, c, op(c.operationKey), result) };
			});
			if (begun.local) return begun.local;
			const timeout = AbortSignal.timeout(Math.max(1, begun.expires - p.now()));
			const guard = AbortSignal.any([signal, timeout]);
			guard.throwIfAborted();
			const result = await p.publicOwner!.read(
				{
					operationId: op(c.operationKey),
					propositionId: fingerprint(c.questionId),
					methodRef: fingerprint(c.method.id),
					version: c.method.source.version,
					publicRef: begun.publicRef,
				},
				guard,
				(db) =>
					!guard.aborted &&
					p.idle.until() === null &&
					!curiosityHold(p.availability(db)) &&
					!!bound(db, c),
			);
			return receivePublic(c, result, guard);
		},
		async lookup(id, signal) {
			const c = match(id);
			const row = p.store.readSnapshot((db) => find(db, id));
			if (!row || !active(row)) return { status: "unknown" };
			if (row.phase === "reserved") return { status: "absent" };
			if (row.result) return receipt(c, row);
			if (!p.publicOwner || row.lineage?.owner !== p.publicOwner.owner)
				return { status: "unknown" };
			const result = await p.publicOwner.lookup(row.operation, signal);
			if (!("receiptId" in result)) return { status: "unknown" };
			return receivePublic(c, result, signal);
		},
		remember(db, input, id) {
			return find(db, input.operationKey)?.receipt === id;
		},
		discard(db, input, unsent) {
			const row = find(db, input.operationKey);
			if (!row || !active(row)) return;
			if (row.phase === "reserved" && unsent) closeReceipt(db, row, "released");
			else if (row.result)
				closeReceipt(db, row, "cancelled", p.publicOwner?.retireInTransaction);
		},
		finish(db, input, id, review) {
			const row = find(db, input.operationKey);
			if (row?.phase !== "accepted" || row.receipt !== id || !row.result)
				return false;
			const journal = discoveryJournal(db);
			if (review.status === "proposed") {
				const c = match(input.operationKey);
				if (!recordClaim(journal, c, row, review.claim, p.knowledge(db)))
					return false;
			} else journal.attempts.push(review.attempt);
			saveDiscoveryInTransaction(db, journal);
			const fresh = p.knowledge(db);
			if (!fresh || fresh.expired.length) return false;
			curiosityStorage.save(db, fresh.graph);
			closeReceipt(
				db,
				row,
				review.status === "proposed" ? "done" : "failed",
				p.publicOwner?.retireInTransaction,
			);
			return true;
		},
	};
	return {
		...createCuriosityHost(ports),
		reconcile: (signal: AbortSignal, arm: (at: number) => void) =>
			reconcileDiscovery(p, signal, arm),
	};
}
