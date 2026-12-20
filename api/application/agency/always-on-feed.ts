import { reportsForMessage } from "../../domains/dialogue";
import { notesMentioned } from "eumenes-agency/agenda";
import type { LookPass } from "./always-on-looks";
import type { Database } from "bun:sqlite";
import type { OutboxEvent } from "../../domains/conversation";
import type { Message } from "../../domains/conversation/contracts";
import { imageReferenceText } from "../../domains/conversation";
import type { AgendaHearing } from "./always-on-heard";
import { noteRef, ROUTED_WAIT_MS, type AgendaScope } from "./always-on-scope";
import { recoverAgendaScope } from "./always-on-recovery";
import { keepPosition } from "./always-on-position";
import { withheldIds } from "./always-on-recall";
import { cancelThinking } from "./always-on-thinking";
import type { AgencyHostDeps } from "./host-types";

/** Words of the host's own (its speech, the notes it showed) are not exchanges to learn from. */
const own = (id: string) =>
	id.startsWith("agency:") || id.startsWith("agency-note:");

/**
 * A message as the agent reads it: its words with the images they refer to. Null when it is not words of the talk (an
 * artifact, a note the host showed, something the memory blocked or the user took back).
 */
export function wordsOf(
	deps: AgencyHostDeps,
	db: Database,
	messageId: string,
): { message: Message; text: string } | null {
	const source = deps.conversation.sourceInTransaction(db, messageId);
	if (
		source.state !== "available" ||
		source.message.presentation === "artifact" ||
		withheldIds(deps, db, [messageId]).size > 0 ||
		// A specialist session took or said it: the session answers, not the agent (§4.1).
		(deps.sessionMessagesInTransaction?.(db, [messageId]).size ?? 0) > 0
	)
		return null;
	const m = source.message;
	if (
		m.id.startsWith("agency-note:") ||
		(m.role !== "user" && m.role !== "assistant")
	)
		return null;
	const images = deps.conversation
		.imageReferencesInTransaction(db, m.id)
		.filter((ref) => withheldIds(deps, db, [ref.messageId]).size === 0);
	const text = [m.text, imageReferenceText(images)].filter(Boolean).join("\n");
	return text.trim() ? { message: m, text } : null;
}

/**
 * One change of the conversation reaches the agent: the user's words (they call off the step out and go to the reply
 * being written), the reply (once the user has heard it), a correction (the old line and what rests on it are
 * forgotten) or a retraction.
 */
