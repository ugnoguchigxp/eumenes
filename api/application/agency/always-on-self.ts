import type { Database } from "bun:sqlite";
import { estimateTextTokens } from "../../domains/inference";
import { avatarPresentation } from "../../domains/settings";
import {
	appearanceLines,
	changedPresentation,
	preferenceLine,
	preferenceSpan,
	recentChoices,
	factLines,
} from "../../domains/dialogue";
import type { AgencyHostDeps } from "./host-types";
import type { AgendaScope } from "./always-on-scope";

export function speechSelf(
	deps: AgencyHostDeps,
	db: Database,
	c: AgendaScope,
	now: number,
) {
	const selected = avatarPresentation(deps.settings.inTransaction(db).general);
	const said = c.agent.view().said;
	const conversation = deps.conversation;
	const span = preferenceSpan(conversation, db, c.id, now);
	const eligible = recentChoices(
		conversation,
		db,
		span?.first,
		said.filter((s) => s.who !== "user").map((s) => s.id),
	);
	const user = said.findLast(
		(s) =>
			s.who === "user" &&
			conversation.imageReferencesInTransaction(db, s.id).length,
	);
	const view = deps.memory.agentFacts?.view(
		db,
		c.id,
		user ? { p: user.id } : {},
	);
	const sources: string[] = [];
	const lines = [
		...appearanceLines(selected, view?.enabled),
		preferenceLine(
			eligible.size,
			changedPresentation(span, eligible, selected),
		),
	];
	if (view)
		factLines(view).forEach((line, i) => {
			if (estimateTextTokens([...lines, line].join("\n")) > 1800) return;
			lines.push(line);
			sources.push(view.facts[i]!.source);
		});
	return {
		sources,
		text: lines.join("\n"),
		current: (db: Database, at: number) => {
			if (
				selected !== avatarPresentation(deps.settings.inTransaction(db).general)
			)
				return false;
			if (view && !deps.memory.agentFacts?.current(db, view)) return false;
			return (
				!eligible.size ||
				span?.first === preferenceSpan(conversation, db, c.id, at)?.first
			);
		},
	};
}
