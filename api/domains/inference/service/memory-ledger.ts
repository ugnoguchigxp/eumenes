import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { Purpose, Settings } from "../../settings/contracts";
import type { Receipt } from "../contracts";
import {
	createDirectExecutionOps,
	createSummaryReaders,
} from "./memory-ledger-ops";
import {
	PURPOSES,
	applyAttemptToCommitted,
	applyRequestToCommitted,
	cloneAttempt,
	cloneRequest,
	evictCommitted,
	formatUsageRecord,
	makeFrame,
	subjectPurposeKey,
	type AttemptRow,
	type AttemptUsageRecord,
	type CommittedState,
	type StageFrame,
	type StoredRequest,
} from "./memory-ledger-types";

export {
	toInferenceError,
	type AttemptRow,
	type AttemptUsageRecord,
	type LastAcceptedEntry,
	type StoredRequest,
} from "./memory-ledger-types";

interface LedgerCore {
	committed: CommittedState;
	frames: StageFrame[];
	isStaged: (db: Database | null) => boolean;
	activeIds: () => ReadonlySet<string>;
	onCommitted: (revokedRequestIds: ReadonlySet<string>) => void;
}

function createStageReads(core: LedgerCore) {
	const { committed, frames, isStaged } = core;

	function getRequest(db: Database | null, id: string): StoredRequest | null {
		if (isStaged(db)) {
			for (let i = frames.length - 1; i >= 0; i--) {
				const found = frames[i]!.requests.get(id);
				if (found) return found;
			}
		}
		return committed.requests.get(id) ?? null;
	}

	function findRequest(
		db: Database | null,
		subject: string,
		purpose: Purpose,
	): StoredRequest | null {
		if (isStaged(db)) {
			const overridden = new Set<string>();
			for (let i = frames.length - 1; i >= 0; i--) {
				for (const [id, req] of frames[i]!.requests) {
					if (overridden.has(id)) continue;
					overridden.add(id);
					if (req.subject === subject && req.purpose === purpose) return req;
				}
			}
			const existingId = committed.bySubjectPurpose.get(
				subjectPurposeKey(subject, purpose),
			);
			if (existingId && !overridden.has(existingId))
				return committed.requests.get(existingId) ?? null;
			return null;
		}
		const id = committed.bySubjectPurpose.get(
			subjectPurposeKey(subject, purpose),
		);
		return id ? (committed.requests.get(id) ?? null) : null;
	}

	function findAnyBySubject(
		db: Database | null,
		subject: string,
	): StoredRequest | null {
		for (const purpose of PURPOSES) {
			const found = findRequest(db, subject, purpose);
			if (found) return found;
		}
		return null;
	}

	function getAttempt(db: Database | null, id: string): AttemptRow | null {
		if (isStaged(db)) {
			for (let i = frames.length - 1; i >= 0; i--) {
				const found = frames[i]!.attempts.get(id);
				if (found) return found;
			}
		}
		return committed.attempts.get(id) ?? null;
	}

	function attemptsForRequest(
		db: Database | null,
		requestId: string,
	): AttemptRow[] {
		const ids = new Set<string>(
			committed.attemptsByRequest.get(requestId) ?? [],
		);
		if (isStaged(db)) {
			for (const frame of frames) {
				for (const [id, att] of frame.attempts) {
					if (att.requestId === requestId) ids.add(id);
				}
			}
		}
		const result: AttemptRow[] = [];
		for (const id of ids) {
			const att = getAttempt(db, id);
			if (att && att.requestId === requestId) result.push(att);
		}
		return result;
	}

	function revocableAttempts(
		db: Database | null,
		exceptSubjects?: readonly string[],
	): Array<{ request: StoredRequest; attempt: AttemptRow }> {
		const except = new Set(exceptSubjects ?? []);
		const allAttemptIds = new Set<string>(committed.attempts.keys());
		if (isStaged(db)) {
			for (const frame of frames)
				for (const id of frame.attempts.keys()) allAttemptIds.add(id);
		}
		const matches: Array<{ request: StoredRequest; attempt: AttemptRow }> = [];
		for (const id of allAttemptIds) {
			const attempt = getAttempt(db, id);
			if (!attempt || !attempt.refs || attempt.accepted !== 0) continue;
			const request = getRequest(db, attempt.requestId);
			if (!request || except.has(request.subject)) continue;
			const authority = db && request.answerAuthority?.(db);
			if (authority && typeof authority === "object") continue;
			if (
				attempt.status === "running" ||
				(attempt.status === "succeeded" &&
					request.status === "pending" &&
					authority !== "ended")
			)
				matches.push({ request, attempt });
		}
		return matches;
	}

	return {
		getRequest,
		getRequestCommitted: (id: string) => committed.requests.get(id) ?? null,
		findRequest,
		findAnyBySubject,
		getAttempt,
		attemptsForRequest,
		hasAcceptedCloudAttempt: (db: Database, requestId: string) =>
			attemptsForRequest(db, requestId).some(
				(a) => a.source === "cloud" && a.accepted === 1,
			),
		hasAcceptedAttempt: (db: Database | null, requestId: string) =>
			attemptsForRequest(db, requestId).some((a) => a.accepted === 1),
		latestSucceededAttempt(db: Database, requestId: string) {
			const authority = getRequest(db, requestId)?.answerAuthority;
			let best: AttemptRow | null = null;
			for (const a of attemptsForRequest(db, requestId)) {
				if (a.status !== "succeeded" || a.answerAuthority !== authority)
					continue;
				if (!best || a.started >= best.started) best = a;
			}
			return best;
		},
		hasAnyAttempt(db: Database, requestId: string) {
			const authority = getRequest(db, requestId)?.answerAuthority;
			return attemptsForRequest(db, requestId).some(
				(a) => a.answerAuthority === authority,
			);
		},
		hasRevokedAttempt(requestId: string) {
			const ids = committed.attemptsByRequest.get(requestId);
			if (!ids) return false;
			return ids.some((id) => committed.attempts.get(id)?.status === "revoked");
		},
		revocableAttempts,
		usageOfInTransaction(
			db: Database,
			receipt: Receipt,
		): AttemptUsageRecord | null {
			const att = getAttempt(db, receipt.attemptId);
			if (!att || att.requestId !== receipt.requestId || att.ended === null)
				return null;
			const req = getRequest(db, receipt.requestId);
			return req ? formatUsageRecord(req, att) : null;
		},
	};
}