export function feedAgenda(input: {
	deps: AgencyHostDeps;
	c: AgendaScope;
	event: OutboxEvent;
	at: number;
	hearing: AgendaHearing;
	forget(c: AgendaScope, refs: readonly string[]): void;
	/** Shows notes the adopted reply `runId` showed (after the read). */
	show(c: AgendaScope, noteIds: readonly string[], runId: string): void;
	/** A reply is in the conversation: the exchange is complete (the records writer reads it, behind the talk). */
	exchanged(c: AgendaScope): void;
	/** The words a Live session said of the lines it was handed: they carry those lines' resource chips. */
	linked(c: AgendaScope, messageId: string, workRefs: readonly string[]): void;
}) {
	const { deps, c, event, at, hearing } = input;
	if (event.kind === "retracted") {
		hearing.drop(c, event.sourceId);
		input.forget(c, [event.sourceId]);
		c.generation++;
		c.controller?.abort();
		return;
	}
	const words = deps.store.read((db) => wordsOf(deps, db, event.sourceId));
	if (!words || own(words.message.id)) return;
	const { message: m, text } = words;
	let id = m.id;
	if (event.kind === "corrected") {
		// The corrected words replace the old ones and what was derived from them.
		hearing.drop(c, m.id);
		input.forget(c, [m.id]);
		id = `${m.id}:c${event.seq}`;
	}
	const when = Date.parse(m.createdAt) || at;
	if (m.role === "user") {
		// What the agent was saying is said: the user answers it.
		hearing.flush(c, when);
		c.generation++;
		cancelThinking(c);
		// The plan and the line out now are for words before these: called off.
		c.controller?.abort();
		// Restoring a conversation is not a new opportunity.
		delete c.follow.pending;
		delete c.follow.source;
		delete c.follow.digOnly;
		const before = c.agent.view();
		if (!before.said.some((s) => s.id === id)) c.follow.source = id;
		c.agent.observe({ id, who: "user", text, at: when });
		// New words and corrections must wake an idle plan even when no dig is allowed.
		if (c.follow.source && !before.planDue) c.agent.infoChanged(at);
		// Steering delivers only text. Taking a caption here would mark the whole message
		// handled before the queued reply could read its images.
		if (
			event.kind !== "corrected" &&
			!m.attachments?.length &&
			c.reply &&
			!c.reply.included.has(m.id)
		)
			c.steering?.send(m.id);
		c.revision++;
		c.touched = at;
		return;
	}
	const reported = deps.store
		.read((db) => reportsForMessage(db, c.id, m.id))
		.filter((r) => r.scope === c.scope);
	if (reported.length) c.agent.commitReports(m.id, reported, when);
	const readRefs = m.runId
		? (c.readNotes.get(m.runId)?.map((id) => "note:" + id) ?? [])
		: [];
	const calls = m.runId ? c.calls.get(m.runId) : undefined;
	const shows = m.runId ? c.shows.get(m.runId) : undefined;
	if (m.runId) {
		c.calls.delete(m.runId);
		c.reportDrafts.delete(m.runId);
		c.readNotes.delete(m.runId);
		c.shows.delete(m.runId);
		c.given.delete(m.runId);
		c.noteSearchReplies.delete(m.runId);
	}
	// What a Live session says of the lines handed to it is its own transcript: the work behind them shows there.
	if (c.routed.size && m.attribution?.namespace === "live-voice") {
		const waiting = [...c.routed.values()].filter(
			(line) => at - line.at < ROUTED_WAIT_MS,
		);
		c.routed.clear();
		const refs = [...new Set(waiting.flatMap((line) => line.findings))];
		if (refs.length) input.linked(c, m.id, refs);
	}
	c.revision++;
	c.touched = at;
	// The reply is said when the user has heard it: the agent's gaps run from there, and the plan sees it then.
	hearing.appeared(c, { id: m.id, at: when, own: false }, (saidAt) => {
		// Forgotten while it was read: the agent is not told of it.
		if (!deps.store.read((db) => wordsOf(deps, db, m.id))) return;
		c.agent.observe({
			id,
			who: "reply",
			text,
			at: saidAt,
			refs: [...readRefs, ...reported.map((r) => r.resultRef)],
			...(calls ? { calls } : {}),
		});
		for (const note of notesMentioned(text, c.notes.map(noteRef)))
			c.agent.noteUsed(note, saidAt);
		// The exchange is processed: the plan sees it at once.
		c.agent.infoChanged(Math.max(at, saidAt));
		c.revision++;
		input.exchanged(c);
	});
	if (m.runId && shows?.length) input.show(c, shows, m.runId);
}

type FeedHost = {
	deps: AgencyHostDeps;
	convs: Map<string, AgendaScope>;
	persisted: Map<string, number>;
	recovering: Set<string>;
	on(): boolean;
	now(): number;
	refresh(c: AgendaScope, pass?: LookPass): Promise<void>;
	invalidate(c: AgendaScope): void;
	/** Reads the outbox up to its head into the agents (synchronously). */
	feedEvents(): void;
	collect(): Promise<void>;
	save(): Promise<void>;
	syncBusy(): void;
	dispose(c: AgendaScope): void;
};

export async function pumpAgendaHost(input: FeedHost) {
	const { deps, convs, recovering, persisted, on, now } = input;
	if (!on()) return;
	for (const id of recovering) {
		const c = convs.get(id);
		if (c) recoverAgendaScope(deps, c, now());
		recovering.delete(id);
	}
	const epochs = deps.store.read((db) => deps.state!.epochsInTransaction(db));
	const pass: LookPass = {};
	// A copy: a scope of a new epoch leaves the map while the others are looked at.
	for (const c of Array.from(convs.values())) {
		if ((epochs.get(c.id) ?? 0) !== c.epoch) {
			// A new epoch is a new record; where reading the conversation stopped is carried over.
			keepPosition(deps, c.id, c.recordsSeq);
			input.invalidate(c);
			input.dispose(c);
			convs.delete(c.id);
			persisted.delete(c.id);
		} else await input.refresh(c, pass);
	}
	input.feedEvents();
	await input.collect();
	await input.save();
	input.syncBusy();
}
