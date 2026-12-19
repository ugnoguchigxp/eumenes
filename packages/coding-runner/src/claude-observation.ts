import type {
	ClaudeEvidence,
	ClaudeObservation,
	ClaudeStart,
} from "./claude-contracts";
import { canonical, optionalJson } from "./storage";
import { join } from "node:path";

// Keep the latest edit and each approved check even when many reads follow.
// The final observation is authoritative, including checks the backend missed between polls.
export function observedEvidence(
	previous: ClaudeEvidence[],
	next: ClaudeEvidence,
	perFile = false,
) {
	const events = [...previous, next];
	const latestChecks = new Map<string, ClaudeEvidence>();
	const latestEdits = new Map<string, ClaudeEvidence>();
	for (const event of events) {
		if (event.kind === "edit")
			latestEdits.set(perFile ? (event.path ?? "") : "", event);
		if (event.kind === "check" && event.check)
			latestChecks.set(canonical(event.check), event);
	}
	const retained = new Set([...latestChecks.values(), ...latestEdits.values()]);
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

export function readToolEvents(root: string, after: number) {
	const events: { seq: number; text: string }[] = [];
	let bytes = 0;
	let next = after;
	for (let seq = after + 1; seq <= after + 128; seq++) {
		const event = optionalJson<{ seq: number; text: string }>(
			join(root, `event-${seq}.json`),
		);
		if (!event) break;
		const excerpt = event.text.slice(0, 4_000);
		bytes += Buffer.byteLength(JSON.stringify(excerpt));
		if (bytes > 30_000) break;
		events.push({ seq, text: excerpt });
		next = seq;
	}
	return { events, next };
}
