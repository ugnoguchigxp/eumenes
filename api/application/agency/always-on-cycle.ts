import type { Database } from "bun:sqlite";
import {
	keepDecisionInputs,
	memoryInputCurrent,
} from "./always-on-plan-memory";
import { observeSpeech, observeStep, rejection } from "./always-on-observation";
import {
	RESEARCH_RETRY_MS,
	type AgendaTicket,
	type StepOutcome,
} from "eumenes-agency/agenda";
import { getLogger } from "../../infrastructure/logger";
import { toErrorCode } from "../../infrastructure/error-code";
import { assignmentNoteId, assignmentVersion } from "./assignment-references";
import { appendAssistantMessage } from "./speech";
import { currentInput } from "./input";
import { adoptNoteSearch, noteInputsCurrent } from "./note-provenance";
import { agendaSettingsKey } from "./always-on-settings";
import {
	deliverSpeak,
	startNoteDocument,
	speechId,
	spokenMessageId,
	SPEECH_BUSY,
	startResearch,
	workRoot,
} from "./always-on-flow";
import type { AgendaHearing } from "./always-on-heard";
import {
	keepNotes,
	noteFromResult,
	withNoteDocument,
} from "./always-on-memory";
import { holdNote, noteRef, type AgendaScope } from "./always-on-scope";
import { researchThought, stepThoughts, think } from "./always-on-thoughts";
import { holdAwayMaterial } from "./always-on-presence";
import type { ScopePatch } from "./always-on-checkpoint";
import {
	baseRef,
	type AgendaNote,
	type AgendaResearchTicket,
} from "../../domains/dialogue";
import type { AgencyHostDeps } from "./host-types";
import {
	assignmentViews,
	workObservation,
	type WorkObservation,
} from "./work-observation";
import {
	goalNote,
	goalNoteId,
	offerGoalItems,
	type GoalWorkView,
} from "./goal-assignments";

const log = getLogger("agency");

type CycleHost = {
	deps: AgencyHostDeps;
	convs: Map<string, AgendaScope>;
	on(): boolean;
	now(): number;
	busy(c: AgendaScope): boolean;
	/** Whether the conversation's background work waits now (a Collaboration session runs in it). */
	paused(c: AgendaScope): boolean;
	digest(): string;
	save(): Promise<boolean>;
	active(): string | null;
	/** The user's newest sign (`always-on-presence.ts`); null: none yet. */
	lastSign?(): number | null;
	refresh(c: AgendaScope): Promise<void>;
	hearing: AgendaHearing;
	/** Resolves when the user of the scope is free again (true), or the scope or the host is gone (false). */
	idle(c: AgendaScope): Promise<boolean>;
};
type ResultHost = Pick<CycleHost, "deps" | "convs" | "now"> & {
	conv(id: string): AgendaScope;
	saveInTransaction(db: Database, patch: Map<string, ScopePatch>): void;
	collected(): void;
};

/**
 * The research that waits to start (none while one runs). It starts even while the user types, is answered or
 * listens: the agent holds its plan and its own words itself then, and what was asked for does not wait for a pause.
 */
export function researchWaiting(c: AgendaScope) {
	const view = c.agent.view();
	return view.researching
		? ""
		: view.items
				.filter((i) => i.kind === "research" && i.status === "open")
				.map((i) => i.id)
				.join(" ");
}

/**
 * Whether the agent owes this conversation something it took on: an assignment or research waiting or running, or a
 * report not told yet. Such a conversation steps even when it is not the one on screen, so work asked there starts
 * and its result is told there (a conversation the agent only talks in steps while it is the active one).
 * A drafted report still counts while it waits for its speech time.
 */
export function keepsPromise(c: AgendaScope) {
	return (
		c.tickets.length > 0 ||
		c.agent
			.view()
			.items.some(
				(i) =>
					(i.status === "open" || i.status === "doing") &&
					(i.kind === "research" || (i.kind === "talk" && i.promised)),
			)
	);
}

/**
 * Whether a step of the scope has something to do now: the active conversation, and either nobody typing or being
 * answered, or research that waits and was not tried yet while they are (one step for each set of waiting research:
 * what that step could not start waits for the pause).
 */
