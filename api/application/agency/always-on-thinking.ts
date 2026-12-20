import type { StepOutcome } from "eumenes-agency/agenda";
import { sha256Hex } from "../../infrastructure/digest";
import type { AgendaScope } from "./always-on-scope";
import type { NextCheck } from "./background-plan";
import type { AgencyHostDeps } from "./host-types";
import {
	captureEvidence,
	evidenceCurrent,
	type Evidence,
} from "./always-on-thinking-evidence";

export const THINK_INTERVAL_MS = 5 * 60_000;

type WorkingNote = {
	key: string;
	text: string;
	origin?: NextCheck & { assessment: string };
	recent: NextCheck[];
	stopped?: NextCheck;
	seen: Set<string>;
	pending?: Evidence;
};
type Candidate = {
	key: string;
	text: string | null;
	next: NextCheck | null;
	continuing: boolean;
	evidence: Evidence;
};

/** Local to one live scope. Only activity, time and outcome are public. */
export type Thinking = {
	nextAt: number;
	last?: { at: number; result: "updated" | "declined" | "unchanged" };
	note?: WorkingNote;
	candidate?: Candidate;
	records?: string;
	running?: boolean;
};

export function cancelThinking(c: AgendaScope) {
	const state = c.thinking;
	const active = state.running || state.note?.pending;
	delete state.note;
	delete state.candidate;
	delete state.records;
	delete state.running;
	if (active && !c.closed.signal.aborted) c.thoughtsChanged();
}

/** Timers and status may look repeatedly. Only entering an ordinary plan consumes a continuation. */
export function validateContinuation(
	deps: AgencyHostDeps,
	c: AgendaScope,
	at: number,
) {
	const note = c.thinking.note;
	if (note?.pending && !evidenceCurrent(deps, c, note.pending, at)) {
		delete c.thinking.note;
		c.thoughtsChanged();
	}
}

export function planningNote(
	deps: AgencyHostDeps,
	c: AgendaScope,
	prompt: string,
	screen: string | null,
	understanding: string | null | undefined,
) {
	const data = JSON.parse(prompt);
	if (data.review || data.refusedLastDig) return;
	const state = c.thinking;
	const { key, evidence } = captureEvidence(
		deps,
		c,
		data,
		screen,
		understanding,
	);
	if (!evidence.input.complete || state.note?.key !== key) delete state.note;
	const note = state.note;
	const continuing = !!note?.pending;
	if (note) delete note.pending;
	return {
		prompt: note
			? JSON.stringify({
					...data,
					previousCheck: note.text,
					...(continuing
						? {
								checkOrigin: note.origin,
								...(note.recent.length ? { recentChecks: note.recent } : {}),
							}
						: {}),
					stoppedCheck: note.stopped,
				})
			: prompt,
		hold(text: string | null, next: NextCheck | null) {
			if (state.running)
				state.candidate = { key, text, next, continuing, evidence };
		},
	};
}

/** Called only after adoption and checkpoint. No failed or interrupted attempt enters the set. */
export function finishThinking(
	deps: AgencyHostDeps,
	c: AgendaScope,
	out: StepOutcome,
	at: number,
) {
	const state = c.thinking;
	const plan = out.plan;
	if (!plan || (!state.running && !plan.goalWork)) return;
	const candidate = state.candidate;
	if (
		candidate &&
		(candidate.text || state.note) &&
		!evidenceCurrent(deps, c, candidate.evidence, at)
	) {
		delete state.note;
		if (candidate.next) return;
		delete state.candidate;
	}
	state.last = {
		at,
		result:
			plan.added.length || plan.dropped.length
				? "updated"
				: plan.rejected.length
					? "declined"
					: "unchanged",
	};
	if (!state.candidate || plan.trigger === "reconsideration" || plan.goalWork)
		return;
	const { key, text, next, continuing, evidence } = state.candidate;
	if (!text && !state.note) return;
	const note: WorkingNote = state.note ?? {
		key,
		text: text!,
		recent: [],
		seen: new Set<string>(),
	};
	state.note = note;
	if (text) note.text = text;
	if (
		!text ||
		!next ||
		plan.added.length ||
		plan.dropped.length ||
		plan.rejected.length ||
		out.tickets.length
	) {
		if (continuing && !text && !note.stopped) {
			const last = note.recent.at(-1) ?? note.origin;
			if (last) note.stopped = { change: last.change, question: last.question };
		}
		return;
	}
	const pair = sha256Hex(JSON.stringify([next.change, next.question]));
	if (note.seen.has(pair)) {
		note.stopped = next;
		return;
	}
	note.seen.add(pair);
	if (!continuing) {
		note.origin = { assessment: text, ...next };
		note.recent = [];
	} else {
		note.recent = [...note.recent.slice(-1), next];
	}
	note.pending = evidence;
}
