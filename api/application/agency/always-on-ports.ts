import type { Database } from "bun:sqlite";
import { markInput, prependInput } from "../../infrastructure/model-input";
import { runRespond, emotionName } from "eumenes-agency";
import { readToolInputs } from "../../domains/capabilities";
import {
	legacyNoteAction,
	NOTE_TOOL,
	noteToolDefinition,
	ephemeralNoteCall,
} from "../../domains/dialogue";
import { goalMemoryTools, goalReplyInstructions } from "./always-on-goal-reply";
import { goalScope, goalSlots, type createGoalAgenda } from "./goal-agenda";
import {
	agendaReplyMessages,
	asData,
	dropRepeatedSentences,
	notesMentioned,
	READ_NOTE,
	SET_QUIET,
	SHOW_NOTE,
	START_PREPARATION,
} from "eumenes-agency/agenda";
import { agencyStatusSchema } from "../../domains/dialogue/contracts";
import type {
	AgencyLayerPort,
	AgentMessage,
	AssignmentRequest,
	AssignmentResult,
	ConversationAgentPort,
} from "../../domains/dialogue/contracts";
import { getLogger } from "../../infrastructure/logger";
import { currentInput, referencedInput } from "./input";
import { adoptedResult } from "./assignment-references";
import { logNoteDisplayFailure } from "./always-on-flow";
import { agencyReplyParts } from "./system-context";
import {
	quietRule,
	replyNoteReferences,
	replyRules,
	replyStateData,
} from "./always-on-reply-state";
import { deliveryEmotionOf } from "./speech";
import {
	agendaInterval,
	agendaReady,
	citableNotes,
	noteRef,
	readMemoryRefs,
	type AgendaScope,
} from "./always-on-scope";
import type { AgencyHostDeps } from "./host-types";
import { quietThought } from "./always-on-thoughts";
import { recentScreens } from "./always-on-screens";
import { heldMemoryRefs } from "./always-on-recall";
import { agendaReplyNoteTools } from "./always-on-note-tools";
import { createReplyNoteSearch } from "./reply-note-search";
import {
	respondToOperation,
	unavailableOperation,
} from "./conversation-operation-reply";
import {
	assignmentCall,
	controlAssignment,
	respondWithAssignmentRetry,
} from "./always-on-assignments";

const log = getLogger("agency");
/** Tool calls a reply may add for the agenda's own tools (the host's read tools keep theirs). */
const AGENDA_TOOL_CALLS = 3;
/** Compact descriptions for the agenda's static KV-cached tools (parameter schemas and validation stay identical). */
const AGENDA_TOOL_SPECS: Record<
	string,
	{ description: string; props?: Record<string, string> }
> = {
	[START_PREPARATION]: {
		description:
			"公開情報を調べてメモにしてもらう（1件ずつ、できたら知らせる）。request は今回の対象・条件（別件や仮説を足さない）。askedByUser は利用者の明示の依頼なら true。",
		props: {
			request:
				"今回依頼の対象・URL・条件を書く。過去発話からは指示語の対象と利用者が今回、明示的に引き継いだ条件のみ補い、別件や仮説を足さない。",
			askedByUser: "利用者の明示依頼なら true、自発調査なら false",
		},
	},
	[SET_QUIET]: {
		description:
			"自発の話しかけ・探索を休む。scope: speech=話しかけだけ / all=探索も。kind: asked=時間指定のない明示的な停止依頼 / soft=やわらかく間を求める意向（asked と soft は minutes 不要）/ said=長さ・時刻の指定（minutes、0 で解除）/ leaving=離席・就寝（minutes に戻りの目安）。「その話は調べなくていい」は話題をやめるだけで、これは呼ばない。",
	},
};

function compactAgendaTool<
	T extends {
		name: string;
		description: string;
		parameters: Record<string, unknown>;
	},
