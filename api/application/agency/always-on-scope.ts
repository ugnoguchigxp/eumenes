import {
	THINK_INTERVAL_MS,
	planningNote,
	type Thinking,
} from "./always-on-thinking";
import { reviewInstructions, type FollowUps } from "./always-on-follow-up";
import type { Database } from "bun:sqlite";
import { systemContext } from "../../infrastructure/system-context";
import { speechSelf } from "./always-on-self";
import { recordVersion } from "./always-on-thinking-evidence";
import {
	composeSchema,
	createAgendaAgent,
	defaultPersona,
	planSchema,
	speechIntervals,
	type AgendaAgent,
	type AgendaSnapshot,
	type NoteRef,
	type ReplyCall,
	type SpeechIntervalSec,
} from "eumenes-agency/agenda";
import type { InputContext, LlmPort, LlmRequest } from "eumenes-agency";
import { createAgendaSteering, type AgendaSteering } from "./agenda-steer";
import {
	conversationPersona,
	isAgendaSnapshot,
	type AgencyRecord,
	type AgendaHostSnapshot,
	type AgendaNote,
	type AgendaResearchRefusal,
	type AgendaResearchTicket,
	type AgendaAssignment,
	type AgendaAwayMaterial,
	agendaSources,
	READ_MEMORY_LIMIT,
} from "../../domains/dialogue";
import type { BackgroundAdoption } from "./background-adoption";
import type { AgencyHostDeps } from "./host-types";
import type { WorkObservation } from "./work-observation";
import { completeBackgroundPlan } from "./background-plan";
import { prepareResearch } from "./research-admission";
import {
	knownFor,
	marksFor,
	planMemoryInTransaction,
	recordsFor,
	userWordsOf,
	type PlanMemory,
} from "./always-on-recall";
import { referencedInput } from "./input";
import { memoryInputCurrent } from "./always-on-plan-memory";
import { takePosition } from "./always-on-position";
import type {
	AgencyRejection,
	AgencyThought,
} from "../../domains/dialogue/contracts/agency-status";
import type { Unheard } from "./always-on-heard";

/** How long a line handed to a Live session is waited on for the words that say it. */
export const ROUTED_WAIT_MS = 10 * 60_000;

/** Whether the agenda can serve replies and think: a healthy memory and the ledger. */
export const agendaReady = (deps: AgencyHostDeps) =>
	deps.memory.status().healthy && !!deps.state && !!deps.memory.referenceInputs;

/** Local time as the user would say it (the CLI's format): "2026/11/11(水) 14:02", in Japan time. */
export const agendaClock = (at: number) =>
	new Date(at).toLocaleString("ja-JP", {
		timeZone: "Asia/Tokyo",
		weekday: "short",
		year: "numeric",
		month: "numeric",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});

/** The user's setting allows 10/60/600 s; the agenda knows 10/60/300 s (600 is read as 300). */
export const agendaInterval = (sec: number | undefined): SpeechIntervalSec =>
	sec === undefined
		? 10
		: (speechIntervals.find((n) => n === sec) ?? (sec >= 300 ? 300 : 10));

