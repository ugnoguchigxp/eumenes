import type { ExecutionReference } from "../../tool-runtime";
import type { WebNoteBriefing } from "../contracts";
import policy from "./policy.json";

/**
 * How deep a research goes is the researcher's own call (spec web-note-auto-depth-2026-11-28): the first turn looks it
 * up and ends with a verdict line; the host runs a second turn only on that verdict, within its time limits. Nothing
 * of this reaches the conversation agent.
 */

/** The sections of the researcher's SKILL, one for each turn; the text before the first is shared by all. */
export const SECTIONS = {
	first: "【下調べ】",
	deepen: "【深掘り】",
	thorough: "【リサーチ】",
} as const;
export type Section = keyof typeof SECTIONS;

/**
 * The instructions of one turn: the shared part and that turn's section. Instructions without the sections (an
 * older SKILL revision) are used whole for the first turn, and offer no second one.
 */
export function turnInstructions(
	instructions: string,
	section: Section,
): string | null {
	const lines = instructions.split("\n");
	const at = (marker: string) => lines.findIndex((l) => l.trim() === marker);
	const starts = Object.values(SECTIONS)
		.map(at)
		.filter((i) => i >= 0);
	if (starts.length === 0) return section === "first" ? instructions : null;
	const own = at(SECTIONS[section]);
	if (own < 0) return null;
	const end = Math.min(...starts.filter((i) => i > own), lines.length);
	return [
		...lines.slice(0, Math.min(...starts)),
		...lines.slice(own + 1, end),
	].join("\n");
}

export type Verdict = {
	depth: "not_needed" | "deepen" | "thorough";
	reason?: string;
};
const VERDICT =
	/^深掘り[:：]\s*(不要|要|詳しく)\s*(?:[—―ー\-－:：]+\s*(.*))?$/u;

/** How many of the last non-empty lines are looked at for the verdict (the researcher may add a closing line). */
const VERDICT_TAIL = 3;

/**
 * The first turn's verdict (a line among its last few, Markdown marks aside) and the note without that line. A
 * missing or unreadable line is no deeper look, and the text is the note as it is.
 */
export function splitVerdict(text: string): { note: string; verdict: Verdict } {
	const lines = text.trimEnd().split("\n");
	const tail: number[] = [];
	for (let i = lines.length - 1; i >= 0 && tail.length < VERDICT_TAIL; i--)
		if (lines[i]!.trim()) tail.push(i);
	for (const i of tail) {
		const line = lines[i]!.trim()
			.replace(/^[-*]\s+/u, "")
			.replace(/[*_`]/gu, "")
			.trim();
		const match = VERDICT.exec(line);
		if (!match) continue;
		const note = [...lines.slice(0, i), ...lines.slice(i + 1)]
			.join("\n")
			.trimEnd();
		const reason = match[2]?.trim().slice(0, 200) || undefined;
		const depth =
			match[1] === "不要"
				? "not_needed"
				: match[1] === "詳しく"
					? "thorough"
					: "deepen";
		return {
			note,
			verdict:
				depth === "not_needed"
					? { depth }
					: { depth, ...(reason ? { reason } : {}) },
		};
	}
	return { note: text, verdict: { depth: "not_needed" } };
}

/**
 * What the host hands the researcher with a request the user asked for: the user's words (a `message` reference) and
 * the conversation's notes (`result` references: the title as the label, the summary as the preview). Other
 * references (an assignment's resources) are not research material.
 */
export function briefingOf(
	references: readonly ExecutionReference[] | undefined,
): WebNoteBriefing | undefined {
	// Only the conversation's own message the host attached is the user's words (not a resource an assignment names).
	const words = references
		?.find(
			(r) =>
				r.kind === "message" &&
				r.owner === "conversation" &&
				r.ref.startsWith("message:"),
		)
		?.preview.trim();
	const notes = (references ?? [])
		.filter((r) => r.kind === "result" && r.ref.startsWith("note:"))
		.slice(0, policy.knownNotesMax)
		.map((r) => ({
			title: r.label.slice(0, 80),
			summary: r.preview.slice(0, 200),
		}));
	if (!words && notes.length === 0) return undefined;
	return {
		...(words
			? { userWords: [...words].slice(0, policy.userWordsMaxChars).join("") }
			: {}),
		...(notes.length ? { knownNotes: notes } : {}),
	};
}

/** The material after the request, as the researcher's instructions name it. */
export function briefingText(briefing: WebNoteBriefing | undefined): string {
	const parts: string[] = [];
	if (briefing?.userWords) parts.push(`利用者の言葉:\n${briefing.userWords}`);
	if (briefing?.knownNotes?.length)
		parts.push(
			`前に調べたメモ（題と要約）:\n${briefing.knownNotes
				.map((n) => `- ${n.title} — ${n.summary}`)
				.join("\n")}`,
		);
	return parts.map((p) => `\n\n${p}`).join("");
}
