export {
	keepNote,
	restoreNoteDocuments,
	startNoteDocument,
	prepareNoteDisplay,
	logChipLinkFailure,
	logNoteDisplayFailure,
} from "./always-on-documents";
import type { Database } from "bun:sqlite";
import { emotionName, type InputContext } from "eumenes-agency";
import {
	RESEARCH_RETRY_MS,
	researchTtlMs,
	wordsSinceAsked,
	type AgendaTicket,
} from "eumenes-agency/agenda";
import {
	baseRef,
	reportMessageInTransaction,
	commitReportInTransaction,
	reportHandoff,
	saveDevelopmentRecord,
	type AgendaNote,
	type AgendaResearchTicket,
} from "../../domains/dialogue";
import type { ExecutionReference } from "../../domains/tool-runtime";
import { sha256Hex } from "../../infrastructure/digest";
import { currentInput, referencedInput } from "./input";
import { appendAssistantMessage, persistSpeech } from "./speech";
import { currentReview } from "./development-records";
import {
	citableNotes,
	noteRef,
	seenRefs,
	type AgendaScope,
} from "./always-on-scope";
import {
	isTransientStoreError,
	toErrorCode,
} from "../../infrastructure/error-code";
import { getLogger } from "../../infrastructure/logger";
import type { AgencyHostDeps } from "./host-types";
import {
	adoptedSpeechInput,
	memoryInputCurrent,
} from "./always-on-plan-memory";
import { prepareResearch } from "./research-admission";
import {
	briefingProvenance,
	isWebNoteResearch,
	noteInputsCurrent,
} from "./note-provenance";
import { openScreen } from "./always-on-screens";
import {
	GOAL_ASSIGNEE,
	goalTicket,
	goalNoteId,
	isGoalNote,
	type GoalWorkView,
} from "./goal-assignments";

export { researchRevision } from "./research-admission";

const log = getLogger("agency");

export const workRoot = (c: AgendaScope, ticketId: string) =>
	`agency:${c.scope}:${ticketId}`;

const RESEARCH_REFUSALS_KEPT = 100;
const RETRYABLE = new Set([
	"agency_checkpoint_stale",
	"agency_dispatch_interval",
]);
const START_REFUSALS = new Set([
	"agency_approval_required",
	"agency_action_budget",
	"agency_capability_unavailable",
	"agency_research_unavailable",
	"agency_execution_unavailable",
	"agency_origin_stale",
	"agency_reference_stale",
	"request_conflict",
]);

type ResearchTicket = Extract<AgendaTicket, { kind: "research" }>;

/** How long work the user asked a toolchain for may run: the longest a toolchain's own run is allowed (two hours). */
export const ASSIGNMENT_TTL_MS = 2 * 60 * 60 * 1000;
type SpeakTicket = Extract<AgendaTicket, { kind: "speak" }>;

export type ResearchOutcome =
	| { status: "started"; taskId?: string }
	| { status: "retry"; code: string }
	| { status: "failed"; code: string; refusal?: "recorded" | "repeated" };

function researchReceipt(deps: AgencyHostDeps, c: AgendaScope, id: string) {
	try {
		return deps.store.read((db) =>
			deps.state!.workReceiptInTransaction(db, workRoot(c, id)),
		);
	} catch {
		return "unknown";
	}
}

function markResearchAccepted(
	c: AgendaScope,
	held: AgendaResearchTicket,
	ticket: ResearchTicket,
	now: number,
): ResearchOutcome {
	delete held.pendingAdmission;
	held.agentTicketId = ticket.id;
	c.agent.researchStarted(ticket.id, true, now);
	c.revision++;
	return { status: "started" };
}

/** How many of the conversation's notes a requested research is told of (title and summary). */
const BRIEFED_NOTES = 5;
/** The longest user's words a requested research is handed. */
const BRIEFED_WORDS_CHARS = 1000;
const briefed = (references: ExecutionReference[]) =>
	references.length ? { references } : {};