function createStageWrites(
	core: LedgerCore,
	reads: ReturnType<typeof createStageReads>,
) {
	const { committed, frames, isStaged, activeIds, onCommitted } = core;

	function notifySafe(revoked: ReadonlySet<string>) {
		try {
			onCommitted(revoked);
		} catch {
			// Post-commit observers never fail a mutation.
		}
	}

	function writeRequest(db: Database | null, next: StoredRequest) {
		if (isStaged(db)) {
			const top = frames[frames.length - 1]!;
			top.requests.set(next.id, next);
			top.dirty = true;
			return;
		}
		applyRequestToCommitted(committed, next);
		evictCommitted(committed, activeIds(), Date.now());
		notifySafe(new Set());
	}

	function captureRequest(
		db: Database | null,
		input: {
			subject: string;
			purpose: Purpose;
			deadline: number;
			snapshot: Settings;
		},
	): string {
		const existing = reads.findRequest(db, input.subject, input.purpose);
		if (existing) return existing.id;
		const id = crypto.randomUUID();
		writeRequest(db, {
			id,
			subject: input.subject,
			purpose: input.purpose,
			snapshot: input.snapshot,
			deadline: input.deadline,
			status: "pending",
			parents: [],
			mode: "answer",
			outputLimit: null,
			attemptMs: null,
			contextPolicy: "legacy",
			controlPolicyRequestId: null,
			structuredOutput: false,
			backgroundBinding: null,
			createdAt: Date.now(),
			completedAt: null,
		});
		return id;
	}

	function updateRequest(
		db: Database | null,
		id: string,
		patch: Partial<StoredRequest>,
		predicate?: (row: StoredRequest) => boolean,
	): boolean {
		const current = reads.getRequest(db, id);
		if (!current || (predicate && !predicate(current))) return false;
		const next: StoredRequest = { ...cloneRequest(current), ...patch };
		if (
			current.status === "pending" &&
			next.status !== "pending" &&
			next.completedAt === null
		)
			next.completedAt = Date.now();
		writeRequest(db, next);
		return true;
	}

	function extendSubjectDeadline(
		db: Database | null,
		subject: string,
		deadline: number,
	) {
		for (const purpose of PURPOSES) {
			const row = reads.findRequest(db, subject, purpose);
			if (row && row.deadline < deadline)
				updateRequest(db, row.id, { deadline });
		}
	}

	function cancelSubject(db: Database | null, subject: string): string[] {
		const speechPrefix = `${subject}:speech:`;
		const matchedIds = new Set<string>();
		const allIds = new Set<string>(committed.requests.keys());
		if (isStaged(db)) {
			for (const frame of frames)
				for (const id of frame.requests.keys()) allIds.add(id);
		}
		for (const id of allIds) {
			const row = reads.getRequest(db, id);
			if (
				row &&
				!row.answerAuthority &&
				row.status === "pending" &&
				(row.subject === subject || row.subject.startsWith(speechPrefix))
			) {
				updateRequest(db, id, { status: "cancelled" });
				matchedIds.add(id);
			}
		}
		return [...matchedIds];
	}

	function acceptAttempt(
		db: Database | null,
		requestId: string,
		attemptId: string,
	) {
		const req = reads.getRequest(db, requestId);
		const att = reads.getAttempt(db, attemptId);
		if (!req || !att) return;
		const nextReq: StoredRequest = {
			...cloneRequest(req),
			status: "accepted",
			completedAt: req.completedAt ?? Date.now(),
		};
		const nextAtt: AttemptRow = { ...cloneAttempt(att), accepted: 1 };
		if (isStaged(db)) {
			const top = frames[frames.length - 1]!;
			top.requests.set(nextReq.id, nextReq);
			top.attempts.set(nextAtt.id, nextAtt);
			top.dirty = true;
			return;
		}
		applyRequestToCommitted(committed, nextReq);
		applyAttemptToCommitted(committed, nextAtt);
		evictCommitted(committed, activeIds(), Date.now());
		notifySafe(new Set());
	}

	function revokeAttempt(
		db: Database,
		attemptId: string,
		reason: string,
		now: number,
	): { request: StoredRequest; attempt: AttemptRow } | null {
		const attempt = reads.getAttempt(db, attemptId);
		if (!attempt) return null;
		const request = reads.getRequest(db, attempt.requestId);
		if (!request) return null;
		const next: AttemptRow = {
			...cloneAttempt(attempt),
			status: "revoked",
			reason,
			ended: attempt.ended ?? now,
		};
		if (isStaged(db)) {
			const top = frames[frames.length - 1]!;
			top.attempts.set(next.id, next);
			top.revokedRequestIds.add(request.id);
			top.dirty = true;
		} else {
			applyAttemptToCommitted(committed, next);
			evictCommitted(committed, activeIds(), Date.now());
			notifySafe(new Set([request.id]));
		}
		return { request, attempt: next };
	}

	return {
		captureRequest,
		updateRequest,
		extendSubjectDeadline,
		cancelSubject,
		acceptAttempt,
		revokeAttempt,
	};
}