>(tool: T): T {
	const spec = AGENDA_TOOL_SPECS[tool.name];
	if (!spec) return tool;
	const props = tool.parameters.properties;
	if (!spec.props || !props || typeof props !== "object") {
		return { ...tool, description: spec.description };
	}
	const nextProps: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(props as Record<string, unknown>)) {
		nextProps[key] =
			spec.props[key] &&
			value &&
			typeof value === "object" &&
			!Array.isArray(value)
				? {
						...(value as Record<string, unknown>),
						description: spec.props[key],
					}
				: value;
	}
	return {
		...tool,
		description: spec.description,
		parameters: { ...tool.parameters, properties: nextProps },
	};
}
/** The state of the agent as the package writes it, in a message of its own. */
const AGENCY_STATE_OPEN = "<あなたの今の状態";
/** The section the state takes at the start of the user's last message. */
const AGENCY_HEADING = "## Agency";
/** The rules of this reply only, before the state they speak of. */
const RULES_HEADING = "## Rules";
const AGENCY_STATE_PATTERN =
	/^(<あなたの今の状態[^>]*>)(.*)(<\/あなたの今の状態>)$/su;
/** The conversation's read tool for the user's memory (the memory is read there, not carried in the state). */
const READ_MEMORY = "read_memory";

/**
 * The state's data without what the reply's prompt holds elsewhere: the time is `## State`'s (`今:`), and the memory is
 * read with `read_memory` (the package writes both into its state whatever the host gives it).
 */
function agencyStateData(
	content: string,
	lastMessage: string,
	summarized: boolean,
) {
	const parts = AGENCY_STATE_PATTERN.exec(content);
	if (!parts) return `${AGENCY_HEADING}\n${content}`;
	try {
		const data = replyStateData(JSON.parse(parts[2]!));
		const rules = replyRules(data, lastMessage, summarized);
		return [
			...(rules.length ? [`${RULES_HEADING}\n${rules.join("\n")}`] : []),
			`${AGENCY_HEADING}\n${parts[1]}${asData(data)}${parts[3]}`,
		].join("\n\n");
	} catch {
		return `${AGENCY_HEADING}\n${content}`;
	}
}

function memoryQuery(argumentsJson: string) {
	try {
		const parsed = readToolInputs.read_memory.safeParse(
			JSON.parse(argumentsJson),
		);
		return parsed.success ? parsed.data.query : undefined;
	} catch {
		return undefined;
	}
}

/** What a reply left for the pump (its tool calls, the messages a model call took) is kept this many replies. */
const KEPT_REPLIES = 32;

const remember = <T>(map: Map<string, T>, key: string, value: T) => {
	map.set(key, value);
	for (const old of map.keys()) {
		if (map.size <= KEPT_REPLIES) break;
		map.delete(old);
	}
};

type PrepareDisplay = (
	scope: AgendaScope,
	note: AgendaScope["notes"][number],
	runId: string,
	signal: AbortSignal,
) => Promise<(db: Database) => void>;

function silentNoteOutput(
	prepareDisplay: PrepareDisplay,
	c: AgendaScope,
	runId: string,
	signal: AbortSignal,
	goalNote?: (id: string) => AgendaScope["notes"][number] | undefined,
) {
	const noteIds = c.shows.get(runId);
	if (!noteIds?.length) return undefined;
	return async () => {
		// Publish at adoption, without a separate assistant message to trigger the feed.
		c.shows.delete(runId);
		const notes = noteIds
			.map((id) => c.notes.find((note) => note.id === id) ?? goalNote?.(id))
			.filter((note) => note !== undefined);
		const prepared = await Promise.allSettled(
			notes.map((note) => prepareDisplay(c, note, runId, signal)),
		);
		signal.throwIfAborted();
		const publications = prepared.flatMap((result) => {
			if (result.status === "fulfilled") return [result.value];
			logNoteDisplayFailure(c.id, result.reason);
			return [];
		});
		if (!publications.length) return undefined;
		return (db: Database) => {
			let published = false;
			for (const publish of publications) {
				try {
					// Roll back a partial note write while preserving other notes and the reply's fallback.
					db.transaction(publish)(db);
					published = true;
				} catch (error) {
					logNoteDisplayFailure(c.id, error);
				}
			}
			return published;
		};
	};
}

