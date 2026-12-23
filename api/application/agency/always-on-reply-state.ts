import { relevantNotes } from "eumenes-agency/agenda";
import type { NoteRef, Said } from "eumenes-agency/agenda";
import { estimateJsonTokens } from "../../infrastructure/context-budget";
import { systemContext } from "../../infrastructure/system-context";
import { PASSED_FROM_ACTIVE_WORK } from "../../domains/dialogue";
import { noteRef, type AgendaScope } from "./always-on-scope";
import type { AgencyHostDeps } from "./host-types";
import budget from "./input-budget.json";

/**
 * How much of the agent's state a reply reads (spec/.archived/conversation-input-size-budget-design-2026-11-28.md,
 * sections 14.5 and 15.6). The package writes the state; what it is given and what is kept of it are the host's,
 * bounded by `input-budget.json`. The notes are what the conversation is about, so their summaries are read whole
 * up to the notes' tokens; past that a note keeps its title and the head of its summary, and `note` reads it.
 */
export const REPLY_STATE_BUDGET = budget.replyState;

const clip = (text: string, max: number) =>
	text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;

/**
 * The notes a reply's state lists: the newest and the ones nearest the user's last words (the package's own choice,
 * with the host's counts), and every note the agent itself spoke of lately (one it cannot see is not one it made
 * up). Summaries are kept whole while the list is within its tokens, first the ones the agent spoke of, then the
 * ones nearest the user's words, then the newest; the one the tokens end in is cut there, the others to their heads.
 */
export function replyNotes(
	notes: readonly NoteRef[],
	said: readonly Said[],
): NoteRef[] {
	const { newest, related, tokens, headChars } = REPLY_STATE_BUDGET.notes;
	const lastUser =
		[...said].reverse().find((s) => s.who === "user")?.text ?? "";
	const cited = notes.filter((n) =>
		said
			.slice(-12)
			.some((s) => s.who === "own" && s.refs.includes(`note:${n.id}`)),
	);
	const chosen = relevantNotes(notes, lastUser, newest, related);
	const recent = Math.min(newest, notes.length);
	const listed = [...new Set([...chosen, ...cited])];
	const head = (n: NoteRef) => clip(n.summary, headChars);
	const size = (n: NoteRef, summary: string) =>
		estimateJsonTokens({
			id: n.id,
			title: n.title,
			summary,
			madeMinutesAgo: 0,
		});
	let room = tokens - listed.reduce((sum, n) => sum + size(n, head(n)), 0);
	const kept = new Map<NoteRef, string>();
	for (const n of new Set([
		...cited,
		...chosen.slice(recent),
		...chosen.slice(0, recent),
	])) {
		if (room <= 0) break;
		const more = size(n, n.summary) - size(n, head(n));
		// The one the room ends in keeps as much as is left (a token is a character at most).
		kept.set(n, more <= room ? n.summary : clip(n.summary, headChars + room));
		room -= more;
	}
	return listed.map((n) => ({ ...n, summary: kept.get(n) ?? head(n) }));
}

export function workDocumentTitles(
	deps: Pick<AgencyHostDeps, "state" | "store">,
	conversationId: string,
	ticketIds: readonly string[],
) {
	const titles = new Map<string, string[]>();
	const { state, store } = deps;
	if (!state || !ticketIds.length) return titles;
	const findings = store.read((db) =>
		state.workFindingsInTransaction(db, conversationId, ticketIds),
	);
	for (const { ticketId, kind, label } of findings) {
		if (kind !== "markdown.document") continue;
		titles.set(ticketId, [...(titles.get(ticketId) ?? []), label]);
	}
	return titles;
}

