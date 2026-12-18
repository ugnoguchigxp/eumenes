import { assignmentVersion } from "./assignment-references";

import { startNoteDocument } from "./always-on-flow";

import { keepNotes, withNoteDocument } from "./always-on-memory";
import { holdNote, noteRef, type AgendaScope } from "./always-on-scope";
import { think } from "./always-on-thoughts";

import type { ScopePatch } from "./always-on-checkpoint";
import {
	type AgendaNote,
	type AgendaResearchTicket,
} from "../../domains/dialogue";

import {
	assignmentViews,
	terminalAssignmentProgress,
} from "./work-observation";
import {
	goalNote,
	goalNoteId,
	offerGoalItems,
	type GoalWorkView,
} from "./goal-assignments";
import type { ResultHost } from "./always-on-cycle";
/** A changed progress or question of an assignment is told to the agent; a question that came or went wakes it. */
function tellObserved(
	c: AgendaScope,
	ticket: AgendaResearchTicket,
	at: number,
	progress: string | null,
	question: string | null,
	version?: string,
	notice?: { version: string; text: string },
) {
	const key = JSON.stringify([progress, question, version, notice?.version]);
	const before = c.observed.get(ticket.id);
	if (before === key) return;
	c.observed.set(ticket.id, key);
	c.agent.assignmentObserved({
		ticketId: ticket.agentTicketId,
		at,
		progress,
		question,
		notice,
	});
	// Progress alone is shown to the next reply as it is; a question that came or went is the agent's to act on.
	const [, asked, prior] =
		before === undefined ? [null, null, null] : JSON.parse(before);
	if (
		!notice &&
		asked === question &&
		(!question || prior === (version ?? null))
	)
		return;
	c.revision++;
	c.kick();
}

/**
 * Registered goals as the agent's assignments: each goal of a conversation becomes its item, what the goal shows now
 * is told to the agent like an assignee's. Handing the report to the agent leaves it pending until message commit.
 * A goal that went (withdrawn, revised, forgotten) ends its item quietly.
 */
export async function collectGoalWork(host: ResultHost) {
	const { deps, convs, now } = host;
	const work = deps.goalWork;
	if (!work) return;
	const views = deps.store.read((db) => work.viewsInTransaction(db));
	const viewOf = (c: AgendaScope, ticket: AgendaResearchTicket) =>
		views.find(
			({ goalId, revision, conversationId }) =>
				conversationId === c.id &&
				goalId === ticket.goal!.goalId &&
				revision === ticket.goal!.revision,
		);
	const reported: {
		c: AgendaScope;
		ticket: AgendaResearchTicket;
		view: GoalWorkView;
	}[] = [];
	for (const c of convs.values()) {
		if (offerGoalItems(c, views, now())) {
			c.revision++;
			c.kick();
		}
		for (const ticket of c.tickets.filter(({ goal }) => goal)) {
			const view = viewOf(c, ticket);
			if (!view) {
				c.tickets = c.tickets.filter((t) => t !== ticket);
				c.observed.delete(ticket.id);
				c.agent.assignmentEnded({
					itemId: ticket.itemId,
					at: now(),
					status: "dropped",
				});
				c.revision++;
				c.kick();
			} else if (view.report) reported.push({ c, ticket, view });
			else
				tellObserved(
					c,
					ticket,
					now(),
					view.progress,
					view.question?.prompt ?? null,
					view.question?.ref,
				);
		}
	}
	if (!reported.length) return;
	const adopted: {
		c: AgendaScope;
		ticket: AgendaResearchTicket;
		note: AgendaNote;
	}[] = [];
	const patch = new Map<string, ScopePatch>();
	await deps.store.write((db) => {
		adopted.length = 0;
		patch.clear();
		const current = work.viewsInTransaction(db);
		for (const { c, ticket, view } of reported) {
			const id = goalNoteId(view);
			if (!current.some((item) => item.report && goalNoteId(item) === id))
				continue;
			const existing = c.notes.find((item) => item.id === id);
			let note = existing ?? goalNote(ticket, view, now());
			if (!existing && deps.noteDocuments)
				note = withNoteDocument(note, startNoteDocument(deps, db, c.id, note));
			const p = patch.get(c.id) ?? {
				tickets: [...c.tickets],
				notes: [...c.notes],
			};
			patch.set(c.id, p);
			p.tickets = p.tickets.filter((t) => t.id !== ticket.id);
			if (!existing) p.notes = keepNotes([...p.notes, note]);
			adopted.push({ c, ticket, note });
		}
		host.saveInTransaction(db, patch);
	});
	for (const { c, ticket, note } of adopted) {
		c.tickets = c.tickets.filter((t) => t.id !== ticket.id);
		c.observed.delete(ticket.id);
		if (!c.notes.some((item) => item.id === note.id))
			holdNote(c, keepNotes([...c.notes, note]));
		const at = now();
		think(c, at, "researched", `${note.title}: ${note.summary}`);
		c.agent.researchReturned({
			ticketId: ticket.agentTicketId,
			at,
			status: "succeeded",
			note: noteRef(note),
		});
		c.revision++;
		c.kick();
	}
}

/**
 * What each running assignment's owner shows now (its progress, a question for the user), told to the agent when it
 * changes: the agent's state shows it to every reply, and a new question is the agent's to ask.
 */
export function observeAssignments(host: ResultHost) {
	const { deps, convs, now } = host;
	const seen = deps.store.read((db) =>
		[...convs.values()].flatMap((c) =>
			assignmentViews(deps, db, c).map(({ ticket, view }) => {
				const terminal =
					view.terminalAttempt && !view.result
						? terminalAssignmentProgress(deps, db, c.id, view.terminalAttempt)
						: null;
				return {
					c,
					ticket,
					progress: terminal?.progress ?? view.progress?.summary ?? null,
					notice: terminal?.milestone,
					version: assignmentVersion(view),
					question:
						view.status === "waiting_user"
							? (view.question?.prompt ?? null)
							: null,
				};
			}),
		),
	);
	for (const { c, ticket, progress, question, version, notice } of seen)
		tellObserved(c, ticket, now(), progress, question, version, notice);
}