export function createInferenceMemoryLedger(
	store: SqliteStore,
	options: {
		activeIds: () => ReadonlySet<string>;
		onCommitted: (revokedRequestIds: ReadonlySet<string>) => void;
	},
) {
	const committed: CommittedState = {
		requests: new Map(),
		bySubjectPurpose: new Map(),
		attempts: new Map(),
		attemptsByRequest: new Map(),
		lastAccepted: { llm: null, asr: null, tts: null },
		activity: {
			llm: { lastSuccessAt: null, lastFailure: null },
			asr: { lastSuccessAt: null, lastFailure: null },
			tts: { lastSuccessAt: null, lastFailure: null },
		},
	};
	const frames: StageFrame[] = [];
	const core: LedgerCore = {
		committed,
		frames,
		isStaged: (db) =>
			db !== null && frames.length > 0 && store.isWriter?.(db) === true,
		activeIds: options.activeIds,
		onCommitted: options.onCommitted,
	};

	const stopObserver =
		store.onTransaction?.({
			begin() {
				frames.length = 0;
				frames.push(makeFrame(null));
			},
			savepoint(name) {
				frames.push(makeFrame(name));
			},
			release(name) {
				for (let i = frames.length - 1; i > 0; i--) {
					if (frames[i]!.name !== name) continue;
					const parent = frames[i - 1]!;
					for (let j = i; j < frames.length; j++) {
						const child = frames[j]!;
						for (const [id, req] of child.requests)
							parent.requests.set(id, req);
						for (const [id, att] of child.attempts)
							parent.attempts.set(id, att);
						for (const id of child.revokedRequestIds)
							parent.revokedRequestIds.add(id);
						if (child.dirty) parent.dirty = true;
					}
					frames.length = i;
					return;
				}
			},
			rollbackTo(name) {
				for (let i = frames.length - 1; i > 0; i--) {
					if (frames[i]!.name !== name) continue;
					frames.length = i + 1;
					const target = frames[i]!;
					target.requests.clear();
					target.attempts.clear();
					target.revokedRequestIds.clear();
					target.dirty = false;
					return;
				}
			},
			commit() {
				let dirty = false;
				const revoked = new Set<string>();
				for (const frame of frames) {
					if (frame.dirty) dirty = true;
					for (const req of frame.requests.values())
						applyRequestToCommitted(committed, req);
					for (const att of frame.attempts.values())
						applyAttemptToCommitted(committed, att);
					for (const id of frame.revokedRequestIds) revoked.add(id);
				}
				frames.length = 0;
				if (dirty) {
					evictCommitted(committed, options.activeIds(), Date.now());
					try {
						options.onCommitted(revoked);
					} catch {
						// Post-commit observers never fail a committed transaction.
					}
				}
			},
			rollback() {
				frames.length = 0;
			},
		}) ?? (() => {});

	const reads = createStageReads(core);
	const writes = createStageWrites(core, reads);
	const direct = createDirectExecutionOps({
		committed,
		activeIds: options.activeIds,
		onCommitted: options.onCommitted,
		captureRequest: writes.captureRequest,
	});
	const summaries = createSummaryReaders(committed);

	return {
		...reads,
		...writes,
		...direct,
		...summaries,
		close() {
			stopObserver();
			frames.length = 0;
		},
	};
}

export type InferenceMemoryLedger = ReturnType<
	typeof createInferenceMemoryLedger
>;
