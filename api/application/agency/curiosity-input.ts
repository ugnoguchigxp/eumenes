import { keepsPromise } from "./always-on-cycle";
import type { AgendaScope } from "./always-on-scope";
import type { AgendaGoalTicket } from "../../domains/dialogue/contracts/agency-always-on";
import type { GoalProgress } from "eumenes-agency/agenda/runtime";

export function goalWaitingAt(
	row: Pick<
		GoalProgress,
		"phase" | "dueAtMs" | "needsEnqueue" | "currentWorkId"
	>,
	at: number,
) {
	return (
		row.phase === "waiting" &&
		(row.dueAtMs === null || row.dueAtMs > at) &&
		row.currentWorkId === null &&
		!row.needsEnqueue
	);
}

// A complete view of *all* conversations for this principal is required. The
// caller supplies the goal worker's state separately: its queue is independent.
export function curiosityConversations(
	scopes: Iterable<AgendaScope>,
	attention: {
		busy(scope: AgendaScope): boolean;
		paused(scope: AgendaScope): boolean;
		goalWaiting?(goal: AgendaGoalTicket): boolean;
	},
) {
	let promised = false;
	for (const scope of scopes) {
		if (attention.busy(scope)) return "foreground";
		if (attention.paused(scope)) return "stopped";
		if (keepsPromise(scope, attention.goalWaiting)) promised = true;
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