/** Whether the conversation's background work waits now (a Collaboration session runs in it). */
export const pausedIn = (
	deps: Pick<AgencyHostDeps, "pausedConversations">,
	db: Database,
	conversationId: string,
) => deps.pausedConversations?.(db).has(conversationId) ?? false;

export function mayStep(host: CycleHost, c: AgendaScope) {
	if (
		!host.on() ||
		host.convs.get(c.id) !== c ||
		(c.id !== host.active() && !keepsPromise(c))
	)
		return false;
	if (host.paused(c)) return false;
	if (!host.busy(c)) return true;
	const waiting = researchWaiting(c);
	return waiting !== "" && waiting !== c.triedWhileBusy;
}

/**
 * A step says only what was promised (and plans nothing) off screen, or while a returned assignment waits for its
 * work report. The timer for the next step reads the same view.
 */
export const stepsPromisedOnly = (
	c: AgendaScope,
	active: string | null,
	work: () => WorkObservation | null,
) => c.id !== active || work()?.reportPending === true;

/**
 * One step of the agenda agent now (or right after the one running): the agent plans, starts research and picks what
 * to say as its rules allow; the host hands its tickets over. Resolves when the tickets are handled and saved.
 */
export async function runAgendaStep(host: CycleHost, c: AgendaScope) {
	const { deps, convs, on, now, busy, digest, active } = host;
	if (c.stepping) {
		c.again = true;
		return;
	}
	c.stepping = true;
	let signal: AbortSignal | undefined;
	try {
		do {
			c.again = false;
			if (!mayStep(host, c)) break;
			await host.refresh(c);
			if (!mayStep(host, c)) break;
			const generation = c.generation;
			const ordinal = deps.store.read((db) =>
				deps.conversation.latestOrdinalInTransaction(db, c.id),
			);
			const before = digest();
			// Whether the step ran for the conversation on screen: what it wrote is for that screen. A step off screen
			// wrote only what was promised there, which is told there wherever the screen is.
			const onScreen = c.id === active();
			const { diagnosis, work } = deps.store.read((db) => ({
				diagnosis: deps.backgroundDiagnostic?.(db, c.id) ?? null,
				work: workObservation(deps, db, c),
			}));
			c.triedWhileBusy = busy(c) ? researchWaiting(c) : "";
			const controller = new AbortController();
			signal = controller.signal;
			c.controller = controller;
			c.revision++;
			let out: StepOutcome;
			c.stepMemory = {};
			try {
				c.stepDiagnostic = diagnosis;
				c.stepWork = work;
				// Let a returned assignment reach its work report before resuming autonomous proposals.
				out = await c.agent.step(
					now(),
					() => ({
						busy: busy(c) || !on(),
						promisedOnly: stepsPromisedOnly(c, active(), () => work),
					}),
					controller.signal,
				);
			} finally {
				c.stepDiagnostic = null;
				c.stepWork = null;
				if (c.controller === controller) c.controller = null;
			}
			c.revision++;
			keepDecisionInputs(c, out);
			observeStep(c, out);
			stepThoughts(c, out);
			const current = () => on() && convs.get(c.id) === c;
			// A line is for the conversation as the step saw it; a user who is busy only delays it.
			const speech = (db: Database) =>
				!current() ||
				pausedIn(deps, db, c.id) ||
				c.generation !== generation ||
				controller.signal.aborted ||
				digest() !== before ||
				agendaSettingsKey(deps.settings.inTransaction(db)) !== before ||
				deps.conversation.latestOrdinalInTransaction(db, c.id) !== ordinal ||
				(diagnosis &&
					deps.backgroundDiagnostic?.(db, c.id)?.digest !== diagnosis.digest) ||
				workObservation(deps, db, c)?.digest !== work?.digest ||
				(onScreen && active() !== c.id)
					? "stale"
					: busy(c)
						? "busy"
						: "ok";
			for (const ticket of out.tickets)
				await handleTicket(host, c, ticket, current, speech);
			c.revision++;
			await host.save().catch((error) =>
				log.warn("agency.checkpoint_failed", {
					reason: toErrorCode(error, "checkpoint_failed"),
				}),
			);
		} while (c.again && convs.get(c.id) === c);
	} catch (error) {
		// Called off (the user spoke, a forget): the next step follows at once. A failing step waits a little.
		if (!signal?.aborted) {
			c.backoffUntil = now() + RESEARCH_RETRY_MS;
			const reason = toErrorCode(error, "agency_cycle_failed");
			log.warn("agency.cycle_failed", { subjectId: c.id, reason });
			think(c, now(), "error", `考えられませんでした（${reason}）`);
		}
	} finally {
		// A step called off started nothing: the research that waited is tried again.
		if (signal?.aborted) c.triedWhileBusy = "";
		c.stepping = false;
		c.controller = null;
	}
}