type AgendaPortsInput = {
	deps: AgencyHostDeps;
	convs: Map<string, AgendaScope>;
	prepareDisplay: PrepareDisplay;
	goalAgenda?: ReturnType<typeof createGoalAgenda>;
	/** The scope of a conversation the agenda serves now, or null (off, or not ready). */
	serving(id: string): AgendaScope | null;
	active(): string | null;
	display(): { id: string; until: number } | null;
	now(): number;
	/** Reads the outbox up to its head into the agents (the user's words are in before the reply is written). */
	catchUp(): void;
	/** A reply begins: what the agent was saying counts as said now (the reply follows it). */
	heard(c: AgendaScope): void;
	changed(): void;
	/** The memory excluded these records: what the scope holds on them goes (a scope that cites none is left alone). */
	exclude(c: AgendaScope, refs: readonly string[]): void;
	/** Saves the checkpoints that changed (the same save a research is started with). */
	save(): Promise<boolean>;
	saveAssignment(db: Database, c: AgendaScope): void;
};

async function executeAgendaReply(
	input: AgendaPortsInput,
	c: AgendaScope,
	run: NonNullable<Parameters<ConversationAgentPort["respond"]>[0]["run"]>,
	args: Parameters<ConversationAgentPort["respond"]>[0],
): Promise<
	Awaited<ReturnType<typeof runRespond>> & { operationApplied?: boolean }
