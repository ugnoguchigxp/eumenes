import { scopeControl } from "./initiative-control";
import { planningClock } from "./always-on-follow-up";
import { agencyStatusSchema } from "../../domains/dialogue/contracts";
import { pausedIn, stepsPromisedOnly } from "./always-on-cycle";
import {
	agendaInterval,
	agendaReady,
	type AgendaScope,
} from "./always-on-scope";
import { recentScreens } from "./always-on-screens";
import { workObservation } from "./work-observation";
import type { AgencyHostDeps } from "./host-types";

interface AgendaStatusInput {
	deps: AgencyHostDeps;
	convs: Map<string, AgendaScope>;
	active(): string | null;
	display(): { id: string; until: number } | null;
	now(): number;
}

export function buildAgendaStatus(input: AgendaStatusInput, id: string) {
	const { deps, convs, active, display, now } = input;
	const c = convs.get(id);
	const view = c?.agent.view();
	const at = now();
	const actionsEnabled = deps.settings.get().agency.actions?.enabled ?? true;
	const agenda =
		c && view
			? deps.store.read((db) => {
					const until = (n: number | null) => (n !== null && n > at ? n : null);
					const control = scopeControl(db, id, at);
					const pausedUntil = until(view.quiet.allUntil);
					const pausedBy = !agendaReady(deps)
						? "unavailable"
						: pausedIn(deps, db, id)
							? "collaboration"
							: pausedUntil !== null || control.all
								? "quiet"
								: null;
					const promisedOnly =
						control.experience ||
						stepsPromisedOnly(c, active(), () => workObservation(deps, db, c));
					const clock = planningClock(c, at, {
						busy: c.busy,
						speechStopped: control.speech,
						promisedOnly,
					});
					const next =
						pausedBy || c.stepping ? null : c.agent.nextPlanAt(at, clock);
					const thinking =
						!pausedBy &&
						!c.busy &&
						!promisedOnly &&
						(!!c.thinking.running ||
							(!!c.thinking.note?.pending &&
								next !== null &&
								next <= at &&
								c.backoffUntil <= at));
					return {
						thinking,
						waitingForAnswer: view.awaitingUserAnswer,
						pausedBy,
						pausedUntil,
						speechQuietUntil: until(view.quiet.speechUntil),
						speechStopped: control.speech,
						nextPlanAt: next === null ? null : Math.max(next, c.backoffUntil),
						lastRejection: c.lastRejection ?? null,
						lastPlan: c.thinking.last ?? null,
					};
				})
			: null;
	return agencyStatusSchema.parse({
		conversationId: id,
		activeConversationId: active(),
		displayedConversationId:
			display() && display()!.until > now() ? display()!.id : null,
		displayExpiresAt: display()?.until ?? null,
		actionsEnabled,
		tracked: !!c,
		busy: !!c?.controller,
		idle: c
			? {
					blockedBy: c.busy ? "busy" : null,
					unanswered: view!.unanswered,
					level: 0,
					nextIntervalSec: agendaInterval(
						deps.settings.get().agency.speechIntervalSec,
					),
				}
			: null,
		agenda,
		counts: {
			interests: deps.settings.get().agency.interests.length,
			openIntents: view
				? view.items.filter((i) => i.status === "open" || i.status === "doing")
						.length
				: 0,
			inFlight: c?.tickets.length ?? 0,
		},
		// Kept for a while after the work ends: a short assignment still opens its screen when the Web reads late.
		assignments: c ? recentScreens(c, now()) : [],
	});
}
