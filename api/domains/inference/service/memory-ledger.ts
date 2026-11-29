import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { ActivityObservation, LarmExchange } from "../../larm";
import type { Purpose, Settings } from "../../settings/contracts";
import type { Receipt, Usage } from "../contracts";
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
	type LastAcceptedEntry,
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
		const ids = new Set<string>(committed.attemptsByRequest.get(requestId) ?? []);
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
			if (
				attempt.status === "running" ||
				(attempt.status === "succeeded" && request.status === "pending")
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
		hasAcceptedAttempt: (db: Database, requestId: string) =>
			attemptsForRequest(db, requestId).some((a) => a.accepted === 1),
		latestSucceededAttempt(db: Database, requestId: string) {
			let best: AttemptRow | null = null;
			for (const a of attemptsForRequest(db, requestId)) {
				if (a.status !== "succeeded") continue;
				if (!best || a.started >= best.started) best = a;
			}
			return best;
		},
		hasAnyAttempt: (db: Database, requestId: string) =>
			attemptsForRequest(db, requestId).length > 0,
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

function createDirectExecutionOps(
	core: LedgerCore,
	captureRequest: ReturnType<typeof createStageWrites>["captureRequest"],
) {
	const { committed, activeIds, onCommitted } = core;
	return {
		startAttempt(
			input: Omit<
				AttemptRow,
				| "status"
				| "ended"
				| "accepted"
				| "inputTokens"
				| "outputTokens"
				| "cacheReadTokens"
				| "cacheCreationTokens"
				| "reasoningTokens"
				| "costUsd"
				| "agentSessionId"
				| "providerDetails"
			>,
		): AttemptRow {
			const row: AttemptRow = {
				...input,
				status: "running",
				ended: null,
				accepted: 0,
				inputTokens: null,
				outputTokens: null,
				cacheReadTokens: null,
				cacheCreationTokens: null,
				reasoningTokens: null,
				costUsd: null,
				agentSessionId: null,
				providerDetails: [],
			};
			applyAttemptToCommitted(committed, row);
			return row;
		},
		updateAttemptExchanges(
			attemptId: string,
			exchanges: LarmExchange[],
			model: string | null,
		) {
			const current = committed.attempts.get(attemptId);
			if (!current) return;
			committed.attempts.set(attemptId, {
				...current,
				providerDetails: [...exchanges],
				model: model ?? current.model,
			});
		},
		updateAttemptUsage(
			attemptId: string,
			usage: {
				inputTokens: number | null;
				outputTokens: number | null;
				cacheReadTokens: number | null;
				cacheCreationTokens: number | null;
				reasoningTokens: number | null;
				costUsd: number | null;
				billingPath: string | null;
			},
		) {
			const current = committed.attempts.get(attemptId);
			if (!current) return;
			committed.attempts.set(attemptId, {
				...current,
				...usage,
			});
		},
		setAttemptAgentSession(attemptId: string, sessionId: string) {
			const current = committed.attempts.get(attemptId);
			if (!current) return;
			committed.attempts.set(attemptId, {
				...current,
				agentSessionId: sessionId,
			});
		},
		finishAttemptSucceeded(
			attemptId: string,
			ended: number,
			localModel: string | null,
		): boolean {
			const current = committed.attempts.get(attemptId);
			if (!current || current.status !== "running") return false;
			const next: AttemptRow = {
				...current,
				status: "succeeded",
				ended,
				model: localModel ?? current.model,
			};
			committed.attempts.set(attemptId, next);
			const req = committed.requests.get(next.requestId);
			if (req && !req.subject.startsWith("probe:")) {
				const slot = committed.activity[req.purpose];
				if (slot.lastSuccessAt === null || ended >= slot.lastSuccessAt)
					slot.lastSuccessAt = ended;
			}
			return true;
		},
		finishAttemptFailed(
			attemptId: string,
			reason: string,
			ended: number,
		): { request: StoredRequest; attempt: AttemptRow } | null {
			const current = committed.attempts.get(attemptId);
			if (!current || current.status !== "running") return null;
			const next: AttemptRow = {
				...current,
				status: "failed",
				reason,
				ended,
			};
			committed.attempts.set(attemptId, next);
			const request = committed.requests.get(next.requestId);
			if (!request) return null;
			if (!request.subject.startsWith("probe:") && reason !== "cancelled") {
				const slot = committed.activity[request.purpose];
				if (slot.lastFailure === null || ended >= slot.lastFailure.at)
					slot.lastFailure = { at: ended, reason: reason || "failed" };
			}
			return { request, attempt: next };
		},
		revokeUnacceptedSucceeded(requestId: string, reason: string) {
			const ids = committed.attemptsByRequest.get(requestId);
			if (!ids) return;
			const now = Date.now();
			for (const id of ids) {
				const current = committed.attempts.get(id);
				if (
					current &&
					current.status === "succeeded" &&
					current.accepted === 0
				) {
					committed.attempts.set(id, {
						...current,
						status: "revoked",
						reason,
						ended: current.ended ?? now,
					});
				}
			}
		},
		failPendingRequest(requestId: string) {
			const current = committed.requests.get(requestId);
			if (!current || current.status !== "pending") return;
			const next: StoredRequest = {
				...cloneRequest(current),
				status: "failed",
				completedAt: Date.now(),
			};
			applyRequestToCommitted(committed, next);
			evictCommitted(committed, activeIds(), Date.now());
			try {
				onCommitted(new Set());
			} catch {
				// Post-commit observers never fail a mutation.
			}
		},
		tightenDeadline(requestId: string, deadline: number) {
			const current = committed.requests.get(requestId);
			if (!current || current.deadline <= deadline) return;
			committed.requests.set(requestId, { ...current, deadline });
		},
		recordExternalAttempt(input: {
			subject: string;
			model: string | null;
			started: number;
			ended: number;
			status: "succeeded" | "failed";
			reason: string | null;
			usage: {
				input: number;
				cachedInput: number;
				output: number;
				reasoning: number;
			} | null;
			snapshot: Settings;
		}): { request: StoredRequest; attempt: AttemptRow } {
			const requestId = captureRequest(null, {
				subject: input.subject,
				purpose: "llm",
				deadline: input.ended,
				snapshot: input.snapshot,
			});
			const request: StoredRequest = {
				...cloneRequest(committed.requests.get(requestId)!),
				status: input.status === "succeeded" ? "accepted" : "failed",
				completedAt: input.ended,
			};
			applyRequestToCommitted(committed, request);
			const attempt: AttemptRow = {
				id: crypto.randomUUID(),
				requestId,
				source: "cloud",
				connectionId: null,
				connectionName: "Codex SDK",
				connectionKind: "codex-sdk",
				resourceId: null,
				model: input.model,
				status: input.status,
				reason: input.reason,
				started: input.started,
				ended: input.ended,
				accepted: input.status === "succeeded" ? 1 : 0,
				inputTokens: input.usage?.input ?? null,
				outputTokens: input.usage?.output ?? null,
				cacheReadTokens: input.usage?.cachedInput ?? null,
				cacheCreationTokens: null,
				reasoningTokens: input.usage?.reasoning ?? null,
				costUsd: null,
				billingPath: "codex",
				sessionRole: "auxiliary",
				taskId: null,
				agentSessionId: null,
				refs: null,
				providerDetails: [],
			};
			applyAttemptToCommitted(committed, attempt);
			if (!request.subject.startsWith("probe:")) {
				const slot = committed.activity.llm;
				if (input.status === "succeeded") {
					if (slot.lastSuccessAt === null || input.ended >= slot.lastSuccessAt)
						slot.lastSuccessAt = input.ended;
				} else if (input.reason !== "cancelled") {
					if (slot.lastFailure === null || input.ended >= slot.lastFailure.at)
						slot.lastFailure = {
							at: input.ended,
							reason: input.reason ?? "failed",
						};
				}
			}
			evictCommitted(committed, activeIds(), Date.now());
			return { request, attempt };
		},
	};
}

function createSummaryReaders(committed: CommittedState) {
	return {
		attemptUsage(attemptId: string): AttemptUsageRecord | null {
			const att = committed.attempts.get(attemptId);
			if (!att) return null;
			const req = committed.requests.get(att.requestId);
			return req ? formatUsageRecord(req, att) : null;
		},
		recentUsage(
			limit = 100,
		): Array<Omit<Usage, "model"> & { model: string | null }> {
			const items: Array<Omit<Usage, "model"> & { model: string | null }> = [];
			for (const att of committed.attempts.values()) {
				const req = committed.requests.get(att.requestId);
				if (!req || req.subject.startsWith("probe:")) continue;
				const { cacheReadTokens: _c, ...usage } = formatUsageRecord(req, att);
				items.push(usage);
			}
			items.sort((a, b) => b.started - a.started);
			return items.slice(0, limit);
		},
		attemptActivity(since: number): Record<Purpose, ActivityObservation> {
			const result = {
				llm: { running: 0, lastSuccessAt: null, lastFailure: null },
				asr: { running: 0, lastSuccessAt: null, lastFailure: null },
				tts: { running: 0, lastSuccessAt: null, lastFailure: null },
			} as Record<Purpose, ActivityObservation>;
			for (const att of committed.attempts.values()) {
				if (att.status !== "running") continue;
				const req = committed.requests.get(att.requestId);
				if (!req || req.subject.startsWith("probe:")) continue;
				result[req.purpose].running++;
			}
			for (const purpose of PURPOSES) {
				const slot = committed.activity[purpose];
				if (slot.lastSuccessAt !== null && slot.lastSuccessAt >= since)
					result[purpose].lastSuccessAt = slot.lastSuccessAt;
				if (slot.lastFailure !== null && slot.lastFailure.at >= since)
					result[purpose].lastFailure = { ...slot.lastFailure };
			}
			return result;
		},
		lastAccepted(): Record<Purpose, LastAcceptedEntry | null> {
			return {
				llm: committed.lastAccepted.llm
					? { ...committed.lastAccepted.llm }
					: null,
				asr: committed.lastAccepted.asr
					? { ...committed.lastAccepted.asr }
					: null,
				tts: committed.lastAccepted.tts
					? { ...committed.lastAccepted.tts }
					: null,
			};
		},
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
	const direct = createDirectExecutionOps(core, writes.captureRequest);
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