> {
	const { deps, now, catchUp, changed } = input;
	catchUp();
	input.heard(c);
	c.readNotes.delete(run.runId);
	c.shows.delete(run.runId);
	c.noteSearchReplies.get(run.runId)?.close();
	c.noteSearchReplies.delete(run.runId);
	const at = now();
	const userIds = new Set(
		c.agent
			.view()
			.said.filter((x) => x.who === "user")
			.map((x) => x.id),
	);
	const citable = (ref: string) =>
		ref.startsWith("memory:") || ref.startsWith("note:") || userIds.has(ref);
	// The agent's state as the reply reads it, joined to the start of the user's last message (the prompt's prefix stays).
	// A reply to a notice or a work report asks the user nothing of its own: no question is offered.
	const asks = !args.readOnly && run.messageIds.length > 0;
	const goals = asks ? await input.goalAgenda?.init() : undefined;
	const { notes, titles, visible: visibleNotes } = replyNoteReferences(deps, c);
	// The memory is not in the state: the reply reads it with `read_memory`, and what that returns is recorded below.
	const state = agendaReplyMessages({
		agent: asks ? c.agent : { ...c.agent, askForReply: () => null },
		known: [],
		notes,
		clock: null,
		now: at,
	}).find((m) => m.role === "user" && m.content.startsWith(AGENCY_STATE_OPEN));
	const agencyState: AgentMessage | null = state
		? {
				role: "user",
				content: agencyStateData(
					state.content,
					args.messages.at(-1)?.content ?? "",
					// The host's own heading (a user's `#` is escaped): a summary stands in for older exchanges.
					args.messages.some((m) => /^## Summary$/mu.test(m.content)),
				),
			}
		: null;
	if (agencyState && args.traceInput)
		markInput(agencyState, {
			kind: "agency",
			at: new Date(at).toISOString(),
		});
	const last = args.messages.at(-1);
	const messages: AgentMessage[] = !agencyState
		? args.messages
		: last?.role === "user"
			? [...args.messages.slice(0, -1), prependInput(last, agencyState)]
			: [...args.messages.slice(0, -1), agencyState, ...(last ? [last] : [])];
	// What this reply is given rests in its input: the notes, and what the state cites (the memory it reads is added).
	// What rests on a corrected or suppressed record is held back from the reply: it is not given, so it is not cited.
	const held = heldMemoryRefs(deps, c);
	remember(c.given, run.runId, [
		...visibleNotes.map((n) => `note:${n.id}`),
		...c.agent
			.view()
			.items.flatMap((i) => i.refs.filter(citable))
			.filter((ref) => !held.has(ref)),
	]);
	const readOnly = args.readOnly ?? false;
	const noteSearch = createReplyNoteSearch({
		deps,
		conversationId: c.id,
		runId: run.runId,
		messageIds: run.messageIds,
		searchEnabled: asks && !args.operation,
		signal: args.signal,
		hold: () => args.holdOutput?.(),
	});
	if (noteSearch) remember(c.noteSearchReplies, run.runId, noteSearch);
	const own = agendaReplyNoteTools({
		deps,
		scope: c,
		goalAgenda: input.goalAgenda,
		titles,
		readOnly,
		...(noteSearch ? { search: noteSearch } : {}),
		now,
		onGoalNote(id) {
			remember(c.given, run.runId, [
				...(c.given.get(run.runId) ?? []),
				`note:${id}`,
			]);
		},
		onShow(id) {
			remember(c.shows, run.runId, [
				...new Set([...(c.shows.get(run.runId) ?? []), id]),
			]);
		},
	});
	const hostNames = new Set(args.tools.tools.map((t) => t.name));
	const offered = own.tools.flatMap((tool) => {
		if (tool.name === READ_NOTE)
			return hostNames.has(NOTE_TOOL)
				? []
				: [noteToolDefinition(readOnly, noteSearch?.enabled === true)];
		return tool.name === SHOW_NOTE || readOnly || hostNames.has(tool.name)
			? []
			: [compactAgendaTool(tool)];
	});
	// The user's latest words the reply answers (those it took in meanwhile included): what an answer to an assignee is.
	const observed = new Map(c.observed);
	const userMessage = () =>
		deps.store.read((db) => {
			const delivered = [...run.messageIds, ...(steer?.delivered() ?? [])];
			for (const id of delivered.reverse()) {
				const source = deps.conversation.sourceInTransaction(db, id);
				if (
					source.state === "available" &&
					source.message.role === "user" &&
					source.message.conversationId === c.id &&
					!deps.memory.isBlockedInTransaction?.(db, id)
				)
					return source.message.id;
			}
			return undefined;
		});
	const offeredNames = new Set(offered.map((t) => t.name));
	c.reply = { runId: run.runId, included: new Set(run.messageIds) };
	let steer: ReturnType<NonNullable<AgendaScope["steering"]>["begin"]> | null =
		null;
	try {
		if (!args.readOnly && !args.operation)
			steer = c.steering?.begin(run.runId, args.traceInput) ?? null;
	} catch (error) {
		// No steer for this reply: words sent meanwhile get a reply of their own.
		log.warn("agency.steer_unavailable", {
			subjectId: c.id,
			reason: error instanceof Error ? error.message : "steer_failed",
		});
	}
	let taken: string[] = [];
	let ok = false;
	const quiet = { ...c.agent.view().quiet };
	try {
		const tools = {
			tools: [...args.tools.tools, ...offered],
			async call(call: Parameters<typeof own.call>[0], signal: AbortSignal) {
				if (call.name === READ_MEMORY) {
					// The memory may change (a correction replaces A with A') while the tool reads: take the same
					// read before and after the call and record both, so what the reply may have seen is never missed.
					const query = memoryQuery(call.arguments);
					const before = readMemoryRefs(deps, query, now());
					const result = await args.tools.call(call, signal);
					remember(c.given, run.runId, [
						...new Set([
							...(c.given.get(run.runId) ?? []),
							...before,
							...readMemoryRefs(deps, query, now()),
						]),
					]);
					return result;
				}
				// Work already handed over is answered, changed or called off through `delegate`, as it was asked for.
				const assignment = args.readOnly ? null : assignmentCall(call);
				if (assignment !== null)
					return controlAssignment({
						deps,
						c,
						arguments: assignment,
						observed,
						messageId: userMessage(),
						at: now(),
						save: input.save,
					});
				const note =
					call.name === NOTE_TOOL || legacyNoteAction(call.name) !== undefined;
				if (note && offeredNames.has(NOTE_TOOL))
					return own.callNote(call, signal);
				if (!offeredNames.has(call.name)) return args.tools.call(call, signal);
				const result = await own.call(call, signal);
				// The rule of a quiet time comes with the result of setting one.
				return call.name === SET_QUIET
					? { ...result, content: `${result.content}\n${quietRule()}` }
					: result;
			},
		};
		const goalWork = goals ? deps.agendaGoals?.reply?.(c.id, goals) : undefined;
		const respondInput: Parameters<typeof runRespond>[0] = {
			messages: goals
				? goalReplyInstructions(messages, goalWork !== undefined)
				: messages,
			chat: steer ? steer.wrap(args.chat) : args.chat,
			tools: goals
				? goalMemoryTools(
						tools,
						goals,
						() =>
							deps.store.read((db) => {
								const delivered = [
									...run.messageIds,
									...(steer?.delivered() ?? []),
								];
								for (const id of delivered.reverse()) {
									const source = deps.conversation.sourceInTransaction(db, id);
									if (
										source.state === "available" &&
										source.message.role === "user" &&
										source.message.conversationId === c.id &&
										!deps.memory.isBlockedInTransaction?.(db, id)
									)
										return { id, text: source.message.text };
								}
								return undefined;
							}),
						goalScope,
						goalWork,
					)
				: tools,
			// Four calls in all, as the reference host allows (the host's own tools keep theirs on top).
			maxToolCalls: Math.max(
				AGENDA_TOOL_CALLS + 1,
				Math.max(0, args.maxToolCalls) + AGENDA_TOOL_CALLS,
			),
			emotion: deps.settings.get().agency.emotion,
			signal: args.signal,
			onDelta: (text) => {
				if (!noteSearch?.holding) args.onDelta(text);
			},
		};
		const reply = args.operation
			? args.readOnly
				? unavailableOperation(args.operation)
				: await respondToOperation(respondInput, args.operation)
			: await respondWithAssignmentRetry(
					respondInput,
					c.agent,
					asks ? run.runId : undefined,
				);
		// A reply that said something before a tool and again after says it once in the record.
		const text = dropRepeatedSentences(reply.text);
		await noteSearch?.finish();
		if (own.readNotes.size && text.trim())
			remember(c.readNotes, run.runId, [...own.readNotes]);
		for (const id of notesMentioned(text, c.notes.map(noteRef)))
			c.agent.noteUsed(id, now());
		remember(
			c.calls,
			run.runId,
			reply.calls.filter((call) => !ephemeralNoteCall(call)),
		);
		// Which tools a reply used, by name only (never arguments or results): how often each is needed.
		for (const call of reply.calls)
			log.info("agency.reply_tool_called", {
				runId: run.runId,
				kind: call.name,
			});
		ok = true;
		return { ...reply, text };
	} finally {
		noteSearch?.close();
		// Release steering inbox and reply handle synchronously before any async cleanup.
		if (!ok) c.agent.infoChanged(now());
		const latestQuiet = c.agent.view().quiet;
		quietThought(c, now(), quiet, latestQuiet);
		if (steer) taken = steer.end();
		remember(c.taken, run.runId, taken);
		c.reply = null;
		// The reply may have set a quiet or asked for research: saved with the next checkpoint.
		c.revision++;
		changed();
		if (
			quiet.speechUntil !== latestQuiet.speechUntil ||
			quiet.allUntil !== latestQuiet.allUntil
		)
			await deps.agendaGoals
				?.quiet?.(latestQuiet)
				.catch((error) =>
					log.warn(
						"agency.quiet_sync_failed",
						{ runId: run.runId, reason: "quiet_sync_failed" },
						error,
					),
				);
	}
}

function buildAgendaStatus(input: AgendaPortsInput, id: string) {
	const { deps, convs, active, display, now } = input;
	const c = convs.get(id);
	const view = c?.agent.view();
	return agencyStatusSchema.parse({
		conversationId: id,
		activeConversationId: active(),
		displayedConversationId:
			display() && display()!.until > now() ? display()!.id : null,
		displayExpiresAt: display()?.until ?? null,
		actionsEnabled: deps.settings.get().agency.actions?.enabled ?? true,
		tracked: !!c,
		busy: !!c?.controller,
		idle: c
			? {
					blockedBy: c.busy ? "busy" : null,
					unanswered: view!.unanswered,
					level: 0,
					nextIntervalSec: agendaInterval(
						deps.settings.get().agency.speechIntervalSec,
					),
				}
			: null,
		counts: {
			interests: deps.settings.get().agency.interests.length,
			openIntents: view
				? view.items.filter((i) => i.status === "open" || i.status === "doing")
						.length
				: 0,
			inFlight: c?.tickets.length ?? 0,
		},
		// Kept for a while after the work ends: a short assignment still opens its screen when the Web reads late.
		assignments: c ? recentScreens(c, now()) : [],
	});
}

export function createAgendaPorts(input: AgendaPortsInput) {
	const { deps, convs, serving } = input;
	function assign(
		request: AssignmentRequest,
		db?: Database,
	): AssignmentResult & { committed?(): void; rollback?(): void } {
		const c = input.serving(request.source.conversationId);
		if (!c) return { status: "refused", code: "agency_unavailable" };
		if (adoptedResult(c, request))
			return { status: "refused", code: "duplicate" };
		const asked = c.agent.requestResearch({
			text: request.request,
			at: input.now(),
			requested: true,
			delegatedTo: request.title,
			// The item rests on the user's words the request was made in (a form they sent on a screen is their request
			// too, though the agent heard no words of it): forgetting those words reaches the item.
			userRef: { id: request.source.messageId },
		});
		if ("rejected" in asked) {
			const same =
				asked.rejected === "duplicate"
					? c.agent
							.view()
							.items.find(
								(i) =>
									i.delegatedTo === request.title &&
									i.text.trim() === request.request.trim() &&
									(i.status === "open" || i.status === "doing"),
							)
					: undefined;
			return {
				status: "refused",
				code: asked.rejected,
				...(same ? { id: same.id } : {}),
			};
		}
		c.assignments.set(asked.item.id, {
			itemId: asked.item.id,
			toolchainId: request.toolchainId,
			revisionId: request.revisionId,
			title: request.title,
			references: structuredClone(request.references),
			source: { ...request.source },
			...(request.basisRefs ? { basisRefs: [...request.basisRefs] } : {}),
			...(request.details ? { details: structuredClone(request.details) } : {}),
			// Its screen opens when the work starts. A screen form's assignment opens nothing: its screen is open already.
			...(request.adapterRef && !request.userMessage
				? { adapterRef: request.adapterRef }
				: {}),
		});
		c.revision++;
		if (!db) {
			c.kick();
			return { status: "accepted", id: asked.item.id };
		}
		const rollback = () => {
			c.assignments.delete(asked.item.id);
			c.agent.forget([asked.item.id]);
			c.revision++;
		};
		try {
			input.saveAssignment(db, c);
		} catch (error) {
			rollback();
			throw error;
		}
		return {
			status: "accepted",
			id: asked.item.id,
			committed: () => c.kick(),
			rollback,
		};
	}
	const dialoguePort: AgencyLayerPort & {
		/** The memory excluded records (a forget on its way, with a reference or without): the agency lets them go at once. */
		memoryExcludedInTransaction(
			db: Database,
			input: {
				conversationId: string;
				itemIds: readonly string[];
				messageIds: readonly string[];
			},
		): void;
	} = {
		memoryExcludedInTransaction: (_db, excluded) => {
			const c = convs.get(excluded.conversationId);
			if (c)
				input.exclude(c, [
					...excluded.messageIds,
					...excluded.itemIds.map((id) => `memory:${id}`),
				]);
		},
		assign: (request) => assign(request),
		assignWorkInTransaction: (db, request) => assign(request, db),
		isCurrentInputInTransaction: (db, input) => currentInput(deps, db, input),
		// Memory keeps the input of delivered speech with the message; a line handed to Live is asked for here.
		inputForMessageInTransaction: (_db, id) =>
			[...convs.values()].find((c) => c.proposals.has(id))?.proposals.get(id) ??
			null,
		// What the reply knows of the agent is placed in the reply itself (see `respond`).
		inputForContextInTransaction: () => ({ sources: [], complete: true }),
		stateForContextInTransaction: () => [],
		goalSlotsInTransaction: (db) => goalSlots(deps, db),
		steeredInTransaction: (_db: Database, runId: string) =>
			[...convs.values()].flatMap((c) => c.taken.get(runId) ?? []),
		// A scope exists for every conversation the agenda has seen (no scope is made inside a prompt's transaction).
		servesRepliesInTransaction: (_db: Database, conversationId: string) =>
			convs.has(conversationId) && agendaReady(deps),
		linkReplyResourcesInTransaction(db, conversationId, runId, messageId) {
			const c = convs.get(conversationId);
			c?.noteSearchReplies.get(runId)?.linkInTransaction(db, messageId);
			const read = c?.readNotes.get(runId);
			if (!c || !read?.length) return;
			const tickets = c.notes
				.filter((note) => read.includes(note.id))
				.map((note) => note.ticketId);
			if (tickets.length)
				deps.state?.linkFindingsInTransaction(
					db,
					conversationId,
					messageId,
					tickets,
				);
		},
		// What the reply was given, captured again at its adoption: gone means forgotten meanwhile.
		replyInputInTransaction: (db: Database, runId: string) => {
			const c = [...convs.values()].find((x) => x.given.has(runId));
			if (!c) return null;
			const refs = c.given.get(runId) ?? [];
			const goalNotes = refs
				.filter((ref) => ref.startsWith("note:goal-design-"))
				.flatMap(
					(ref) =>
						input.goalAgenda?.displayNoteInTransaction(db, ref.slice(5)) ?? [],
				);
			const inputSources = referencedInput(
				deps,
				db,
				[...citableNotes(c), ...goalNotes],
				refs,
			);
			const searched = c.noteSearchReplies.get(runId)?.inputInTransaction(db);
			return searched
				? {
						sources: [
							...new Set([...inputSources.sources, ...searched.sources]),
						],
						complete: inputSources.complete && searched.complete,
					}
				: inputSources;
		},
	};

	const conversationAgent: ConversationAgentPort = {
		system: () =>
			agencyReplyParts(deps.settings.get().agency, agendaReady(deps)),
		handsWork: () => true,
		operationContext(conversationId) {
			const c = serving(conversationId);
			if (!c) return;
			input.catchUp();
			return {
				quietSpeech: true,
				goalRegistration: !!input.goalAgenda,
				notes: replyNoteReferences(deps, c).notes.map(
					({ id, title, summary, at }) => ({
						id,
						title,
						summary,
						madeMinutesAgo: Math.max(0, Math.round((input.now() - at) / 60000)),
					}),
				),
			};
		},
		async respond(args) {
			const { run, signal } = args;
			const c = run ? serving(run.conversationId) : null;
			if ((!c || !run) && args.operation)
				return unavailableOperation(args.operation);
			const reply =
				c && run
					? await executeAgendaReply(input, c, run, args)
					: await runRespond({
							...args,
							emotion: deps.settings.get().agency.emotion,
						});
			const prepareSilentOutput =
				c && run
					? silentNoteOutput(
							input.prepareDisplay,
							c,
							run.runId,
							signal,
							input.goalAgenda?.noteForDisplay,
						)
					: undefined;
			return {
				text: reply.text,
				ended: reply.ended,
				calls: reply.calls,
				...("operationApplied" in reply &&
				typeof reply.operationApplied === "boolean"
					? { operationApplied: reply.operationApplied }
					: {}),
				...(prepareSilentOutput ? { prepareSilentOutput } : {}),
				...(reply.emotion
					? { emotion: deliveryEmotionOf(emotionName(reply.emotion)) }
					: {}),
			};
		},
	};

	return {
		dialoguePort,
		conversationAgent,
		status: (id: string) => buildAgendaStatus(input, id),
	};
}