/** Names the work's document beside the report whose read attaches its link to the reply. */
export function replyNoteReferences(
	deps: Pick<AgencyHostDeps, "state" | "store" | "noteDocuments">,
	c: AgendaScope,
) {
	const documents = deps.noteDocuments;
	const visible = documents?.search
		? deps.store.readSnapshot((db) =>
				c.notes.filter(
					(note) =>
						!note.documentId ||
						!documents.search!.provenanceInTransaction(db, note.documentId) ||
						documents.readInTransaction(db, note.documentId),
				),
			)
		: c.notes;
	const titles = workDocumentTitles(
		deps,
		c.id,
		visible.map((n) => n.ticketId),
	);
	const refs = visible.map((note) => {
		const ref = noteRef(note);
		const documents = titles.get(note.ticketId);
		return documents
			? {
					...ref,
					summary: `文書リンク: ${documents.join("、")}\n${ref.summary}`,
				}
			: ref;
	});
	return { titles, notes: replyNotes(refs, c.agent.view().said), visible };
}

/**
 * The state's data as the reply reads it: without what the prompt holds elsewhere (the time is `## State`'s, the
 * memory is read with `read_memory`), and with the research log at its newest entries.
 */
export function replyStateData(state: Record<string, unknown>) {
	const { now: _now, memory: _memory, ...data } = state;
	const log = data.researchLog;
	return Array.isArray(log)
		? { ...data, researchLog: log.slice(-REPLY_STATE_BUDGET.researchLog.count) }
		: data;
}

/** The mark the host puts on words the user added while a reply was being written. */
const ADDED_WORDS_MARK = "（返事を書いている途中に、相手が続けて言いました）";

const filled = (value: unknown) => Array.isArray(value) && value.length > 0;

/** `## State` of the last message names an utterance passed from a work that goes on (the host's line, not the user's). */
function passedFromActiveWork(lastMessage: string) {
	const state = /^## State$([\s\S]*?)(?=^## |(?![\s\S]))/mu.exec(lastMessage);
	// Only the host's line: `- {worker}{mark}` with the work's label, if any, after it. The worker's name is the host's;
	// the label and other lines of `## State` may hold the user's words, so the mark must come before any of them.
	return !!state?.[1]
		?.split("\n")
		.some((line) =>
			new RegExp(
				`^- [^:：「」（）\\n]*${PASSED_FROM_ACTIVE_WORK}(（作業「.*」）)?$`,
				"u",
			).test(line),
		);
}

/**
 * The rules of this reply only (section 14.3): a rule is given when what it speaks of is in the reply's input, by the
 * keys of the agent's state and the host's own mark, never by what the user's words say. The reply's system holds
 * the rules that every reply needs; these stand in `## Rules` of the last message.
 */
export function replyRules(
	state: Record<string, unknown>,
	lastMessage: string,
	/** The history starts after a cut: older exchanges are in `## Summary` only. */
	summarized = false,
): string[] {
	const quiet = (state.quiet ?? {}) as Record<string, unknown>;
	return [
		...(filled(state.experience)
			? [systemContext("dialogue.contexts.agency.rules-experience", {}).trim()]
			: []),
		...(summarized
			? [systemContext("dialogue.contexts.agency.rules-earlier", {}).trim()]
			: []),
		...(filled(state.notes) || filled(state.researchLog)
			? [systemContext("dialogue.contexts.agency.rules-notes", {}).trim()]
			: []),
		...(filled(state.pendingReports)
			? [systemContext("dialogue.contexts.agency.rules-reports", {}).trim()]
			: []),
		...(quiet.speechForMin != null || quiet.pausedForMin != null
			? [quietRule()]
			: []),
		...(state.whileAway
			? [systemContext("dialogue.contexts.agency.rules-away", {}).trim()]
			: []),
		...(lastMessage.includes(ADDED_WORDS_MARK)
			? [systemContext("dialogue.contexts.agency.rules-added-words", {}).trim()]
			: []),
		...(typeof state.askIfFits === "string" && state.askIfFits
			? [systemContext("dialogue.contexts.agency.rules-ask", {}).trim()]
			: []),
		...(filled(state.assignments)
			? [systemContext("dialogue.contexts.agency.rules-assignments", {}).trim()]
			: []),
		...(passedFromActiveWork(lastMessage)
			? [systemContext("dialogue.contexts.agency.rules-passed", {}).trim()]
			: []),
	];
}

/** The rule of the quiet time: with the state while a quiet time runs, and with the result of setting one. */
export const quietRule = () =>
	systemContext("dialogue.contexts.agency.rules-quiet", {}).trim();