async function handleTicket(
	host: CycleHost,
	c: AgendaScope,
	ticket: AgendaTicket,
	current: () => boolean,
	speech: (db: Database) => "ok" | "stale" | "busy",
) {
	const { deps, now } = host;
	if (ticket.kind === "research") {
		let outcome: Awaited<ReturnType<typeof startResearch>>;
		try {
			outcome = await startResearch({
				deps,
				c,
				ticket,
				current: (db) => current() && !pausedIn(deps, db, c.id),
				save: host.save,
				now,
			});
		} catch {
			outcome = { status: "failed", code: "agency_research_admission_failed" };
		}
		if (outcome.status === "started") {
			researchThought(c, now(), ticket, "started");
			log.info("agency.research_admitted", {
				subjectId: c.id,
				stepId: ticket.itemId,
				taskId: outcome.taskId,
				operationId: workRoot(
					c,
					c.tickets.find((t) => t.itemId === ticket.itemId)?.id ?? ticket.id,
				),
			});
		} else if (outcome.status === "retry") {
			rejection(c, now(), "admission", "retry");
			log.info("agency.research_retry", {
				subjectId: c.id,
				reason: outcome.code,
				stepId: ticket.id,
			});
			c.agent.researchStarted(ticket.id, false, now());
		} else {
			rejection(c, now(), "admission", "refused");
			if (outcome.refusal !== "repeated") {
				researchThought(c, now(), ticket, "refused");
				log.info("agency.research_unavailable", {
					subjectId: c.id,
					reason: outcome.code,
					stepId: ticket.id,
				});
			}
			c.agent.researchStarted(ticket.id, true, now());
			c.agent.researchReturned({
				ticketId: ticket.id,
				at: now(),
				status: "failed",
				note: null,
			});
			// An assignment that did not start ends here: what would start it is no longer held.
			c.assignments.delete(ticket.itemId);
			// The host's refusal remembers the operation and its evidence. Leaving an autonomous failed item
			// in the agenda would also veto the same request when the model has a new evidence revision.
			if (outcome.refusal && !ticket.requested && !ticket.promised)
				c.agent.forget([ticket.itemId]);
		}
		c.revision++;
		return;
	}
	const promised = c.agent
		.view()
		.items.some(
			(item) =>
				item.id === ticket.itemId && item.kind === "talk" && item.promised,
		);
	const activeWorkRefs = new Set(
		[...c.assignments.values()].flatMap(
			(assignment) => assignment.basisRefs ?? [],
		),
	);
	const speechAllowed = (db: Database) => {
		const state = speech(db);
		if (state !== "ok" || promised) return state;
		const sources =
			deps.state?.pendingWorkSourcesInTransaction?.(db, c.id) ?? [];
		return ticket.refs.some(
			(id) => activeWorkRefs.has(baseRef(id)) || sources.includes(baseRef(id)),
		)
			? "stale"
			: "ok";
	};
	let deliveredAt: number | null = null;
	const plan = c.planInputs.get(ticket.itemId);
	const draft =
		c.draftInput?.itemId === ticket.itemId ? c.draftInput.input : undefined;
	const memory = [plan, draft].filter((input) => input !== undefined);
	for (;;) {
		const at = now();
		try {
			const delivered = await deliverSpeak({
				deps,
				c,
				ticket,
				at,
				current: speechAllowed,
				memory,
			});
			deliveredAt = at;
			observeSpeech(c, ticket, delivered);
			// What it promised, written into the conversation in charge, waits for a welcome back (a Live line is heard
			// by the user speaking with it).
			if (delivered === "appended" && c.id === host.active())
				holdAwayMaterial(c, ticket, spokenMessageId(c, ticket), {
					at,
					lastSign: host.lastSign?.() ?? null,
				});
			break;
		} catch (error) {
			const reason = toErrorCode(error, "agency_delivery_failed");
			// The user began to type or to be answered in the instant before the line was stored: the line is held
			// to the end of that, as the agent holds a line it wrote ahead, and not said if they spoke meanwhile.
			if (reason === SPEECH_BUSY && (await host.idle(c))) continue;
			if (
				reason === "agency_reference_stale" &&
				plan &&
				!deps.store.read((db) => memoryInputCurrent(deps, db, plan))
			) {
				c.agent.forget([ticket.itemId]);
				c.planInputs.delete(ticket.itemId);
			}
			log.warn("agency.delivery_failed", { subjectId: c.id, reason });
			rejection(c, now(), "delivery", "failed");
			break;
		}
	}
	c.revision++;
	if (c.draftInput?.itemId === ticket.itemId) delete c.draftInput;
	if (deliveredAt === null) {
		c.agent.recordDelivery({
			ticketId: ticket.id,
			at: now(),
			status: "failed",
		});
		return;
	}
	// The line is said when the user has heard it: the agent's gaps run from the end of the reading.
	host.hearing.appeared(
		c,
		{ id: spokenMessageId(c, ticket), at: deliveredAt, own: true },
		(saidAt) => {
			c.agent.recordDelivery({
				ticketId: ticket.id,
				at: saidAt,
				status: "succeeded",
			});
			c.revision++;
		},
	);
}