export type AgendaScope = {
	thinking: Thinking;
	visible(): boolean;
	follow: FollowUps;
	id: string;
	scope: string;
	epoch: number;
	/** Grows with the user's words, a correction and a forget: a model call that began before it is stale. */
	generation: number;
	revision: number;
	agent: AgendaAgent;
	/** Absent when the server made no steering inbox: words sent meanwhile wait for a reply of their own. */
	steering: AgendaSteering | null;
	tickets: AgendaResearchTicket[];
	notes: AgendaNote[];
	researchRefusals: Map<string, AgendaResearchRefusal>;
	/** What the user asked toolchains for (`delegate`), by the agent's item id, until the item ends. */
	assignments: Map<string, AgendaAssignment>;
	/** The last progress and question each running assignment told the agent (not saved: told again after a restart). */
	observed: Map<string, string>;
	/**
	 * What the agent told this conversation since the user's last sign and the user has not answered (its promised
	 * reports, an assignee's question), newest first: a welcome back gathers them (`always-on-presence.ts`).
	 */
	awayMaterials: AgendaAwayMaterial[];
	/**
	 * The notes the list let go (it keeps the newest), as their references only. A note that left the list is not a
	 * forgotten one: what rests on it (a reply being written, a line, a research) is still whole while the words the
	 * note read are there. Not saved with the checkpoint.
	 */
	retired: Array<{ id: string; refs: string[]; inputs?: string[] }>;
	/** Results that came before the agent asked again for the item (after a restart): told when it does. */
	finished: Map<
		string,
		{ status: "succeeded" | "failed"; note: AgendaNote | null }
	>;
	/** The step out now: the user's words call it off. */
	controller: AbortController | null;
	/** Unaccepted LLM receipts produced during the active agenda step. */
	stepAdoption?: BackgroundAdoption;
	stepDiagnostic: ReturnType<
		NonNullable<AgencyHostDeps["backgroundDiagnostic"]>
	>;
	stepWork: WorkObservation | null;
	planMemory?: PlanMemory;
	memoryPlanPending?: boolean;
	/** Memory versions read by the model in this step, before accepting its reply. */
	finding?: { itemId: string; version: string };
	composing?: string;
	stepSelf?: ReturnType<typeof speechSelf>["current"];
	stepMemory: Partial<Record<"plan" | "compose", InputContext>>;
	/** Plans can wait before issuing a ticket, and drafts can wait before being spoken. */
	planInputs: Map<string, InputContext>;
	draftInput?: {
		itemId: string;
		input: InputContext;
		selfCurrent?: ReturnType<typeof speechSelf>["current"];
	};
	lastRejection?: AgencyRejection;
	workVersion: string | undefined;
	stepping: boolean;
	again: boolean;
	timer: unknown;
	backoffUntil: number;
	busy: boolean;
	/** The research that waited when a step last ran while the user was typing or answered (see `mayStep`). */
	triedWhileBusy: string;
	touched: number;
	/** The reply being written (its run and the user's messages its prompt holds already). */
	reply: { runId: string; included: Set<string> } | null;
	/** What each reply did, until its message is observed (the agent's record of its own tool calls). */
	calls: Map<string, readonly ReplyCall[]>;
	experienceInputs: Map<string, (db: Database) => boolean>;
	reportDrafts: Map<
		string,
		{ text: string; refs: readonly import("eumenes-agency/agenda").ReportRef[] }
	>;
	/** The user's messages a reply of the run took into a model call (eumenes-steer). */
	taken: Map<string, string[]>;
	/**
	 * The outbox seq of the last event the records writer has read (saved with the checkpoint, in the transaction of
	 * what the pass wrote): the next pass reads the conversation's words after it. Moves only when a pass was kept.
	 * null: no position is known (the first pass starts a little before the end of the conversation).
	 */
	recordsSeq: number | null;
	/** Ends the records writer's call (and a note's display) when the scope goes. */
	closed: AbortController;
	/** The writer's pass while one runs (one at a time); `again` is set by a reply that came in meanwhile. */
	recordsRun: { again: boolean; controller: AbortController } | null;
	/** A pass was called off or failed: it owes a read of the words after `recordsSeq`. */
	recordsOwed: boolean;
	/** Grows with every forget: a writer pass that began before one is not kept. */
	forgetSeq: number;
	/** `memory:<id>` versions a consolidation replaced that the agent's items still cite, to their successors (saved so). */
	renames: Map<string, string>;
	/** The `memory:<id>` items the calls of the agent were given lately (what its input rests on). */
	shown: Set<string>;
	/** The agency's calls without the step's staleness rules (the records writer runs beside the user's words). */
	background: LlmPort;
	/** What each reply was given (memory, notes, the agent's state), as references: captured again when it is adopted. */
	given: Map<string, string[]>;
	noteSearchReplies: Map<string, import("./reply-note-search").ReplyNoteSearch>;
	/** Notes successfully read for a reply, used to attach the work's results when that reply is stored. */
	readNotes: Map<string, string[]>;
	/** The notes a reply showed (show_note), shown to the user once the reply is adopted. */
	shows: Map<string, string[]>;
	/** The input of each line handed to a Live session as a proposal (the session asks for it when it speaks). */
	proposals: Map<string, InputContext>;
	/**
	 * The work behind each line handed to a Live session (by the line's id), until the session's own words carry it: the
	 * transcript of what it says is the message that shows the line's resource chips. Not saved.
	 */
	routed: Map<string, { at: number; findings: readonly string[] }>;
	/** Words of the agent a screen may still be reading aloud: said (to the agent) when the reading ends. */
	unheard: Unheard[];
	/** What the agent thought lately, for the chat column (display only: not saved, cleared by a forget). */
	thoughts: AgencyThought[];
	thoughtSeq: number;
	/** Tells the screens a thought was added. */
	thoughtsChanged(): void;
	/** The host's step, run by the scheduler (set by the host). */
	kick(): void;
};

