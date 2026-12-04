import type { ActivityObservation, LarmExchange } from "../../larm";
import type { Purpose, Settings } from "../../settings/contracts";
import type { Usage } from "../contracts";
import {
	PURPOSES,
	applyAttemptToCommitted,
	applyRequestToCommitted,
	cloneAttempt,
	cloneRequest,
	evictCommitted,
	formatUsageRecord,
	type AttemptRow,
	type AttemptUsageRecord,
	type CommittedState,
	type LastAcceptedEntry,
	type StoredRequest,
} from "./memory-ledger-types";

export interface DirectOpsDeps {
	committed: CommittedState;
	activeIds: () => ReadonlySet<string>;
	onCommitted: (revokedRequestIds: ReadonlySet<string>) => void;
	captureRequest: (
		db: null,
		input: {
			subject: string;
			purpose: Purpose;
			deadline: number;
			snapshot: Settings;
		},
	) => string;
}

export function createDirectExecutionOps(deps: DirectOpsDeps) {
	const { committed, activeIds, onCommitted, captureRequest } = deps;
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
		finishOwnedAnswer(requestId: string, attemptId: string | null) {
			const request = committed.requests.get(requestId);
			if (!request || request.completedAt !== null) return;
			const attempt = attemptId ? committed.attempts.get(attemptId) : null;
			committed.requests.set(requestId, {
				...request,
				completedAt: Date.now(),
			});
			if (attempt?.requestId === requestId && attempt.status === "succeeded")
				applyAttemptToCommitted(committed, { ...attempt, accepted: 1 });
			evictCommitted(committed, activeIds(), Date.now());
			try {
				onCommitted(new Set());
			} catch {
				// Post-commit observers never fail a mutation.
			}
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
		recoverInMemory(now = Date.now()) {
			for (const [id, req] of committed.requests) {
				if (req.status !== "pending") continue;
				const attempts = committed.attemptsByRequest.get(id);
				if (attempts && attempts.length > 0) {
					committed.requests.set(id, {
						...cloneRequest(req),
						status: "interrupted",
						completedAt: now,
					});
				}
			}
			for (const [id, att] of committed.attempts) {
				if (att.status !== "running") continue;
				committed.attempts.set(id, {
					...cloneAttempt(att),
					status: "interrupted",
					ended: now,
				});
			}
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

export function createSummaryReaders(committed: CommittedState) {
	return {
		inspectRequest(id: string): StoredRequest | null {
			const row = committed.requests.get(id);
			return row ? cloneRequest(row) : null;
		},
		inspectRequests(): StoredRequest[] {
			return [...committed.requests.values()].map(cloneRequest);
		},
		inspectAttempts(requestId?: string): AttemptRow[] {
			if (requestId !== undefined) {
				const ids = committed.attemptsByRequest.get(requestId) ?? [];
				return ids
					.map((id) => committed.attempts.get(id))
					.filter((a): a is AttemptRow => a !== undefined)
					.map(cloneAttempt);
			}
			return [...committed.attempts.values()].map(cloneAttempt);
		},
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
