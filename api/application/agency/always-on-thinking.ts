import type { StepOutcome } from "eumenes-agency/agenda";
import { sha256Hex } from "../../infrastructure/digest";
import type { AgendaScope } from "./always-on-scope";

export const THINK_INTERVAL_MS = 5 * 60_000;

type WorkingNote = { key: string; text: string };

/** Local to one live scope. Only the time and the outcome are public. */
export type Thinking = {
	nextAt: number;
	last?: { at: number; result: "updated" | "declined" | "unchanged" };
	note?: WorkingNote;
	candidate?: WorkingNote;
};

/** Reuse a conclusion only with the same visible evidence. Never feed a memo to a tool or the conversation. */
export function planningNote(
	c: AgendaScope,
	prompt: string,
	evidence: string[],
) {
	const data = JSON.parse(prompt);
	// Keep every input field by default. Time, the focus label, and the dig
	// flag can change between checks without invalidating their evidence.
	const inputs = { ...data };
	delete inputs.now;
	delete inputs.lastFocus;
	delete inputs.nothingToSay;
	delete inputs.quiet;
	const key = sha256Hex(
		JSON.stringify([
			c.generation,
			c.forgetSeq,
			c.planMemory?.version,
			inputs,
			c.stepWork?.digest,
			c.stepDiagnostic?.digest,
			evidence,
		]),
	);
	const state = c.thinking;
	if (state.note?.key !== key) delete state.note;
	return {
		prompt: state.note
			? JSON.stringify({ ...data, previousCheck: state.note.text })
			: prompt,
		hold(text: string | null) {
			if (text) state.candidate = { key, text };
		},
	};
}

export function finishThinking(
	c: AgendaScope,
	plan: NonNullable<StepOutcome["plan"]>,
	at: number,
) {
	const state = c.thinking;
	state.last = {
		at,
		result:
			plan.added.length || plan.dropped.length
				? "updated"
				: plan.rejected.length
					? "declined"
					: "unchanged",
	};
	if (state.candidate) state.note = state.candidate;
	else delete state.note;
}
