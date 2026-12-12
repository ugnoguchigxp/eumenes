import type {
	WorldQueryContext,
	WorldQueryResult,
} from "../../domains/world/contracts";
import type { createWorldQuery } from "../../domains/world";
import { keepsPromise } from "./always-on-cycle";
import type { AgendaScope } from "./always-on-scope";

// A complete view of *all* conversations for this principal is required. The
// caller supplies the goal worker's state separately: its queue is independent.
export function curiosityConversations(
	scopes: Iterable<AgendaScope>,
	attention: {
		busy(scope: AgendaScope): boolean;
		paused(scope: AgendaScope): boolean;
	},
) {
	let promised = false;
	for (const scope of scopes) {
		if (attention.busy(scope)) return "foreground";
		if (attention.paused(scope)) return "stopped";
		if (keepsPromise(scope)) promised = true;
	}
	return promised ? "promised" : "clear";
}

export type CuriosityAvailability = {
	// Stable over notifications and restarts in a single idle interval.
	idleId: string;
	enabled: boolean;
	stopped: boolean;
	conversations: ReturnType<typeof curiosityConversations> | "unknown";
	// Includes runnable registered goals, assignments and undelivered reports.
	work: "clear" | "runnable" | "promised" | "report" | "unknown";
	// External waits may continue holding resources.
	resources: "free" | "reserved" | "unknown";
};

export function curiosityHold(state: CuriosityAvailability | null) {
	if (!state || !state.idleId) return "unknown";
	if (state.enabled !== true || state.stopped !== false) return "stopped";
	if (state.conversations !== "clear") return state.conversations ?? "unknown";
	if (state.work !== "clear") return state.work ?? "unknown";
	if (state.resources !== "free") return state.resources ?? "unknown";
	return null;
}

// Read a focused, reference-only view. Neither a claim nor a relationship
// gap is evidence that an individual measurement is missing. In particular,
// don't pass arbitrary claim payloads, quoted text, or a Task link to the host.
export async function curiosityWorldReferences(
	world: Pick<ReturnType<typeof createWorldQuery>, "query"> | undefined,
	access: WorldQueryContext,
	target: { scopeKey: string; entityId: string },
	mode: "snapshot" | "gaps",
) {
	const { principal } = access;
	const { scopeKey, entityId } = target;
	if (
		!world ||
		!principal ||
		!scopeKey ||
		!entityId ||
		!access.scopeKeys.includes(scopeKey)
	)
		return null;
	let result: WorldQueryResult;
	try {
		result = await world.query(access, {
			mode,
			scopeKey,
			entityIds: [entityId],
		});
	} catch {
		return null;
	}
	if (
		result.status !== "ok" ||
		result.scopeKey !== scopeKey ||
		result.mode !== mode ||
		result.result.mode !== mode ||
		result.completeness !== "complete" ||
		result.retrieval.partial ||
		result.basisTruncated ||
		result.executionPermission !== "none" ||
		!result.referenceOnly ||
		result.taskLinkage?.status === "attempted"
	)
		return null;
	const payload = result.result;
	if (payload.mode !== "snapshot" && payload.mode !== "gaps") return null;
	if (payload.mode === "gaps" && payload.gaps.status !== "complete")
		return null;
	const basis = payload.mode === "snapshot" ? payload.entries : result.basis;
	return {
		principal,
		scopeKey,
		asOf: result.asOf,
		claims: basis.map((entry) => ({
			id: entry.id,
			revision: entry.revision,
			status: entry.status,
			freshness: entry.freshness,
			condition: entry.conditionEvaluation,
			refutations: entry.refutations,
			sources: entry.sources,
		})),
		relationshipGaps:
			payload.mode === "gaps"
				? payload.gaps.gaps.map(({ kind, edgeId }) => ({ kind, edgeId }))
				: [],
	};
}