/** What the host keeps in the record's `idle` slot: the records writer's position. */
export type AgencyRecordSlot = { recordsSeq: number | null };

/** Where the records writer stopped in a saved record (null: not known). */
export const positionOf = (record: AgencyRecord | undefined): number | null => {
	const idle = record?.idle;
	return typeof idle === "object" &&
		idle !== null &&
		typeof (idle as AgencyRecordSlot).recordsSeq === "number"
		? (idle as AgencyRecordSlot).recordsSeq
		: null;
};

/** The agent's snapshot with the references of replaced versions turned to the versions that took their place. */
export const renamed = (
	snapshot: AgendaSnapshot,
	renames: ReadonlyMap<string, string>,
): AgendaSnapshot =>
	renames.size === 0
		? snapshot
		: {
				...snapshot,
				items: snapshot.items.map((item) => ({
					...item,
					refs: item.refs.map((ref) => renames.get(ref) ?? ref),
				})),
			};

export function agendaEnvelope(c: AgendaScope, at: number): AgendaHostSnapshot {
	// In this host the durable exclusion lives in Memory. Do not keep a second list of erased IDs.
	const { forgotten: _forgotten, ...snapshot } = c.agent.snapshot(at);
	return {
		kind: "agenda",
		version: 1,
		revision: c.revision,
		agent: renamed(snapshot, c.renames),
		tickets: structuredClone(c.tickets),
		notes: structuredClone(c.notes),
		...(c.researchRefusals.size
			? { researchRefusals: structuredClone([...c.researchRefusals.values()]) }
			: {}),
		// An assignment is kept while its item waits or runs; the item holds what came of it after.
		assignments: structuredClone(
			[...c.assignments.values()].filter((a) =>
				c.agent
					.view()
					.items.some(
						(i) =>
							i.id === a.itemId &&
							(i.status === "open" || i.status === "doing"),
					),
			),
		),
		...(c.awayMaterials.length
			? { awayMaterials: structuredClone(c.awayMaterials) }
			: {}),
	};
}

export function agendaRecord(
	c: AgendaScope,
	settingsDigest: string,
	at: number,
): AgencyRecord {
	const snapshot = agendaEnvelope(c, at);
	return {
		conversationId: c.id,
		scope: c.scope,
		epoch: c.epoch,
		snapshot,
		// The record's own slot beside the snapshot (the contract of the snapshot is the dialogue domain's).
		idle: { recordsSeq: c.recordsSeq } satisfies AgencyRecordSlot,
		settingsDigest,
		sourceRefs: agendaSources(snapshot),
	};
}

/** The notes a reference may name: those the list holds, and those it let go (`AgendaScope.retired`). */
export const citableNotes = (
	c: Pick<AgendaScope, "notes" | "retired">,
): Array<{
	id: string;
	refs: readonly string[];
	inputs?: readonly string[];
}> => [...c.notes, ...c.retired];

/** How many notes the list let go are still known by their references. */
const RETIRED_KEPT = 200;

/** Adds a note to the scope's list. The notes the list lets go for it stay citable (`AgendaScope.retired`). */
export function holdNote(
	c: Pick<AgendaScope, "notes" | "retired">,
	kept: AgendaNote[],
) {
	c.retired = [
		...c.retired,
		...c.notes
			.filter((n) => !kept.some((k) => k.id === n.id))
			.map((n) => ({
				id: n.id,
				refs: [...n.refs],
				...(n.inputs ? { inputs: [...n.inputs] } : {}),
			})),
	].slice(-RETIRED_KEPT);
	c.notes = kept;
}