/**
 * What a research the user asked for is handed, read when its ticket is made and kept with it (the start must match
 * the saved ticket, as an assignment's references do): the user's words it rests on and the titles and summaries of the
 * conversation's newest notes (not to look them up again). The agent's own research is handed neither.
 *
 * The words are what the user said since their words were last taken up, up to the ticket's own (`wordsSinceAsked`,
 * the range the agent reads when a request meets its own research): what to look into, how far and as of when may be
 * spread over a request and the answers to the agent's questions after it, and are the researcher's to read (spec
 * web-note-auto-depth-2026-11-28 §12).
 */
export function researchBriefing(
	deps: Pick<AgencyHostDeps, "conversation" | "memory">,
	db: Database,
	c: Pick<AgendaScope, "id" | "notes" | "agent">,
	ticket: Pick<ResearchTicket, "refs">,
	onSources?: (words: readonly string[], notes: readonly AgendaNote[]) => void,
): ExecutionReference[] {
	const userWords = (ref: string) => {
		const source = deps.conversation.sourceInTransaction(db, ref);
		return source.state === "available" &&
			source.message.role === "user" &&
			source.message.conversationId === c.id &&
			!deps.memory.isBlockedInTransaction?.(db, ref)
			? { ref, source }
			: null;
	};
	const last = ticket.refs
		.map(userWords)
		.filter((w) => w !== null)
		.at(-1);
	const said = c.agent.view().said;
	const lastId = said.find((s) => baseRef(s.id) === last?.ref)?.id;
	const earlier =
		last && lastId !== undefined
			? [
					...new Set(
						wordsSinceAsked(said, c.notes, lastId)
							.map(baseRef)
							.filter((ref) => ref !== last.ref),
					),
				]
					.map(userWords)
					.filter((w) => w !== null)
			: [];
	const words = last ? [...earlier, last] : [];
	// Past the limit the oldest words give way first; one that does not fit keeps its start.
	const kept: string[] = [];
	const keptWords: string[] = [];
	let room = BRIEFED_WORDS_CHARS;
	for (const w of [...words].reverse()) {
		if (room <= 0) break;
		const chars = [...w.source.message.text.trim()];
		if (!chars.length) continue;
		kept.unshift(chars.slice(0, room).join(""));
		keptWords.push(w.ref);
		room -= chars.length + 1;
	}
	const text = kept.join("\n");
	const notes = [...c.notes]
		.sort((a, b) => b.at - a.at)
		.slice(0, BRIEFED_NOTES);
	onSources?.(keptWords, notes);
	return [
		...(last && text
			? [
					{
						ref: `message:${last.ref}`.slice(0, 160),
						owner: "conversation",
						id: last.ref.slice(0, 160),
						revision: sha256Hex(
							words.map((w) => `${w.ref}:${w.source.revision}`).join("\n"),
						).slice(0, 160),
						digest: sha256Hex(text),
						label: "利用者の言葉",
						kind: "message" as const,
						preview: text,
					},
				]
			: []),
		...notes.map((n) => ({
			ref: `note:${n.id}`.slice(0, 160),
			owner: "agency",
			id: n.id.slice(0, 160),
			revision: String(n.at),
			digest: sha256Hex(`${n.title}\n${n.summary}`),
			label: n.title.slice(0, 200),
			kind: "result" as const,
			preview: [...n.summary].slice(0, 2000).join(""),
		})),
	];
}