/**
 * Results of the work the agent started come back through the ledger: each is adopted once (the ledger releases
 * its authority), becomes a note, and is told to the agent. A result whose origin was forgotten is discarded.
 */
export async function collectAgendaResults(host: ResultHost) {
	const { deps, now, conv, saveInTransaction, collected } = host;
	if (!deps.state) return;
	observeAssignments(host);
	// A failure of the goals' side does not hold back the results of the user's other assignments.
	try {
		await collectGoalWork(host);
	} catch (error) {
		log.warn("agency.goal_work_failed", {
			reason: toErrorCode(error, "goal_work_failed"),
		});
	}
	const results = deps.store.read((db) => deps.state!.resultsInTransaction(db));
	if (!results.length) return;
	type Adopted = {
		c: AgendaScope;
		ticketId: string;
		agentTicketId: string;
		itemId: string;
		status: "succeeded" | "failed";
		note: AgendaNote | null;
		reported: boolean;
	};
	const adopted: Adopted[] = [];
	const discarded: { c: AgendaScope; ticket: AgendaResearchTicket }[] = [];
	const handoverDropped: Array<{
		c: AgendaScope;
		ticket: (typeof discarded)[number]["ticket"];
	}> = [];
	const patch = new Map<string, ScopePatch>();
	await deps.store.write((db) => {
		adopted.length = 0;
		discarded.length = 0;
		handoverDropped.length = 0;
		patch.clear();
		let replying: ReadonlySet<string> | undefined;
		for (const r of deps.state!.resultsInTransaction(db)) {
			const c = conv(r.conversationId);
			if (c.epoch !== r.epoch) continue;
			const patchOf = () => {
				let p = patch.get(c.id);
				if (!p) {
					p = { tickets: [...c.tickets], notes: [...c.notes] };
					patch.set(c.id, p);
				}
				return p;
			};
			const ticket = c.tickets.find((t) => t.id === r.ticketId);
			if (
				!ticket ||
				!currentInput(deps, db, { sources: ticket.inputs, complete: true }) ||
				(ticket.noteSearch && !noteInputsCurrent(deps, db, ticket.inputs))
			) {
				deps.state!.cancelInTransaction(db, r.rootId);
				deps.state!.returnedInTransaction(db, r.rootId);
				if (ticket) {
					const p = patchOf();
					p.tickets = p.tickets.filter((t) => t.id !== ticket.id);
					(p.closedItems ??= new Set()).add(ticket.itemId);
					discarded.push({ c, ticket });
				}
				continue;
			}
			const completion =
				ticket.assignment &&
				"completionMessage" in r &&
				typeof r.completionMessage === "string"
					? r.completionMessage
					: undefined;
			// An immediate result follows the receipt or answer already being written in that conversation.
			if (completion && (replying ??= deps.busyConversations(db)).has(c.id))
				continue;
			if (r.cancel) deps.state!.cancelInTransaction(db, r.rootId);
			const taken = deps.state!.returnedInTransaction(db, r.rootId);
			const done =
				taken && (r.workStatus === "succeeded" || r.workStatus === "partial");
			if (
				!done &&
				r.workStatus === "interrupted" &&
				isPersonTerminalInterrupt(r.summary)
			) {
				const p = patchOf();
				p.tickets = p.tickets.filter((t) => t.id !== ticket.id);
				(p.closedItems ??= new Set()).add(ticket.itemId);
				handoverDropped.push({ c, ticket });
				continue;
			}
			// A result with nothing usable in it is a failure, not "done".
			let note = done
				? noteFromResult({
						id:
							assignmentNoteId(c, ticket) ??
							`n${crypto.randomUUID().slice(0, 8)}`,
						ticket,
						summary: r.summary,
						at: now(),
					})
				: null;
			// Freeze the full body in the same transaction as adoption, before bounding the checkpoint preview.
			if (note && deps.noteDocuments) {
				const id = startNoteDocument(deps, db, c.id, note);
				adoptNoteSearch(deps, db, c.id, ticket, note, id);
				deps.goalResearchNoteInTransaction?.(db, {
					id,
					conversationId: c.id,
					title: note.title,
					summary: note.summary,
					markdown: note.markdown,
					refs: ticket.refs,
					sources: ticket.inputs,
				});
				note = withNoteDocument(note, id);
			}
			const good = note !== null;
			const p = patchOf();
			p.tickets = p.tickets.filter((t) => t.id !== ticket.id);
			if (note) p.notes = keepNotes([...p.notes, note]);
			if (note && completion) {
				appendAssistantMessage(deps, db, {
					conversationId: c.id,
					messageId: speechId(c, `report:${ticket.id}`),
					text: completion,
					at: note.at,
					ticket: { findingWorkRefs: [ticket.id] },
					input: { sources: ticket.inputs, complete: true },
				});
				(p.closedItems ??= new Set()).add(ticket.itemId);
			}
			adopted.push({
				c,
				ticketId: ticket.id,
				agentTicketId: ticket.agentTicketId,
				itemId: ticket.itemId,
				status: good ? "succeeded" : "failed",
				note,
				reported: !!(note && completion),
			});
		}
		if (patch.size) saveInTransaction(db, patch);
	});
	// Committed: the volatile state follows (a rolled-back write above leaves the scopes as they were).
	for (const { c, ticket } of discarded) {
		c.tickets = c.tickets.filter((t) => t.id !== ticket.id);
		c.assignments.delete(ticket.itemId);
		c.observed.delete(ticket.id);
		c.agent.forget([ticket.itemId]);
		c.agent.infoChanged(now());
		c.revision++;
		c.kick();
	}
	for (const a of adopted) {
		log.info("agency.research_settled", {
			subjectId: a.c.id,
			stepId: a.itemId,
			operationId: workRoot(a.c, a.ticketId),
			outcome: a.status,
			phase: a.reported ? "reported" : "result",
		});
		a.c.tickets = a.c.tickets.filter((t) => t.id !== a.ticketId);
		// An assignment ends with its result: the agent's item holds what came of it.
		a.c.assignments.delete(a.itemId);
		a.c.observed.delete(a.ticketId);
		if (a.note) {
			holdNote(a.c, keepNotes([...a.c.notes, a.note]));
		}
		const at = now();
		think(
			a.c,
			at,
			"researched",
			a.note
				? `${a.note.title}: ${a.note.summary}`
				: "調べものは結果を得られませんでした",
		);
		a.c.agent.researchReturned({
			ticketId: a.agentTicketId,
			at,
			status: a.status,
			note: a.note ? noteRef(a.note) : null,
		});
		if (a.reported && a.note) a.c.agent.noteUsed(a.note.id, at);
		// A ticket the running agent does not know (a restart took its item) leaves the item waiting: the
		// agent asks again, and the result is told then.
		const waiting = a.c.agent
			.view()
			.items.find((i) => i.id === a.itemId && i.status === "open");
		if (waiting) {
			if (a.reported) a.c.agent.forget([a.itemId]);
			else a.c.finished.set(a.itemId, { status: a.status, note: a.note });
		}
		a.c.revision++;
		a.c.kick();
	}
	for (const { c, ticket } of handoverDropped) {
		c.tickets = c.tickets.filter((t) => t.id !== ticket.id);
		c.assignments.delete(ticket.itemId);
		c.observed.delete(ticket.id);
		c.agent.assignmentEnded({
			itemId: ticket.itemId,
			at: now(),
			status: "dropped",
		});
		c.agent.infoChanged(now());
		c.revision++;
		c.kick();
	}
	collected();
}