export const noteRef = (n: AgendaNote): NoteRef => ({
	id: n.id,
	revision: n.ticketId + ":" + String(n.at),
	title: n.title,
	summary: n.summary,
	at: n.at,
	refs: n.refs,
	...(n.development ? { development: n.development } : {}),
});

/** Every active memory item of the user (`memory:<id>`), without what is out of its validity, newest update first. */
function activeMemory(deps: AgencyHostDeps, now: number) {
	const status = deps.memory.status();
	if (!status.enabled || !status.healthy) return [];
	return deps.memory
		.list()
		.filter(
			(item) =>
				item.status === "active" &&
				(item.validFromMs === null || item.validFromMs <= now) &&
				(item.validUntilMs === null || item.validUntilMs > now),
		);
}

/** How many memory refs the scope remembers having shown (the newest ones). */
const SHOWN_KEPT = 200;

/**
 * The `memory:<id>` items the agent's calls were given lately that are still in force now: what a research or a
 * line it makes may rest on (a superseded or forgotten one is no longer in force, and is not recorded as seen).
 */
export function shownMemory(
	deps: AgencyHostDeps,
	c: Pick<AgendaScope, "shown">,
	now: number,
) {
	const active = new Set(activeMemory(deps, now).map((item) => item.id));
	return [...c.shown].filter((ref) => active.has(ref.slice("memory:".length)));
}

/** The user's recent words and the memory given to the agenda's recent calls. */
export function seenRefs(
	deps: AgencyHostDeps,
	c: AgendaScope,
	now: number,
): string[] {
	return [
		...c.agent
			.view()
			.said.filter((s) => s.who === "user")
			.map((s) => s.id),
		...shownMemory(deps, c, now),
	];
}

/**
 * The memory items a `read_memory` call returned, as `memory:<id>` (the tool's result is text without ids): the
 * same read the tool makes (with the tool's own limit, from the dialogue domain), restricted to the user's items
 * the agent can cite (not the tendencies).
 */
export function readMemoryRefs(
	deps: AgencyHostDeps,
	query: string | undefined,
	now: number,
) {
	const checked = deps.memory.recall({
		text: query ?? "",
		limit: READ_MEMORY_LIMIT,
		shown: new Set(),
		omitShown: true,
		minScore: 0,
	});
	if (!checked) return [];
	const active = new Set(activeMemory(deps, now).map((item) => item.id));
	// A record marked sensitive or about another person is not one a line the agent starts on its own may rest on.
	return checked.items.flatMap((item) =>
		typeof item.id === "string" &&
		!item.sensitive &&
		!item.aboutOther &&
		active.has(item.id)
			? [`memory:${item.id}`]
			: [],
	);
}

/** The agent's voice: the built-in purpose, the configured persona and the standing interests. */
function personaOf(deps: AgencyHostDeps) {
	const cfg = deps.settings.get();
	const own = conversationPersona(cfg.general);
	return [
		defaultPersona,
		own.role,
		own.style,
		cfg.agency.interests.length
			? `あなた自身の関心: ${cfg.agency.interests.join(" / ")}`
			: "",
	]
		.filter(Boolean)
		.join("\n");
}

