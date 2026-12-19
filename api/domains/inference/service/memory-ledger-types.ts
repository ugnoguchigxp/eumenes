import type { LarmExchange } from "../../larm";
import type { Purpose } from "../../settings/contracts";
import type { AnswerAuthority, Usage } from "../contracts";
import type { InferenceErrorRecord, RequestRow } from "../repository";

export const PURPOSES: readonly Purpose[] = ["llm", "asr", "tts"];
const REQUEST_TTL_MS = 10 * 60_000;
const PENDING_GRACE_MS = 5 * 60_000;
const MAX_REQUESTS = 512;
const MAX_ATTEMPTS = 1_024;

export interface StoredRequest extends RequestRow {
	backgroundBinding: string | null;
	curationRoute?: true;
	createdAt: number;
	completedAt: number | null;
}

export interface AttemptRow {
	answerAuthority?: AnswerAuthority;
	id: string;
	requestId: string;
	source: "larm" | "cloud";
	connectionId: string | null;
	connectionName: string | null;
	connectionKind: string | null;
	resourceId: string | null;
	model: string | null;
	status: "running" | "succeeded" | "failed" | "revoked" | "interrupted";
	reason: string | null;
	started: number;
	ended: number | null;
	accepted: number;
	inputTokens: number | null;
	outputTokens: number | null;
	cacheReadTokens: number | null;
	cacheCreationTokens: number | null;
	reasoningTokens: number | null;
	costUsd: number | null;
	billingPath: string | null;
	sessionRole: "main" | "subagent" | "auxiliary" | null;
	taskId: string | null;
	agentSessionId: string | null;
	refs: { messageIds: string[]; itemIds: string[] } | null;
	providerDetails: LarmExchange[];
}

export type LastAcceptedEntry = {
	source: string;
	model: string | null;
	billingPath: string | null;
};

export type AttemptUsageRecord = Omit<Usage, "model"> & {
	model: string | null;
	cacheReadTokens: number | null;
};

export interface StageFrame {
	name: string | null;
	requests: Map<string, StoredRequest>;
	attempts: Map<string, AttemptRow>;
	revokedRequestIds: Set<string>;
	dirty: boolean;
}

export interface CommittedState {
	requests: Map<string, StoredRequest>;
	bySubjectPurpose: Map<string, string>;
	attempts: Map<string, AttemptRow>;
	attemptsByRequest: Map<string, string[]>;
	lastAccepted: Record<Purpose, LastAcceptedEntry | null>;
	activity: Record<
		Purpose,
		{
			lastSuccessAt: number | null;
			lastFailure: { at: number; reason: string } | null;
		}
	>;
}

export const subjectPurposeKey = (subject: string, purpose: Purpose) =>
	`${subject}\0${purpose}`;

export function cloneRequest(row: StoredRequest): StoredRequest {
	return { ...row, parents: [...row.parents] };
}

export function cloneAttempt(row: AttemptRow): AttemptRow {
	return {
		...row,
		providerDetails: [...row.providerDetails],
		refs: row.refs
			? {
					messageIds: [...row.refs.messageIds],
					itemIds: [...row.refs.itemIds],
				}
			: null,
	};
}

export function makeFrame(name: string | null): StageFrame {
	return {
		name,
		requests: new Map(),
		attempts: new Map(),
		revokedRequestIds: new Set(),
		dirty: false,
	};
}

export function toInferenceError(
	request: RequestRow,
	attempt: AttemptRow,
	overrides?: {
		id?: string;
		status?: InferenceErrorRecord["status"];
		reason?: string | null;
		ended?: number;
	},
): InferenceErrorRecord {
	const status =
		overrides?.status ?? (attempt.status as InferenceErrorRecord["status"]);
	return {
		id: overrides?.id ?? attempt.id,
		requestId: request.id,
		subject: request.subject,
		purpose: request.purpose,
		mode: request.mode,
		source: attempt.source,
		connectionId: attempt.connectionId,
		connectionName: attempt.connectionName,
		connectionKind: attempt.connectionKind,
		resourceId: attempt.resourceId,
		model: attempt.model,
		status,
		reason: overrides?.reason !== undefined ? overrides.reason : attempt.reason,
		started: attempt.started,
		ended: overrides?.ended ?? attempt.ended ?? Date.now(),
		inputTokens: attempt.inputTokens,
		outputTokens: attempt.outputTokens,
		billingPath: attempt.billingPath,
		sessionRole: attempt.sessionRole,
		providerDetails: JSON.stringify(attempt.providerDetails),
	};
}

export function formatUsageRecord(
	request: StoredRequest,
	attempt: AttemptRow,
): AttemptUsageRecord {
	return {
		id: attempt.id,
		requestId: attempt.requestId,
		subject: request.subject,
		purpose: request.purpose,
		source: attempt.source,
		model: attempt.model,
		status: attempt.status,
		reason: attempt.reason,
		started: attempt.started,
		ended: attempt.ended,
		accepted: attempt.accepted,
		inputTokens: attempt.inputTokens,
		outputTokens: attempt.outputTokens,
		cacheReadTokens: attempt.cacheReadTokens,
		billingPath: attempt.billingPath,
		providerDetails: [...attempt.providerDetails],
	};
}

