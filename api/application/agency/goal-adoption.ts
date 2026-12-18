import type { Database } from "bun:sqlite";
import type {
	GoalProgress,
	GoalProgressKey,
} from "eumenes-agency/agenda/runtime";
import type {
	AnswerAdoption,
	AnswerAuthority,
	DialogueInference,
	Receipt,
} from "../../domains/inference";
import type { GoalProgressPorts } from "./goal-progress";
import {
	currentGoalPermits,
	goalAccess,
	goalDigest,
} from "./goal-progress-context";
import type { PendingAgencyCalls } from "./llm-port";

export type GoalInference = Required<
	Pick<
		DialogueInference,
		| "bindAnswerAuthorityInTransaction"
		| "prepareAnswerAdoptionInTransaction"
		| "validateReceiptInTransaction"
		| "noteAnswerEndInTransaction"
	>
>;
type Claim = { jobId: string; attempt: number; generation: number };
type Target = "decide" | "design" | "verify";
export type GoalProof = Claim & {
	target: Target;
	progressVersion: number;
	calls: AnswerAdoption[];
};
type ProgressState = GoalProgress["state"] & {
	/** Host metadata in the same state as cycle. Older goals have neither. */
	adoptions?: Partial<Record<Target, GoalProof>>;
};

export function withGoalProof(
	state: ProgressState,
	proof?: GoalProof,
): ProgressState {
	if (!proof) return state;
	return { ...state, adoptions: { ...state.adoptions, [proof.target]: proof } };
}

/** Read back the owner's commit, including after a savepoint rollback. Never retain model data in the authority. */
function authorityFor(
	{ goals, queue }: GoalProgressPorts,
	key: GoalProgressKey,
	access: ReturnType<typeof goalAccess>,
	identity: Omit<GoalProof, "calls">,
	requestId: string,
): AnswerAuthority {
	return (db) => {
		const row = goals.progressInTransaction(db, access, key);
		if (!row) return "ended";
		const proof = (row.state as ProgressState).adoptions?.[identity.target];
		if (
			proof &&
			proof.jobId === identity.jobId &&
			proof.attempt === identity.attempt &&
			proof.generation === identity.generation &&
			proof.progressVersion === identity.progressVersion
		) {
			return (
				proof.calls.find((call) => call.requestId === requestId) ?? "ended"
			);
		}
		if (
			row.jobId !== identity.jobId ||
			row.progressVersion !== identity.progressVersion ||
			!goals.activeProgressInTransaction(db, access, key)
		)
			return "ended";
		const job = queue.getInTransaction(db, identity.jobId);
		return job?.state === "running" &&
			job.attempt === identity.attempt &&
			job.generation === identity.generation
			? "running"
			: "ended";
	};
}

export type GoalAdoption = PendingAgencyCalls & {
	/** undefined for deterministic work, null for a result that may no longer be used. */
	prepare(db: Database): GoalProof | null | undefined;
	end(db: Database): void;
};

/** A private receipt set for one prepared job attempt. Parallel jobs never share it. */
export function beginGoalAdoption(
	db: Database,
	ports: GoalProgressPorts,
	row: GoalProgress,
	claim: Claim,
	target: Target,
	sources: readonly string[],
): GoalAdoption | undefined {
	const { inference, goals } = ports;
	if (!inference) return undefined;
	const { principal, goalId, goalRevision, progressVersion, ledgerScope } = row;
	const key = { principal, goalId, goalRevision };
	const access = goalAccess(row);
	const identity = {
		target,
		progressVersion,
		jobId: claim.jobId,
		attempt: claim.attempt,
		generation: claim.generation,
	};
	const epoch = ports.foregroundGeneration?.();
	const permissions = (tx: Database) =>
		goalDigest([
			goals.goalScopeControlInTransaction(tx, access, ledgerScope)?.generation,
			ports.initiative?.(tx, row).version,
			currentGoalPermits(
				tx,
				{
					goals,
					nowMs: ports.nowMs?.() ?? Date.now(),
					sourcesCurrent: ports.sourcesCurrent,
				},
				row,
			).map(({ id, revision }) => [id, revision]),
		]);
	const before = permissions(db);
	const dependencies = new Set<string>();
	function capture(tx: Database, refs: readonly string[]) {
		const saved = ports.captureSources?.(tx, refs) ?? {
			sources: refs,
			complete: ports.sourcesCurrent(tx, row, refs),
		};
		for (const ref of saved.sources) dependencies.add(ref);
		return saved.complete;
	}
	const current = capture(db, sources);
	const subjects = new Set<string>();
	const receipts = new Map<object, { receipt: Receipt; signal: AbortSignal }>();
	return {
		bind(tx, requestId, decisionId, refs) {
			if (
				!current ||
				permissions(tx) !== before ||
				epoch !== ports.foregroundGeneration?.() ||
				!capture(tx, refs)
			)
				return false;
			const authority = authorityFor(ports, key, access, identity, requestId);
			if (
				authority(tx) !== "running" ||
				!inference.bindAnswerAuthorityInTransaction(tx, requestId, authority)
			)
				return false;
			subjects.add("background:agency:" + decisionId);
			return true;
		},
		receive(receipt, signal, result) {
			if (
				signal.aborted ||
				!ports.store.read((tx) =>
					inference.validateReceiptInTransaction(tx, receipt),
				)
			)
				return false;
			receipts.set(result, { receipt, signal });
			return true;
		},
		discard(result) {
			receipts.delete(result);
		},
		end(tx) {
			for (const subject of subjects)
				inference.noteAnswerEndInTransaction(tx, subject);
		},
		prepare(tx) {
			if (!receipts.size) return undefined;
			if (
				ports.foregroundGeneration?.() !== epoch ||
				!current ||
				before !== permissions(tx) ||
				!ports.sourcesCurrent(tx, row, [...dependencies])
			)
				return null;
			const calls: AnswerAdoption[] = [];
			for (const { receipt, signal } of receipts.values()) {
				if (signal.aborted) return null;
				const proof = inference.prepareAnswerAdoptionInTransaction(
					tx,
					receipt.requestId,
					receipt,
				);
				if (!proof || proof.attemptId !== receipt.attemptId) return null;
				calls.push(proof);
			}
			return { ...identity, calls };
		},
	};
}

/** Design and check operations update the owner's state themselves. Attach their proof before enqueue or completion. */
export function saveGoalProof(
	db: Database,
	{ goals }: GoalProgressPorts,
	row: GoalProgress,
	proof?: GoalProof,
) {
	if (!proof) return row;
	const saved = goals.transitionProgressInTransaction(
		db,
		goalAccess(row),
		row,
		row.progressVersion,
		(current) => ({
			phase: current.phase,
			dueAtMs: current.dueAtMs,
			state: withGoalProof(current.state, proof),
		}),
	);
	if (!saved) throw new Error("goal_adoption_conflict");
	return saved;
}
