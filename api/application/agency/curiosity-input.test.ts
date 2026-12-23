import { expect, test } from "bun:test";
import { findResearchGaps } from "eumenes-world-model";
import { NOW, SCOPE } from "../../domains/world/test/fixture";
import {
	type AgendaResearchTicket,
	waitingGoalItems,
} from "../../domains/dialogue/contracts/agency-always-on";
import { curiosityConversations, goalWaitingAt } from "./curiosity-input";
import type { AgendaScope } from "./always-on-scope";

test("a verified waiting goal's display ticket does not claim the idle slot for active work", () => {
	const goal = { goalId: "registered", revision: 2 };
	const ticket: AgendaResearchTicket = {
		id: "ticket",
		itemId: "research",
		agentTicketId: "request",
		revisionId: "version",
		question: "registered question",
		at: NOW,
		refs: [],
		inputs: [],
		goal,
	};
	const item = {
		id: ticket.itemId,
		status: "doing",
		kind: "research",
		promised: true,
	};
	const attention = {
		busy: () => false,
		paused: () => false,
		goalWaiting: (g: typeof goal) =>
			g.goalId === goal.goalId && g.revision === 2,
	};
	const read = (tickets: AgendaResearchTicket[], items = [item]) =>
		curiosityConversations(
			[
				{
					tickets,
					agent: { view: () => ({ items }) },
				} as unknown as AgendaScope,
			],
			attention,
		);
	expect(waitingGoalItems([ticket])).toBeNull();
	expect(read([ticket])).toBe("clear");
	expect(read([{ ...ticket, goal: { ...goal, revision: 1 } }])).toBe(
		"promised",
	);
	expect(read([{ ...ticket, pendingAdmission: true }])).toBe("promised");
	expect(read([ticket, { ...ticket, goal: undefined }])).toBe("promised");
	expect(read([ticket], [item, { ...item, id: "another-request" }])).toBe(
		"promised",
	);
	const report = { ...item, kind: "talk", report: "saved-report" };
	expect(read([ticket], [report])).toBe("promised");
});

test("an unstarted recheck yields the slot until its recorded time", () => {
	const waiting = {
		phase: "waiting",
		dueAtMs: NOW + 1,
		needsEnqueue: false,
		currentWorkId: null,
	} as const;
	expect(goalWaitingAt(waiting, NOW)).toBe(true);
	expect(goalWaitingAt(waiting, NOW + 1)).toBe(false);
	expect(goalWaitingAt({ ...waiting, dueAtMs: null }, NOW + 1)).toBe(true);
	expect(goalWaitingAt({ ...waiting, needsEnqueue: true }, NOW)).toBe(false);
	expect(goalWaitingAt({ ...waiting, currentWorkId: "owned-work" }, NOW)).toBe(
		false,
	);
	expect(goalWaitingAt({ ...waiting, phase: "ready" }, NOW)).toBe(false);
});

test("CU0: satisfying a World condition does not settle the relationship's need for measurement", () => {
	const value = { kind: "number", value: 1100, unit: "ms" };
	const edge = {
		id: "relation",
		revision: 1,
		from: "A",
		to: "B",
		relation: "causes",
		status: "active",
		causalEligible: true,
		condition: {
			kind: "expression",
			expression: { kind: "compare", key: "event", op: "eq", value },
		},
	};
	function gaps(observations: unknown[]) {
		const result = findResearchGaps({
			contractVersion: 1,
			scope: SCOPE,
			authorized: true,
			edges: [edge],
			asOf: NOW,
			maxAgeMs: 1000,
			observations,
			currentVersions: [{ observationId: "sample", version: "1" }],
		});
		if (!result.ok) throw new Error(JSON.stringify(result));
		return result.value.gaps.map((g) => g.kind);
	}
	const sample = {
		observationId: "sample",
		key: "event",
		value,
		observedAt: NOW,
		priority: 1,
		version: "1",
	};
	expect(gaps([])).toContain("CONDITION_UNKNOWN");
	expect(gaps([{ ...sample, version: "0" }])).toContain("CONDITION_UNKNOWN");
	expect(gaps([sample])).not.toContain("CONDITION_UNKNOWN");
	expect(gaps([sample])).toContain("MEASUREMENT_MISSING");
});