const PERSON_TERMINAL_INTERRUPT_CODES = new Set([
	"interrupted_by_person",
	"superseded_by_manual",
	"stopped_by_person",
]);

export function isPersonTerminalInterrupt(summary: string): boolean {
	try {
		const parsed = JSON.parse(summary) as Record<string, unknown> | null;
		if (!parsed || typeof parsed !== "object") return false;
		const nested = parsed.output as Record<string, unknown> | undefined;
		const code =
			(typeof parsed.code === "string" ? parsed.code : undefined) ??
			(typeof parsed.reason === "string" ? parsed.reason : undefined) ??
			(nested && typeof nested.reason === "string" ? nested.reason : undefined);
		if (code && PERSON_TERMINAL_INTERRUPT_CODES.has(code)) return true;
		return (
			Array.isArray(parsed.missing) &&
			parsed.missing.some(
				(item) =>
					typeof item === "string" && PERSON_TERMINAL_INTERRUPT_CODES.has(item),
			)
		);
	} catch {
		return false;
	}
}

/** A changed progress or question of an assignment is told to the agent; a question that came or went wakes it. */
function tellObserved(
	c: AgendaScope,
	ticket: AgendaResearchTicket,
	at: number,
	progress: string | null,
	question: string | null,
	version?: string,
) {
	const key = JSON.stringify([progress, question, version]);
	const before = c.observed.get(ticket.id);
	if (before === key) return;
	c.observed.set(ticket.id, key);
	c.agent.assignmentObserved({
		ticketId: ticket.agentTicketId,
		at,
		progress,
		question,
	});
	// Progress alone is shown to the next reply as it is; a question that came or went is the agent's to act on.
	const [, asked, prior] =
		before === undefined ? [null, null, null] : JSON.parse(before);
	if (asked === question && (!question || prior === (version ?? null))) return;
	c.revision++;
	c.kick();
}

/**
 * Registered goals as the agent's assignments: each goal of a conversation becomes its item, what the goal shows now
 * is told to the agent like an assignee's. Handing the report to the agent leaves it pending until message commit.
 * A goal that went (withdrawn, revised, forgotten) ends its item quietly.
 */
async function collectGoalWork(host: ResultHost) {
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
function observeAssignments(host: ResultHost) {
	const { deps, convs, now } = host;
	const seen = deps.store.read((db) =>
		[...convs.values()].flatMap((c) =>
			assignmentViews(deps, db, c).map(({ ticket, view }) => ({
				c,
				ticket,
				progress: view.progress?.summary ?? null,
				version: assignmentVersion(view),
				question:
					view.status === "waiting_user"
						? (view.question?.prompt ?? null)
						: null,
			})),
		),
	);
	for (const { c, ticket, progress, question, version } of seen)
		tellObserved(c, ticket, now(), progress, question, version);
}