export async function startResearch(input: {
	deps: AgencyHostDeps;
	c: AgendaScope;
	ticket: ResearchTicket;
	/** The origin is still current (inside the writer). */
	current(db: Database): boolean;
	save(): Promise<boolean>;
	now(): number;
}): Promise<ResearchOutcome> {
	const { deps, c, ticket } = input;
	if (!deps.state)
		return { status: "failed", code: "agency_research_unavailable" };
	const finished = c.finished.get(ticket.itemId);
	if (finished) {
		c.finished.delete(ticket.itemId);
		c.agent.researchStarted(ticket.id, true, input.now());
		c.agent.researchReturned({
			ticketId: ticket.id,
			at: input.now(),
			status: finished.status,
			note: finished.note ? noteRef(finished.note) : null,
		});
		c.revision++;
		return { status: "started" };
	}
	// A registered goal runs on its own: its item is held as the goal's ticket, and nothing is started.
	if (ticket.delegatedTo === GOAL_ASSIGNEE) {
		const held = c.tickets.find((t) => t.itemId === ticket.itemId && t.goal);
		if (held) return markResearchAccepted(c, held, ticket, input.now());
		const item = c.agent.view().items.find((i) => i.id === ticket.itemId);
		let views: readonly GoalWorkView[];
		try {
			views = deps.goalWork
				? deps.store.read((db) => deps.goalWork!.viewsInTransaction(db))
				: [];
		} catch {
			// The goals could not be read now: the item waits and is issued again, nothing is told.
			return { status: "retry", code: "agency_goal_unreadable" };
		}
		const made = goalTicket(ticket, item?.text ?? ticket.text, views, c.id);
		// The goal went before its item was issued (withdrawn, revised, forgotten): the item ends without a word.
		if (!made) {
			c.agent.assignmentEnded({
				itemId: ticket.itemId,
				at: input.now(),
				status: "dropped",
			});
			c.revision++;
			return { status: "retry", code: "agency_goal_gone" };
		}
		c.tickets.push(made);
		return markResearchAccepted(c, made, ticket, input.now());
	}
	// Work the user asked a toolchain for: what it needs to start was kept when the user asked (`delegate`).
	const assignment = ticket.delegatedTo
		? c.assignments.get(ticket.itemId)
		: undefined;
	const taken = c.tickets.find((t) => t.itemId === ticket.itemId);
	const deadline =
		(taken?.at ?? ticket.at) +
		(assignment ? ASSIGNMENT_TTL_MS : researchTtlMs(ticket));
	const receipt = taken ? researchReceipt(deps, c, taken.id) : "missing";
	if (taken && receipt === "accepted")
		return markResearchAccepted(c, taken, ticket, input.now());
	if (receipt === "unknown" && input.now() + RESEARCH_RETRY_MS < deadline)
		return { status: "retry", code: "agency_research_receipt_unavailable" };
	const item = c.agent
		.view()
		.items.find((candidate) => candidate.id === ticket.itemId);
	const prepared = deps.store.read((db) =>
		prepareResearch(
			deps,
			db,
			citableNotes(c),
			{ ...ticket, text: item?.text ?? ticket.text },
			// A research rests on what the agent has seen lately. An assignment rests on the user's words it was asked in
			// (the item's refs), and the resources it names are checked by their owner: nothing unrelated may end it.
			assignment
				? (assignment.basisRefs ?? [])
				: seenRefs(deps, c, input.now()),
			assignment?.revisionId,
			assignment?.basisInputs,
		),
	);
	const discard = (held: AgendaResearchTicket | undefined) => {
		if (!held) return;
		c.tickets = c.tickets.filter((t) => t !== held);
		c.revision++;
	};
	const fail = (code: string, held = taken): ResearchOutcome => {
		discard(held);
		c.researchRefusals.set(prepared.key, {
			key: prepared.key,
			code,
			sources: prepared.context.complete ? prepared.context.sources : [],
		});
		while (c.researchRefusals.size > RESEARCH_REFUSALS_KEPT)
			c.researchRefusals.delete(c.researchRefusals.keys().next().value!);
		return { status: "failed", code, refusal: "recorded" };
	};
	const previous = c.researchRefusals.get(prepared.key);
	if (previous) {
		discard(taken);
		return { status: "failed", code: previous.code, refusal: "repeated" };
	}
	if (receipt === "unknown") return fail("agency_research_receipt_unavailable");
	if (taken && (receipt === "closed" || !taken.pendingAdmission))
		return fail("agency_origin_stale");
	if (ticket.delegatedTo && !assignment)
		return fail("agency_capability_unavailable");
	if (!prepared.revisionId)
		return fail(
			assignment
				? "agency_capability_unavailable"
				: "agency_no_research_capability",
		);
	if (prepared.reason) return fail(prepared.reason);
	const plan = c.planInputs.get(ticket.itemId);
	if (plan && !deps.store.read((db) => memoryInputCurrent(deps, db, plan)))
		return fail("agency_reference_stale");
	if (input.now() >= deadline) return fail("agency_research_admission_expired");
	if (taken && taken.revisionId !== prepared.revisionId) {
		discard(taken);
		return { status: "failed", code: "agency_capability_unavailable" };
	}
	const held: AgendaResearchTicket = taken ?? {
		id: ticket.id,
		itemId: ticket.itemId,
		agentTicketId: ticket.id,
		revisionId: prepared.revisionId,
		question: ticket.text,
		at: ticket.at,
		refs: [...ticket.refs],
		inputs: [
			...new Set([...prepared.context.sources, ...(plan?.sources ?? [])]),
		],
		pendingAdmission: true,
		...(assignment
			? {
					assignment: true as const,
					references: structuredClone(assignment.references),
					...(assignment.details
						? { details: structuredClone(assignment.details) }
						: {}),
				}
			: {}),
	};
	if (!taken && !assignment) {
		const trackBriefing =
			isWebNoteResearch(held) && !!deps.noteDocuments?.search;
		const briefing = deps.store.readSnapshot((db) => {
			let supplemental: ReturnType<typeof briefingProvenance> | undefined;
			const references = ticket.requested
				? researchBriefing(deps, db, c, ticket, (words, notes) => {
						if (trackBriefing)
							supplemental = briefingProvenance(deps, db, words, notes);
					})
				: [];
			const inputs = [
				...new Set([...held.inputs, ...(supplemental?.sources ?? [])]),
			];
			const stale =
				trackBriefing &&
				(supplemental?.stale || !noteInputsCurrent(deps, db, inputs));
			return {
				references,
				inputs,
				stale,
				complete: supplemental?.complete ?? true,
			};
		});
		if (briefing.stale) return fail("agency_reference_stale");
		Object.assign(held, briefed(briefing.references));
		if (trackBriefing) {
			held.inputs = briefing.inputs;
			held.noteSearch = {
				...deps.conversation.ownerScope(),
				complete: briefing.complete,
			};
		}
	}
	if (!taken) c.tickets.push(held);
	held.agentTicketId = ticket.id;
	/** The toolchain took the work just now: its screen (if the user's request has one) is told to the Web. */
	const started = () => {
		if (assignment?.adapterRef)
			openScreen(c, {
				assignment: ticket.itemId,
				adapterRef: assignment.adapterRef,
				at: input.now(),
			});
		return markResearchAccepted(c, held, ticket, input.now());
	};
	c.revision++;
	try {
		// Another change of the conversation may move the checkpoint meanwhile: save again, at once.
		let saved = false;
		for (let attempt = 0; attempt < 5 && !saved; attempt++)
			saved = await input.save();
		if (!saved) throw new Error("agency_checkpoint_stale");
		const taskId = await deps.store.write((db) => {
			if (!input.current(db) || !c.tickets.includes(held))
				throw new Error("agency_origin_stale");
			if (
				!currentInput(deps, db, { sources: held.inputs, complete: true }) ||
				(held.noteSearch && !noteInputsCurrent(deps, db, held.inputs)) ||
				(plan && !memoryInputCurrent(deps, db, plan))
			)
				throw new Error("agency_reference_stale");
			return deps.state!.startInTransaction(db, {
				rootId: workRoot(c, held.id),
				conversationId: c.id,
				epoch: c.epoch,
				ticketId: held.id,
				revisionId: held.revisionId,
				question: held.question,
				// The agent stops waiting for research after this; the work does not outlive it. An assignment runs as
				// long as its toolchain allows (the owner ends it and reports the end).
				deadline,
				...(assignment
					? {
							assignment: true,
							references: held.references ?? [],
							source: assignment.source,
							...(held.details ? { details: held.details } : {}),
						}
					: held.references
						? { references: held.references }
						: {}),
				sourceRefs: held.inputs,
				// Pacing is the agent's rule; the ledger only fences the epoch (budgets stay in the actions).
				outboundIntervalMs: 0,
			});
		});
		started();
		return { status: "started", taskId: taskId ?? undefined };
	} catch (error) {
		const code = toErrorCode(error, "agency_research_failed");
		if (code === "request_conflict") return fail(code, held);
		const receipt = researchReceipt(deps, c, held.id);
		if (receipt === "accepted") return started();
		let retry: string | undefined;
		if (receipt === "unknown") retry = "agency_research_receipt_unavailable";
		if (receipt === "missing") {
			if (isTransientStoreError(error)) retry = "agency_store_busy";
			else if (RETRYABLE.has(code)) retry = code;
		}
		if (retry) {
			if (input.now() + RESEARCH_RETRY_MS < deadline)
				return { status: "retry", code: retry };
			return fail("agency_research_admission_expired", held);
		}
		if (assignment && !START_REFUSALS.has(code)) {
			log.warn(
				"agency.assignment_admission_failed",
				{
					runId: assignment.source.runId,
					subjectId: c.id,
					stepId: held.id,
					toolchainId: held.revisionId,
					reason: code,
				},
				error,
			);
		}
		return fail(
			START_REFUSALS.has(code) ? code : "agency_research_failed",
			held,
		);
	}
}