export function createAgendaScope(input: {
	deps: AgencyHostDeps;
	id: string;
	epoch: number;
	previous?: AgencyRecord;
	visible?(): boolean;
	now(): number;
	/** Read a user's message for a steered model call (null: forgotten or not the user's). */
	text(messageId: string): string | null;
	kick(c: AgendaScope): void;
}) {
	const { deps, id, now } = input;
	const cfg = deps.settings.get();
	const restored =
		input.previous && isAgendaSnapshot(input.previous.snapshot)
			? input.previous.snapshot
			: undefined;
	let c: AgendaScope;
	// The agenda's calls are short structured outputs; their thinking level is the saved one, like every call's.
	const nextCall = (request: LlmRequest<unknown>) => {
		const finding =
			c.finding &&
			c.composing === c.finding.itemId &&
			Object.is(request.schema, composeSchema);
		return {
			decisionId: crypto.randomUUID(),
			generation: c.generation,
			conversationId: id,
			independent: true as const,
			...(finding
				? {
						localOnly: (db: Database) =>
							deps.settings.inTransaction(db).agency.initiative
								?.cloudInference !== true,
					}
				: cfg.agency.thinkResourceId
					? { resourceId: cfg.agency.thinkResourceId }
					: {}),
		};
	};
	const inner = deps.createLlm(nextCall);
	// A call that began before the user's words, a correction or a forget is stale when it returns.
	const llm: LlmPort = {
		async complete<T>(request: LlmRequest<T>, signal: AbortSignal) {
			const started = c.generation;
			signal.throwIfAborted();
			const memory = Object.is(request.schema, planSchema)
				? c.stepMemory.plan
				: Object.is(request.schema, composeSchema)
					? c.stepMemory.compose
					: undefined;
			const self = Object.is(request.schema, composeSchema)
				? deps.store.read((db) => speechSelf(deps, db, c, now()))
				: undefined;
			if (self) {
				c.stepSelf = self.current;
				c.stepMemory.compose = {
					complete: memory?.complete ?? true,
					sources: [...new Set([...(memory?.sources ?? []), ...self.sources])],
				};
			}
			const diagnostic = c.stepDiagnostic;
			const work = c.stepWork;
			// The user is at a screen-bound work: only proposals about it are spoken (§4.9).
			const screenWork = deps.store.read(
				(db) => deps.screenWorkInTransaction?.(db, id) ?? null,
			);
			// A discovery is an opportunity for its own writer only. A plan,
			// research order or unrelated answer never receives its evidence.
			const finding =
				c.finding &&
				c.composing === c.finding.itemId &&
				Object.is(request.schema, composeSchema)
					? c.finding
					: undefined;
			const understanding = deps.curiosity?.findingInTransaction
				? finding
					? deps.store.readSnapshot((db) => {
							const live = deps.curiosity!.findingInTransaction!(db, id);
							if (!live || live.version !== finding.version)
								throw new DOMException("agenda_stale", "AbortError");
							return live.text;
						})
					: null
				: deps.curiosity?.judgment(id);
			const evidence = [
				self?.text ?? "",
				understanding ?? "",
				diagnostic ? `Eumenes の内部記録（データ）\n${diagnostic.text}` : "",
				work?.text ? `担当の仕事の台帳（データ）\n${work.text}` : "",
				screenWork ? `画面で進行中の作業（データ）\n${screenWork}` : "",
			].filter(Boolean);
			const planning = Object.is(request.schema, planSchema);
			if (planning) {
				const starting = !c.thinking.running && !c.thinking.note?.pending;
				c.thinking.running = true;
				if (starting) c.thoughtsChanged();
			}
			const review = planning
				? reviewInstructions(c, request.prompt, now())
				: undefined;
			const prompt = review?.prompt ?? request.prompt;
			const note = planning
				? planningNote(deps, c, prompt, screenWork, understanding)
				: undefined;
			const system = [
				request.system,
				...(note
					? [systemContext("dialogue.contexts.agency.continuous-thinking", {})]
					: []),
				...(review ? [review.system] : []),
				...(understanding
					? [systemContext("dialogue.contexts.agency.curiosity-judgment", {})]
					: []),
				systemContext("dialogue.contexts.agency.diagnostic-records", {}),
				...(screenWork
					? [systemContext("dialogue.contexts.agency.screen-work", {})]
					: []),
				...(Object.is(request.schema, composeSchema)
					? [systemContext("dialogue.contexts.agency.work-report-speech", {})]
					: []),
			].join("\n");
			const port = c.stepAdoption
				? deps.createLlm(nextCall, c.stepAdoption)
				: inner;
			const result = await completeBackgroundPlan(
				port,
				{
					...request,
					system,
					prompt: [note?.prompt ?? prompt, ...evidence].join("\n\n"),
				},
				signal,
				(research) =>
					!c.researchRefusals.size ||
					deps.store.read(
						(db) =>
							!c.researchRefusals.has(
								prepareResearch(
									deps,
									db,
									citableNotes(c),
									research,
									seenRefs(deps, c, now()),
								).key,
							),
					),
				review,
				note?.hold,
			);
			if (
				c.generation !== started ||
				(self && !deps.store.read((db) => self.current(db, now()))) ||
				signal.aborted ||
				(understanding && understanding !== deps.curiosity?.judgment(id)) ||
				(memory &&
					!deps.store.read((db) => memoryInputCurrent(deps, db, memory)))
			)
				throw new DOMException("agenda_stale", "AbortError");
			return result;
		},
	};
	const agent = createAgendaAgent({
		llm,
		known: (call) => {
			if (call.purpose === "compose") c.composing = call.item.id;
			const words = userWordsOf(c);
			const known = deps.store.read((db) => {
				const plan =
					call.purpose === "plan"
						? planMemoryInTransaction(deps, db, words, now())
						: null;
				if (plan) {
					c.planMemory = plan.input;
					c.memoryPlanPending = false;
				}
				const known = plan?.known ?? knownFor(deps, call, words, now());
				if (call.purpose !== "ask_check") {
					const refs = deps.memory.referenceInputs;
					if (known.length && refs)
						c.stepMemory[call.purpose] = refs.captureInTransaction(db, {
							itemIds: known.map((item) => item.id),
						});
					else delete c.stepMemory[call.purpose];
				}
				return known;
			});
			for (const item of known) c.shown.add(`memory:${item.id}`);
			for (const old of c.shown) {
				if (c.shown.size <= SHOWN_KEPT) break;
				c.shown.delete(old);
			}
			return known;
		},
		records: (call) => {
			const records = recordsFor(deps, call, userWordsOf(c));
			if (call.purpose === "plan") c.thinking.records = recordVersion(records);
			return records;
		},
		marks: () => marksFor(deps, c),
		notes: () => c.notes.map(noteRef),
		isNoteCurrent: ({ id }) =>
			deps.store.read((db) => {
				const note = c.notes.find((n) => n.id === id);
				if (!note) return false;
				const input = note.inputs
					? { sources: note.inputs, complete: true }
					: referencedInput(deps, db, citableNotes(c), ["note:" + id]);
				return memoryInputCurrent(deps, db, input);
			}),
		persona: personaOf(deps),
		speechIntervalSec: agendaInterval(cfg.agency.speechIntervalSec),
		clock: agendaClock,
		startedAt: now(),
		...(restored ? { restore: restored.agent } : {}),
	});
	const steering = deps.steering
		? createAgendaSteering({
				inbox: deps.steering,
				read: input.text,
				now,
				targetPrefix: `agenda-reply:${id}:`,
			})
		: undefined;
	c = {
		id,
		scope: input.previous?.scope ?? crypto.randomUUID(),
		visible: input.visible ?? (() => false),
		follow: { lines: new Map() },
		thinking: { nextAt: now() + THINK_INTERVAL_MS },
		epoch: input.epoch,
		generation: 1,
		revision: restored?.revision ?? 0,
		agent,
		steering: steering ?? null,
		tickets: structuredClone(restored?.tickets ?? []),
		notes: structuredClone(restored?.notes ?? []),
		researchRefusals: new Map(
			(restored?.researchRefusals ?? []).map((r) => [
				r.key,
				structuredClone(r),
			]),
		),
		assignments: new Map(
			(restored?.assignments ?? []).map((a) => [a.itemId, structuredClone(a)]),
		),
		observed: new Map(),
		awayMaterials: structuredClone(restored?.awayMaterials ?? []),
		// The reading position is the conversation's, not the agency's memory: a revoked checkpoint leaves it behind.
		recordsSeq: positionOf(input.previous) ?? takePosition(deps, id),
		closed: new AbortController(),
		recordsRun: null,
		recordsOwed: false,
		forgetSeq: 0,
		renames: new Map(),
		shown: new Set(),
		background: inner,
		finished: new Map(),
		controller: null,
		stepDiagnostic: null,
		stepWork: null,
		stepMemory: {},
		planInputs: new Map(),
		workVersion: undefined,
		stepping: false,
		again: false,
		timer: undefined,
		backoffUntil: 0,
		triedWhileBusy: "",
		retired: [],
		busy: false,
		touched: now(),
		reply: null,
		calls: new Map(),
		reportDrafts: new Map(),
		experienceInputs: new Map(),
		taken: new Map(),
		proposals: new Map(),
		routed: new Map(),
		given: new Map(),
		noteSearchReplies: new Map(),
		readNotes: new Map(),
		shows: new Map(),
		unheard: [],
		thoughts: [],
		thoughtSeq: 0,
		thoughtsChanged: () => deps.publish?.(),
		kick: () => input.kick(c),
	};
	return c;
}
