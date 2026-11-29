import type {
	ClaudeEvidence,
	ClaudeObservation,
	ClaudeStart,
} from "./claude-contracts";
import { canonical } from "./storage";

// Keep the latest edit and each approved check even when many reads follow.
// The final observation is authoritative, including checks the backend missed between polls.
export function observedEvidence(
	previous: ClaudeEvidence[],
	next: ClaudeEvidence,
) {
	const events = [...previous, next];
	const latestChecks = new Map<string, ClaudeEvidence>();
	let latestEdit: ClaudeEvidence | undefined;
	for (const event of events) {
		if (event.kind === "edit") latestEdit = event;
		if (event.kind === "check" && event.check)
			latestChecks.set(canonical(event.check), event);
	}
	const retained = new Set(latestChecks.values());
	if (latestEdit) retained.add(latestEdit);
	// The full event files remain available. Bound duplicate command arguments in the
	// observation so the receipt, including its original authorization, can be reopened.
	let recentBytes = 0;
	for (const event of events.slice(-24).reverse()) {
		if (retained.has(event)) continue;
		recentBytes += Buffer.byteLength(JSON.stringify(event));
		if (recentBytes > 256 * 1024) break;
		retained.add(event);
	}
	return events.filter((event) => retained.has(event));
}

export function stopped(
	id: string,
	supervised?: ClaudeStart["supervised"],
): ClaudeObservation {
	return {
		executionId: id,
		seq: 0,
		state: "stopped",
		managedExecutionStopped: true,
		...(supervised ? { supervised } : {}),
	};
}