export function applyRequestToCommitted(
	committed: CommittedState,
	next: StoredRequest,
) {
	const prev = committed.requests.get(next.id);
	if (
		prev &&
		(prev.subject !== next.subject || prev.purpose !== next.purpose)
	) {
		const prevKey = subjectPurposeKey(prev.subject, prev.purpose);
		if (committed.bySubjectPurpose.get(prevKey) === next.id)
			committed.bySubjectPurpose.delete(prevKey);
	}
	committed.requests.set(next.id, next);
	committed.bySubjectPurpose.set(
		subjectPurposeKey(next.subject, next.purpose),
		next.id,
	);
}

export function applyAttemptToCommitted(
	committed: CommittedState,
	next: AttemptRow,
) {
	const prev = committed.attempts.get(next.id);
	committed.attempts.set(next.id, next);
	if (!prev) {
		const list = committed.attemptsByRequest.get(next.requestId);
		if (list) list.push(next.id);
		else committed.attemptsByRequest.set(next.requestId, [next.id]);
	}
	if (next.accepted === 1) {
		const req = committed.requests.get(next.requestId);
		if (req && !req.subject.startsWith("probe:"))
			committed.lastAccepted[req.purpose] = {
				source: next.source,
				model: next.model,
				billingPath: next.billingPath,
			};
	}
}

function collectProtectedRequestIds(
	committed: CommittedState,
	activeIds: ReadonlySet<string>,
	now: number,
): Set<string> {
	const protectedIds = new Set<string>(activeIds);
	for (const req of committed.requests.values()) {
		if (
			req.status === "pending" &&
			req.completedAt === null &&
			req.deadline + PENDING_GRACE_MS > now
		)
			protectedIds.add(req.id);
	}
	for (const attempt of committed.attempts.values()) {
		if (attempt.status === "running") protectedIds.add(attempt.requestId);
	}
	const queue = [...protectedIds];
	while (queue.length > 0) {
		const id = queue.pop()!;
		const req = committed.requests.get(id);
		if (!req) continue;
		for (const parentId of req.parents) {
			if (!protectedIds.has(parentId)) {
				protectedIds.add(parentId);
				queue.push(parentId);
			}
		}
		if (
			req.controlPolicyRequestId &&
			!protectedIds.has(req.controlPolicyRequestId)
		) {
			protectedIds.add(req.controlPolicyRequestId);
			queue.push(req.controlPolicyRequestId);
		}
	}
	return protectedIds;
}

function removeRequestFromCommitted(committed: CommittedState, id: string) {
	const req = committed.requests.get(id);
	if (!req) return;
	committed.requests.delete(id);
	const key = subjectPurposeKey(req.subject, req.purpose);
	if (committed.bySubjectPurpose.get(key) === id)
		committed.bySubjectPurpose.delete(key);
	const attemptIds = committed.attemptsByRequest.get(id);
	if (attemptIds) {
		for (const attemptId of attemptIds) committed.attempts.delete(attemptId);
		committed.attemptsByRequest.delete(id);
	}
}

export function evictCommitted(
	committed: CommittedState,
	activeIds: ReadonlySet<string>,
	now: number,
) {
	if (
		committed.requests.size <= MAX_REQUESTS &&
		committed.attempts.size <= MAX_ATTEMPTS &&
		committed.requests.size <= 64
	)
		return;
	const protectedIds = collectProtectedRequestIds(committed, activeIds, now);
	const removable: Array<{ id: string; age: number }> = [];
	for (const req of committed.requests.values()) {
		if (protectedIds.has(req.id)) continue;
		const finishedAt = req.completedAt ?? req.deadline;
		if (now - finishedAt >= REQUEST_TTL_MS) {
			removeRequestFromCommitted(committed, req.id);
		} else {
			removable.push({ id: req.id, age: finishedAt });
		}
	}
	if (committed.requests.size > MAX_REQUESTS && removable.length > 0) {
		removable.sort((a, b) => a.age - b.age);
		let excess = committed.requests.size - MAX_REQUESTS;
		for (const item of removable) {
			if (excess <= 0) break;
			removeRequestFromCommitted(committed, item.id);
			excess--;
		}
	}
	if (committed.attempts.size > MAX_ATTEMPTS) {
		const evictableAttempts: AttemptRow[] = [];
		for (const attempt of committed.attempts.values()) {
			// A finished attempt can still be needed by its request or a pending child.
			if (attempt.accepted === 1 || protectedIds.has(attempt.requestId))
				continue;
			evictableAttempts.push(attempt);
		}
		evictableAttempts.sort((a, b) => a.started - b.started);
		let excess = committed.attempts.size - MAX_ATTEMPTS;
		for (const attempt of evictableAttempts) {
			if (excess <= 0) break;
			committed.attempts.delete(attempt.id);
			const list = committed.attemptsByRequest.get(attempt.requestId);
			if (list) {
				const idx = list.indexOf(attempt.id);
				if (idx >= 0) list.splice(idx, 1);
			}
			excess--;
		}
	}
}
