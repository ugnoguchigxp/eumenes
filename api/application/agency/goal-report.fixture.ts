import type { AgendaNote } from "../../domains/dialogue";
import type { setupMemory } from "../../domains/memory/test/memory.fixture";
import { deliverSpeak, spokenMessageId } from "./always-on-flow";
import type { AgendaScope } from "./always-on-scope";
import {
	goalNote,
	type GoalWorkPort,
	type GoalWorkView,
} from "./goal-assignments";
import type { AgencyHostDeps } from "./host-types";

export function reportSpeech(
	fixture: Pick<
		Awaited<ReturnType<typeof setupMemory>>,
		"store" | "conversation"
	> & { memory?: Awaited<ReturnType<typeof setupMemory>>["memory"] },
	work: GoalWorkPort,
	view: GoalWorkView,
	note?: AgendaNote,
) {
	const at = Date.parse("2026-10-13T12:00:01Z");
	const refs = [view.sourceMessageId];
	const report =
		note ??
		goalNote(
			{
				id: "research",
				itemId: "work",
				agentTicketId: "research",
				revisionId: "goal",
				question: view.text,
				at,
				refs,
				inputs: [],
				goal: { goalId: view.goalId, revision: view.revision },
			},
			view,
			at,
		);
	const c = {
		id: view.conversationId,
		scope: "s",
		notes: [report],
		retired: [],
		shown: new Set(),
		agent: { view: () => ({ said: [] }) },
		proposals: new Map(),
		routed: new Map(),
	} as unknown as AgendaScope;
	const ticket = {
		id: "speak",
		kind: "speak" as const,
		itemId: "talk",
		itemKind: "talk" as const,
		utterance: view.report!.text,
		emotion: null,
		noteId: report.id,
		refs: ["note:" + report.id, ...refs],
		at,
	};
	const deps = {
		store: fixture.store,
		conversation: fixture.conversation,
		memory: fixture.memory ?? {
			status: () => ({ enabled: false, healthy: true }),
		},
		state: {
			claimDispatchInTransaction: () => true,
			staleSourcesInTransaction: () => [],
			linkFindingsInTransaction: () => {},
		},
		goalWork: work,
		recordSpokeInTransaction: () => {},
	} as unknown as AgencyHostDeps;
	return {
		messageId: spokenMessageId(c, ticket),
		note: report,
		send: (options: Partial<AgencyHostDeps> = {}, id = ticket.id) =>
			deliverSpeak({
				deps: { ...deps, ...options },
				c,
				ticket: { ...ticket, id },
				at,
				current: () => "ok",
			}),
	};
}
