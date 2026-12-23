import {
	reportedResultsInTransaction,
	reportMessageInTransaction,
	reportsForMessage,
} from "../../domains/dialogue";
import { SAID_KEPT } from "eumenes-agency/agenda";
import { classifyInterruptedWork } from "./restart-classification";
import { noteRef, type AgendaScope } from "./always-on-scope";
import type { AgencyHostDeps } from "./host-types";
import { workRoot } from "./work-observation";
import { wordsOf } from "./always-on-words";

/**
 * Reconcile the saved research tickets with the work ledger after a restart: a ticket whose work is gone (the start
 * never committed, or it was revoked) is dropped, one whose work still runs or whose result is not yet taken stays.
 * Pending speech was never saved, so nothing is said twice; the agent asks again for what it still owes.
 */
export function recoverAgendaScope(
	deps: AgencyHostDeps,
	c: AgendaScope,
	now: number,
) {
	if (!deps.state) return;
	for (const item of c.agent.view().items) {
		const ref = item.report;
		if (!ref) continue;
		const id = deps.store.read((db) =>
			reportMessageInTransaction(db, {
				conversationId: c.id,
				scope: c.scope,
				ref,
			}),
		);
		if (id && c.agent.commitReports(id, [ref], now)) c.revision++;
	}
	// Completed talk items are omitted from checkpoints. Rebuild the shared-note state from saved reports.
	const notes = new Map(c.notes.map((note) => [`note:${note.id}`, note]));
	const reported = deps.store.read((db) =>
		reportedResultsInTransaction(db, c.id, c.scope, [...notes.keys()]),
	);
	for (const { resultRef, resultRevision } of reported) {
		const note = notes.get(resultRef);
		if (note && noteRef(note).revision === resultRevision)
			c.agent.noteUsed(note.id, now);
	}
	const pendingItems = new Set(c.agent.view().items.map((item) => item.id));
	const alive = deps.store.read((db) =>
		c.tickets.filter((t) => {
			// A goal's ticket has no work of its own: it lasts while the agent's item does.
			if (
				(t.goal && pendingItems.has(t.itemId)) ||
				(t.pendingAdmission && pendingItems.has(t.itemId))
			)
				return true;
			const rootId = workRoot(c, t.id);
			if (!deps.state!.workActiveInTransaction(db, rootId)) return false;
			return (
				classifyInterruptedWork({
					kind: "readonly_research",
					started: true,
					executionId: rootId,
				}).disposition !== "interrupted_terminal"
			);
		}),
	);
	if (alive.length !== c.tickets.length) {
		c.tickets = alive;
		c.revision++;
	}
	c.touched = now;
}

/**
 * A new scope reads the conversation it joins: its latest messages, with the times they were said. The agent keeps its
 * words in working memory only, and a restart of the server is not a new conversation for the user; without this the
 * agent planned from an empty talk and knew neither what it had asked nor when it last spoke. The agent's own lines
 * come back as its words (`reply`).
 */
export function recallConversation(
	deps: AgencyHostDeps,
	c: AgendaScope,
	now: number,
) {
	const quiet = { ...c.agent.view().quiet };
	const recent = deps.conversation.get(c.id).messages;
	// As many words as the agent keeps (what is not words of the talk does not count).
	const read = deps.store
		.read((db) =>
			recent.flatMap((m) => {
				const words = wordsOf(deps, db, m.id);
				return words && c.agent.available([m.id])
					? [
							{
								...words,
								refs: reportsForMessage(db, c.id, m.id).map((r) => r.resultRef),
							},
						]
					: [];
			}),
		)
		.slice(-SAID_KEPT);
	for (const { message: m, text, refs } of read) {
		const at = Date.parse(m.createdAt);
		if (!Number.isFinite(at)) continue;
		c.agent.observe({
			id: m.id,
			refs,
			who: m.role === "user" ? "user" : "reply",
			text,
			at,
		});
	}
	// The user's old words do not end a quiet they asked for after them.
	if (
		quiet.speechUntil !== null &&
		quiet.speechUntil > now &&
		c.agent.view().quiet.speechUntil === null
	)
		c.agent.setQuiet({
			scope: "speech",
			minutes: (quiet.speechUntil - now) / 60_000,
			at: now,
		});
}