/** The user began to type, to speak or to be read to in the instant before a line was stored: the line is held. */
export const SPEECH_BUSY = "agency_busy";

/** The message of a line the agent says on its own. */
export const speechId = (c: AgendaScope, ticketId: string) =>
	`agency:${c.scope}:${ticketId}`;

export const spokenMessageId = (c: AgendaScope, ticket: SpeakTicket) =>
	speechId(
		c,
		ticket.developmentReview
			? "development-review:" + ticket.developmentReview
			: isGoalNote(ticket.noteId)
				? "report:" + ticket.noteId
				: ticket.reportRefs?.length
					? "report:" + sha256Hex(JSON.stringify(ticket.reportRefs))
					: ticket.id,
	);

/** Speaks one line of the agent: the same message id, Live routing and receipts as every agency utterance. */
export async function deliverSpeak(input: {
	deps: AgencyHostDeps;
	c: AgendaScope;
	ticket: SpeakTicket;
	at: number;
	memory?: readonly InputContext[];
	/**
	 * Inside the writer: the origin is still current (`stale` when not), and the user can be spoken to (`busy` while
	 * they type, are answered or are read to).
	 */
	current(db: Database): "ok" | "stale" | "busy";
}): Promise<"appended" | "routed"> {
	const { deps, c, ticket, at } = input;
	const messageId = spokenMessageId(c, ticket);
	const delivered = await deps.store.write((db) => {
		const state = input.current(db);
		if (state === "busy") throw new Error(SPEECH_BUSY);
		if (state !== "ok") throw new Error("agency_origin_stale");
		const review = ticket.developmentReview
			? currentReview(deps, db, c, ticket.developmentReview)
			: null;
		if (ticket.developmentReview && !review)
			throw new Error("agency_origin_stale");
		const ref = ticket.reportRefs?.[0];
		const key = ref ? { conversationId: c.id, scope: c.scope, ref } : null;
		if (ref && key) {
			const note = c.notes.find((n) => n.id === ticket.noteId);
			const pending = c.agent
				.view()
				.items.find((item) => item.id === ticket.itemId)?.report;
			if (
				ticket.reportRefs?.length !== 1 ||
				!note ||
				!pending ||
				pending.requestId !== ref.requestId ||
				ref.resultRef !== "note:" + note.id ||
				ref.resultRevision !== noteRef(note).revision ||
				!ticket.refs.includes(ref.resultRef)
			)
				throw new Error("agency_reference_stale");
			if (reportHandoff(db, c.id, c.scope, messageId)) return "routed" as const;
			const existing = reportMessageInTransaction(db, key);
			if (existing) {
				if (existing !== messageId) throw new Error("report_already_saved");
				return "appended" as const;
			}
		}
		const report = isGoalNote(ticket.noteId)
			? deps.goalWork
					?.viewsInTransaction(db)
					.find(
						(v) =>
							v.conversationId === c.id &&
							v.report &&
							goalNoteId(v) === ticket.noteId,
					)
			: undefined;
		if (
			isGoalNote(ticket.noteId) &&
			(!report ||
				!ticket.refs.includes("note:" + ticket.noteId) ||
				c.routed.has(messageId))
		)
			throw new Error("agency_origin_stale");
		const context: InputContext = referencedInput(deps, db, citableNotes(c), [
			...ticket.refs,
			...seenRefs(deps, c, at),
		]);
		if (!context.complete) throw new Error("agency_origin_stale");
		const adopted = adoptedSpeechInput(deps, db, context, input.memory);
		// The epoch fence of the record; the gap between utterances is the agent's own pacing.
		if (!deps.state!.claimDispatchInTransaction(db, c.id, c.epoch, at, 0))
			throw new Error("agency_dispatch_interval");
		c.proposals.set(messageId, adopted);
		for (const old of c.proposals.keys()) {
			if (c.proposals.size <= 16) break;
			c.proposals.delete(old);
		}
		const message = {
			conversationId: c.id,
			messageId,
			text: ticket.utterance,
			at,
			ticket: {
				findingWorkRefs: findingWorkRefs(c, ticket.refs),
				...(ticket.emotion ? { emotion: emotionName(ticket.emotion) } : {}),
			},
			input: adopted,
		};
		// Consume the exact version in the same commit as the message or live
		// handoff. A revoked or already used opportunity cannot be delivered again.
		const finding = c.finding;
		if (
			finding?.itemId === ticket.itemId &&
			!deps.curiosity?.consumeInTransaction?.(db, c.id, finding.version)
		)
			throw Error("agency_origin_stale");
		if (
			c.stepAdoption &&
			c.stepAdoption.count() > 0 &&
			!c.stepAdoption.acceptInTransaction(db)
		)
			throw new Error("agency_origin_stale");
		if (review?.row.review) {
			appendAssistantMessage(deps, db, message);
			review.row.review.deliveredBy = messageId;
			saveDevelopmentRecord(db, review.row);
			return "appended" as const;
		}
		const status = persistSpeech(deps, db, message);
		if (key) {
			if (status === "routed")
				reportHandoff(db, c.id, c.scope, messageId, true);
			else if (commitReportInTransaction(db, key, messageId) !== messageId)
				throw new Error("report_conflict");
		}
		if (status === "appended" && report)
			deps.goalWork!.reportedInTransaction(db, report, messageId);
		return status;
	});
	c.stepAdoption?.markCommitted();
	// A line the Live session says is a message of its own transcript: the chips go to it when it appears.
	const findings = findingWorkRefs(c, ticket.refs);
	if (delivered === "routed" && findings.length) {
		c.routed.set(messageId, { at, findings });
		for (const old of c.routed.keys()) {
			if (c.routed.size <= ROUTED_KEPT) break;
			c.routed.delete(old);
		}
	}
	return delivered;
}

/** How many lines handed to Live are waited on for their transcript. */
const ROUTED_KEPT = 16;

/** The work (ticket ids) behind the notes a line cites: the line links to their resources. */
export function findingWorkRefs(c: AgendaScope, refs: readonly string[]) {
	return [
		...new Set(
			refs.flatMap((ref) => {
				const note = ref.startsWith("note:")
					? c.notes.find((n) => n.id === ref.slice("note:".length))
					: undefined;
				return note ? [note.ticketId] : [];
			}),
		),
	];
}

/** Notes restored per serialized write transaction on startup (avoids saturating the SQLite writer queue). */
