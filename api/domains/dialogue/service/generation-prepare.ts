import { lastVisibleAgent, workHistoryOf } from "./visible-history";
import { offerContext } from "./conversation-offers";
import type { InputOrigin } from "../../../infrastructure/model-input";
import { answerMessages, answerSessionContext } from "./answer-input";
import { generatedImageLines } from "./generated-image-text";
import { reservePendingImageObservations } from "./generated-images";
import type { Database } from "bun:sqlite";
import { recentDiagnostics } from "./diagnostic-evidence";
import { getLogger } from "../../../infrastructure/logger";
import type { WindowSnapshot } from "../../memory";
import type { ConversationEvent } from "../../continuity";
import {
	REFERENCE_WINDOW_TOKENS,
	estimateTextTokens,
	planWindow,
} from "../../inference";
import { createAnswerBudget } from "./answer-budget";
import type { HandlerDefinition } from "../../queue";
import { isSystemPrompt, type Run } from "../contracts";
import { byId, transition } from "../repository";
import { otherWorkInputMessages, workIntake } from "../repository/work-intake";
import { liveSession } from "../repository/specialist";
import { PASSED_FROM_ACTIVE_WORK } from "../contracts/specialist";
import { withAttachmentNotes } from "./attachment-context";
import {
	DEFAULT_DEADLINE_MS,
	DISPLAY_RECEIPT,
	type ChatMessage,
	type DialogueDeps,
	type FinalMessage,
	type GenerateInput,
	type GeneratePayload,
	type RoutedInput,
} from "./context";
import {
	conversationPrefixFrom,
	conversationSystem,
	placeCutInTransaction,
	inputMessageRevision,
	workingLimits,
	type ConversationPrefix,
} from "./conversation-input";
import { localHarness, routeConversation } from "./harness";
import { dataText, lineText } from "./input-text";
import { answerTicketInTransaction } from "./result-intake";
import { endRun } from "./run-end";
import {
	stateProjectionInTransaction,
	agencyStateLines,
	stateText,
} from "./state-text";
import { ASK_STEP } from "./tool-exchange";
import { screenLinesInTransaction } from "./resource-context";
import { currentRunScreen, noticeScreenClosed } from "./run-screen";
import { preparedMemoryInTransaction } from "./memory-refs";
import { currentSelf } from "./agent-self";
import { recordPromptSources } from "./generation-prepare-sources";
import { parkGenerationInTransaction } from "./targets-hold";
import { bindTextAnswerAuthority } from "./answer-adoption";

const log = getLogger("dialogue");
function logSources(
	prefix: ConversationPrefix,
	current: string[],
	imageSource?: string,
) {
	return {
		history: prefix.recent.map((entry) =>
			entry.collapsedMessageIds ? null : entry.messageId,
		),
		current,
		imageSource,
	};
}

/** The pending utterances: their texts (with the notes of their attachments) and the newest one's images. */
function pendingInput(
	deps: DialogueDeps,
	tx: Database,
	pending: readonly ConversationEvent[],
	traceInput?: boolean,
): {
	texts: string[];
	ids: string[];
	final: FinalMessage;
	attachments: Pick<ChatMessage, "attachments" | "sourceMessageId">;
	origins?: InputOrigin[];
} {
	if (pending.length === 0)
		return { texts: [], ids: [], final: { kind: "fixed" }, attachments: {} };
	const texts: string[] = [];
	const ids: string[] = [];
	const origins: InputOrigin[] | undefined = traceInput ? [] : undefined;
	let attachments: Pick<ChatMessage, "attachments" | "sourceMessageId"> = {};
	for (const event of pending) {
		const messageId = event.messageIds[0];
		const found = messageId
			? deps.conversation.messageInTransaction(tx, messageId)
			: null;
		if (!found) continue;
		ids.push(found.message.id);
		texts.push(
			withAttachmentNotes(found.message.text, found.message.attachments),
		);
		origins?.push({
			kind: "user",
			id: found.message.id,
			at: found.message.createdAt,
			...inputMessageRevision(deps, tx, found.message.id),
		});
		// One message's images go with the input (the newest that has any).
		if (found.message.attachments?.length)
			attachments = {
				attachments: found.message.attachments,
				sourceMessageId: found.message.id,
			};
	}
	if (texts.length === 0) throw new Error("run_input_missing");
	return {
		texts,
		ids,
		final: {
			kind: "utterances",
			seqs: pending.map((event) => event.seq),
			messageIds: pending.flatMap((event) => event.messageIds),
		},
		attachments,
		origins,
	};
}

/** A host notice's text: a notice's own fields as items, or its plain text. */
function noticeLines(text: string): string[] {
	try {
		const parsed = JSON.parse(text) as unknown;
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
			return Object.entries(parsed as Record<string, unknown>).flatMap(
				([key, value]) =>
					value === null || value === undefined || typeof value === "object"
						? []
						: [`- ${key}: ${lineText(String(value))}`],
			);
	} catch {
		// A plain notice text.
	}
	return [dataText(text)];
}

function noticeForAnswer(
	notAdopted: boolean,
	hostNote: string | null,
	noticeText: string | null,
	unresolved: ReadonlyArray<{ what: string }>,
) {
	return [
		...unresolved.map(
			({ what }) =>
				`「${lineText(what)}」の対象を決められず、何も変えていません。`,
		),
		...(notAdopted
			? [
					"前の返事は届けられませんでした。すでに頼んだ仕事は「## State」の assignments にあります。",
				]
			: []),
		...(hostNote ? [dataText(hostNote)] : []),
		...(noticeText !== null ? noticeLines(noticeText) : []),
	];
}

/** The specialist's hand-back as a line of the work (`## State`): who gave the words back, and on what. */
function handoffLine(handoff: string): string {
	try {
		const parsed = JSON.parse(handoff) as {
			specialist?: unknown;
			work?: unknown;
			label?: unknown;
		};
		const work = parsed.label ? `（作業「${String(parsed.label)}」）` : "";
		// Only this utterance came: the work goes on, and the next ones go to it again.
		return parsed.work === "active"
			? `${String(parsed.specialist ?? "")}${PASSED_FROM_ACTIVE_WORK}${work}`
			: `担当 ${String(parsed.specialist ?? "")} が今回の発言を担当の外として戻した${work}`;
	} catch {
		return handoff;
	}
}

/** The user's utterances of the run's own input, handled or not: what a generation that was not delivered answers again. */
function ownUtterances(
	events: DialogueDeps["continuity"]["events"],
	tx: Database,
	run: Run,
): ConversationEvent[] {
	return events
		.ofMessageInTransaction(tx, run.inputMessageId)
		.filter(
			(event) =>
				event.conversationId === run.conversationId &&
				event.type === "said" &&
				event.by === "user" &&
				!event.forgotten,
		);
}

/** The trigger of a generation: the utterances it handles, or what a host notice says. */
function triggerOf(
	run: Run,
	pending: readonly ConversationEvent[],
	noticeText: string | null,
	hostNote: string | null,
	notAdopted: boolean,
): Array<Record<string, unknown>> {
	const trigger: Array<Record<string, unknown>> = [];
	// The earlier generation acted and was not adopted (section 13): the log and the assignments show what it did.
	if (notAdopted) trigger.push({ kind: "not_adopted" });
	if (hostNote) trigger.push({ kind: "host_note", text: hostNote });
	if (pending.length)
		trigger.push({
			kind: "utterance",
			events: pending.map((event) => event.id),
		});
	if (trigger.length) return trigger;
	if (noticeText !== null) {
		try {
			const parsed = JSON.parse(noticeText) as unknown;
			if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
				return [parsed as Record<string, unknown>];
		} catch {
			// A plain notice text.
		}
		return [{ kind: run.sourceKind, text: noticeText }];
	}
	return [{ kind: run.sourceKind }];
}

/** How long after the agent asked back the user's next words are taken as the answer to it. */
const ASKED_MS = 5 * 60 * 1000;
/**
 * The toolchain a hand-over waits for the user's word on (unsaved work stands in its way), offered without a search.
 * The answer to that question ("discard it") names nothing a search with its words would find.
 */
function switchingCardInTransaction(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
): GenerateInput["switching"] {
	const switching = liveSession(tx, conversationId)?.pendingSwitch?.toolchainId;
	const revision = switching
		? deps.toolchains
				?.catalogInTransaction(tx)
				.find((entry) => entry.id === switching)?.revisionId
		: undefined;
	return (
		(revision ? deps.toolchains?.cardInTransaction(tx, revision) : undefined) ??
		null
	);
}

/** The excerpts shown to argument extraction from the agent's reply and earlier user utterances. */
const PREVIOUS_REPLY_CHARS = 200;

/** Keep the last host-confirmed state visible even when the reply uses a compacted transcript. */
function answerStateLines(
	lines: string[],
	screenLines: readonly { text: string }[],
	prefix: ConversationPrefix,
	routed?: RoutedInput,
) {
	if (!routed) {
		const viewing = screenLines.map(({ text }) => text);
		return viewing.length
			? [...lines.slice(0, 1), "提示中:", ...viewing]
			: lines.slice(0, 1);
	}
	if (prefix.recent.at(-1)?.collapsedMessageIds)
		return [...lines, "画面での会話は終了。返事待ちの提案や質問はありません。"];
	if (routed.displayRequested) return [...lines, DISPLAY_RECEIPT];
	return lines;
}

/** The host records needed by the conversation tools and argument extraction. */
function routedInputInTransaction(
	deps: DialogueDeps,
	tx: Database,
	input: {
		conversationId: string;
		nowMs: number;
		state: ReturnType<typeof stateProjectionInTransaction>;
		media: readonly { line: string }[];
		diagnostics: readonly { line: string; ref: string }[];
		lastAgent: {
			messageId: string | null;
			text: string;
			at: string;
			toolCalls?: ReadonlyArray<{ name: string; arguments: string }>;
		} | null;
		prefix: Pick<ConversationPrefix, "memory" | "earlier" | "recent">;
	},
): RoutedInput {
	const { lastAgent } = input;
	const lastMessage = lastAgent?.messageId
		? deps.conversation.messageInTransaction(tx, lastAgent.messageId)?.message
		: null;
	const lastRun = lastMessage?.runId ? byId(tx, lastMessage.runId) : null;
	const displayRequested =
		lastRun?.answerMessageId === lastMessage?.id
			? lastRun?.artifactOpenRevisionId
			: undefined;
	const askStep = lastAgent?.toolCalls?.find((call) => call.name === ASK_STEP);
	let asked: RoutedInput["asked"] = null;
	if (askStep && input.nowMs - Date.parse(lastAgent!.at) <= ASKED_MS) {
		try {
			const request = (JSON.parse(askStep.arguments) as { request?: unknown })
				.request;
			if (typeof request === "string" && request.trim()) asked = { request };
		} catch {
			// A step it cannot read asks nothing.
		}
	}
	return {
		memory: input.prefix.memory,
		displayRequested,
		// Words with no text (a voice message left empty) name nothing a request could point to.
		earlier: input.prefix.earlier
			.map((said) => lineText(said).slice(0, PREVIOUS_REPLY_CHARS))
			.filter((said) => said.trim()),
		state: stateText([
			...input.state.lines,
			...input.media.map(({ line }) => line),
			...input.diagnostics.map(({ line }) => line),
		]),
		diagnosticRefs: input.diagnostics.map(({ ref }) => ref),
		previousReply: lastAgent
			? lineText(lastAgent.text).slice(0, PREVIOUS_REPLY_CHARS)
			: null,
		...(deps.agency?.assignWorkInTransaction
			? workHistoryOf(input.prefix.recent)
			: {}),
		asked,
		resources: input.state.resources,
		switching:
			liveSession(tx, input.conversationId)?.pendingSwitch?.toolchainId ?? null,
		switchTarget:
			liveSession(tx, input.conversationId)?.pendingSwitch?.targetRef ?? null,
	};
}

/** The run's LARM request on the conversation's routes, taken once when its settings snapshot is there. */
export function captureLlmRoute(
	deps: DialogueDeps,
	tx: Database,
	runId: string,
	deadlineAtMs: number | null | undefined,
) {
	const { larm } = deps;
	if (!larm.captureInTransaction || larm.requestFor?.(tx, runId, "llm")) return;
	const snapshot = larm.snapshotInTransaction?.(tx);
	if (!snapshot) return;
	routeConversation(snapshot);
	for (const p of ["asr", "tts"] as const)
		snapshot.routes[p] = {
			...snapshot.routes[p],
			mode: "larm-only",
			cloudAllowed: false,
		};
	return larm.captureInTransaction(
		tx,
		runId,
		"llm",
		deadlineAtMs ?? Date.now() + DEFAULT_DEADLINE_MS,
		snapshot,
	);
}

function answerState(
	deps: DialogueDeps,
	tx: Database,
	current: Run,
	prefix: ConversationPrefix,
	liveScreen: NonNullable<ReturnType<typeof preparePrefix>>["liveScreen"],
	nowMs: number,
	handoff?: string,
) {
	const { conversationId } = current;
	const lastAgent = lastVisibleAgent(prefix.recent);
	const screenLines = screenLinesInTransaction(deps, tx, current);
	const screenScope =
		liveScreen &&
		deps.toolchains?.screenInTransaction?.(tx, liveScreen.artifactRevisionId)
			?.conversationScreen
			? {
					artifactRevisionId: liveScreen.artifactRevisionId,
					sessionId: liveScreen.sessionId,
				}
			: undefined;
	const state = stateProjectionInTransaction(deps, tx, {
		conversationId,
		run: current,
		screenLines,
		agencyLines: [],
		nowMs,
		lastAt: prefix.lastAt,
		lastAgent,
		state: deps.conversation.input.latestStateInTransaction(tx, conversationId),
		...(handoff ? { handoff: handoffLine(handoff) } : {}),
	});
	return { lastAgent, screenLines, screenScope, state };
}

function shownMessages(
	final: GenerateInput["final"],
	prefix: ConversationPrefix,
) {
	return [
		...new Set([
			...(final.kind === "utterances" ? final.messageIds : []),
			...(prefix.summarySourceRefs ?? []).filter((ref) => !ref.includes(":")),
		]),
	];
}
function preparePrefix(
	deps: DialogueDeps,
	tx: Database,
	current: Run,
	requestId: string | null | undefined,
	window: WindowSnapshot | null,
	pendingIds: Set<string>,
	nowMs: number,
	opening: boolean,
	preview: boolean,
) {
	const run = current;
	const { larm } = deps;
	const { conversationId } = current;
	const harness = localHarness;
	const system = conversationSystem(deps, tx, conversationId);
	const fixed = estimateTextTokens(system);
	const capacity = requestId
		? (larm.llmContextWindowInTransaction?.(tx, requestId) ?? null)
		: null;
	const plan = planWindow({
		window: capacity ?? REFERENCE_WINDOW_TOKENS,
		fixed,
	});
	if (!plan.usable) return null;
	// The recent conversation is cut by the host's fixed rules before it is drawn (section 6.1.1).
	const limits = workingLimits(plan, capacity !== null);
	const codex = !!(
		requestId && larm.llmUsesCodexInTransaction?.(tx, requestId)
	);
	const liveScreen = currentRunScreen(deps, tx, current);
	const placed = placeCutInTransaction(deps, tx, conversationId, {
		system,
		window,
		nowMs,
		pending: pendingIds,
		limits,
		// Until admission, the streamed call cannot compact a persisted run. Project its cut
		// in the savepoint and apply it with the same budget at admission.
		deferBudget: !opening && (limits.window !== undefined || codex),
		activeScreen: liveScreen ?? null,
	});
	window = placed.window;
	if (placed.reason && !preview)
		log.info("dialogue.input_cut", { reason: placed.reason, runId: run.id });
	const prefixInput = {
		harness,
		system,
		window,
		pending: pendingIds,
		traceInput: deps.contextInputs?.enabled(),
		assignRefs: true,
		separateMemory: limits.window !== undefined || codex,
		activeScreen: liveScreen ?? null,
	};
	const prefix = conversationPrefixFrom(deps, tx, conversationId, prefixInput);

	return { prefix, prefixInput, placed, plan, limits, codex, liveScreen };
}
function pendingEvents(
	deps: DialogueDeps,
	tx: Database,
	current: Run,
	notAdopted: boolean,
) {
	const { id, conversationId, sourceKind } = current;
	const events = deps.continuity.events;
	// A host notice speaks about what happened; a user's or a schedule's input is a pending utterance.
	const notice = sourceKind === "notice";
	const waiting = notice ? [] : events.pendingInTransaction(tx, conversationId);
	const heldByOtherRuns = deps.agency?.assignWorkInTransaction
		? otherWorkInputMessages(tx, conversationId, id)
		: null;
	// The earlier generation handled the run's utterance with its first action (a request to the memory) and was not
	// delivered: the reply is still the answer to that request, so it stays the input, not a line of the history.
	const priorIntake = workIntake(tx, id);
	const workReplay =
		notAdopted && !!priorIntake && priorIntake.state !== "cancelled";
	const pending =
		!notice && (workReplay || (notAdopted && waiting.length === 0))
			? ownUtterances(events, tx, current)
			: waiting.filter(
					(event) => !event.messageIds.some((id) => heldByOtherRuns?.has(id)),
				);
	return { notice, notAdopted, pending, workReplay };
}

/**
 * The claim-time half of a generation (the conversation input specification, sections 3 to 8): the pending
 * utterances it handles, the cut of the recent conversation, and the messages (the system part, `## Memory`, the
 * recent conversation, then `## State` with `## Host notice` and `## User`), all fixed inside the claim transaction.
 */
export function createPrepare(
	deps: DialogueDeps,
	opening?: {
		owned: boolean;
		unresolved: readonly { what: string }[];
		checkHistory(
			db: Database,
			prefix: ConversationPrefix,
			pending: ReadonlySet<string>,
		): void;
		preview?: { run: Run; text: string; requestId: string };
	},
): HandlerDefinition<
	GeneratePayload,
	GenerateInput,
	unknown
>["prepareInTransaction"] {
	const { conversation, larm, clock, memory } = deps;
	const events = deps.continuity.events;
	const preview = opening?.preview;
	return (tx, claim) => {
		const run = preview?.run ?? byId(tx, claim.payload.runId);
		if (!run || run.status !== "queued" || run.jobId !== claim.jobId)
			return { status: "stale", reason: "run_not_queued" };
		// A forget the agency has not settled yet would still be in this prompt: the run waits behind it.
		if (!preview && parkGenerationInTransaction(deps, tx, run, claim))
			return { status: "stale", reason: "targets_pending" };
		if (!preview && !transition(tx, run.id, run.revision, "running", clock()))
			return { status: "stale", reason: "run_changed" };
		const current = preview
			? { ...run, status: "running" as const, revision: run.revision + 1 }
			: (byId(tx, run.id) as Run);
		if (noticeScreenClosed(deps, tx, current)) {
			endRun(deps, tx, current, "cancelled", "screen_closed");
			return { status: "stale", reason: "screen_closed" };
		}
		const conversationId = run.conversationId;
		const nowMs = Date.parse(clock());
		const agent = preview
			? undefined
			: answerTicketInTransaction(deps, tx, current);
		const { notice, notAdopted, pending, workReplay } = pendingEvents(
			deps,
			tx,
			current,
			claim.payload.notAdopted === true,
		);
		// A host note (a specialist switch to confirm) is this run's trigger.
		const hostNote = claim.payload.commandNote ?? null;
		if (
			!preview &&
			!notice &&
			!hostNote &&
			!notAdopted &&
			pending.length === 0
		) {
			// An earlier generation handled this utterance already.
			endRun(deps, tx, current, "cancelled", "utterance_handled");
			return { status: "stale", reason: "utterance_handled" };
		}
		const failPrepare = (reason: string) => {
			if (!preview) endRun(deps, tx, current, "failed", reason);
			return { status: "stale" as const, reason };
		};
		let window: WindowSnapshot | null = null;
		try {
			window = memory?.windowForRunInTransaction(tx, conversationId) ?? null;
		} catch (error) {
			if (error instanceof Error && error.message === "memory_blocked")
				return failPrepare("memory_blocked");
			throw error;
		}
		if (!preview) captureLlmRoute(deps, tx, run.id, claim.deadlineAtMs);
		const requestId =
			preview?.requestId ?? larm.requestFor?.(tx, run.id, "llm");
		const storedAnswer =
			opening?.owned ??
			(!workReplay &&
				bindTextAnswerAuthority(deps, tx, current, requestId, claim));
		const harness = localHarness;
		// This run's context is fixed by the host: the server must neither trim nor reorder it.
		if (requestId)
			try {
				larm.setContextPolicyInTransaction?.(tx, requestId, "exact");
			} catch (error) {
				if (error instanceof Error && error.message === "permission_revoked")
					return failPrepare("permission_revoked");
				throw error;
			}
		const pendingIds = new Set(pending.flatMap((event) => event.messageIds));
		if (preview) pendingIds.add(run.inputMessageId);
		const context = preparePrefix(
			deps,
			tx,
			current,
			requestId,
			window,
			pendingIds,
			nowMs,
			!!opening,
			!!preview,
		);
		if (!context) return failPrepare("window_too_small");
		const { prefix, prefixInput, placed, plan, limits, codex, liveScreen } =
			context;
		opening?.checkHistory(tx, prefix, pendingIds);
		window = placed.window;
		const drawn = pendingInput(
			deps,
			tx,
			pending,
			deps.contextInputs?.enabled(),
		);
		const { texts, ids, attachments, origins } = drawn;
		let final = drawn.final;
		if (preview) {
			texts.push(preview.text);
			ids.push(run.inputMessageId);
			final = {
				kind: "utterances",
				seqs: final.kind === "utterances" ? final.seqs : [],
				messageIds: ids,
			};
		}
		// The images the agency's assignments made are looked at once; what was seen of them is told below.
		if (!preview && !notice)
			reservePendingImageObservations(deps, tx, conversationId);
		const media = notice
			? []
			: generatedImageLines(deps, tx, conversationId, prefix.since);
		let cutAtSend = placed.reason;
		const observeInput = preview
			? undefined
			: deps.contextInputs?.begin(tx, current, () => cutAtSend);
		const noticeText = notice
			? (conversation.messageInTransaction(tx, run.inputMessageId)?.message
					.text ?? null)
			: null;
		// What the agency could not settle of the user's forgets and corrections: told once, nothing was changed.
		const unresolved =
			opening?.unresolved ??
			deps.steward?.takeUnresolvedTargetsInTransaction(tx, conversationId) ??
			[];
		const noticeBody = noticeForAnswer(
			notAdopted,
			hostNote,
			noticeText,
			unresolved,
		);
		const { lastAgent, screenLines, screenScope, state } = answerState(
			deps,
			tx,
			current,
			prefix,
			liveScreen,
			nowMs,
			claim.payload.specialistHandoff,
		);
		const diagnostics = notice
			? []
			: recentDiagnostics(deps, tx, conversationId);
		const userTurn =
			final.kind === "utterances" && !isSystemPrompt(current.sourceKind);
		const { offers, sources } = userTurn
			? offerContext(deps, tx, current, state.lines)
			: { offers: [], sources: [] };
		const selfContext = userTurn
			? currentSelf(
					deps,
					tx,
					conversationId,
					nowMs,
					prefix,
					attachments.sourceMessageId,
				)
			: undefined;
		// Scheduled prompts can receive an answer but carry no authority to control or start work.
		const routed = userTurn
			? routedInputInTransaction(deps, tx, {
					conversationId,
					nowMs,
					state,
					media,
					diagnostics,
					lastAgent,
					prefix,
				})
			: undefined;

		const messages = answerMessages(prefix, {
			self: selfContext,
			stateLines: answerStateLines(state.lines, screenLines, prefix, routed),
			askedRequest: routed?.asked?.request,
			agencyLines: agencyStateLines(deps, tx, conversationId),
			media,
			diagnostics,
			notice: noticeBody,
			texts,
			attachments,
			trace: observeInput
				? { nowMs, noticeId: notice ? run.inputMessageId : undefined, origins }
				: undefined,
		});
		if (!preview)
			recordPromptSources(deps, tx, {
				runId: run.id,
				conversationId,
				prefix,
				pendingIds: new Set([...pendingIds, ...sources]),
				agentSources: selfContext?.facts?.facts.map((f) => f.source),
				media,
				notAdopted,
			});
		const shownForMemory = shownMessages(final, prefix);
		const budget = createAnswerBudget(
			deps,
			current,
			prefixInput,
			prefix,
			limits,
			plan,
			{
				requestId: requestId ?? undefined,
				codex,
				preview: !!preview,
				self: selfContext,
				onCut: (reason) => {
					cutAtSend = reason;
				},
			},
		);
		return {
			status: "ready",
			input: {
				runId: run.id,
				inputMessageId: run.inputMessageId,
				selfContext,
				intakeRequestId: deps.openingIntents?.get(run.id)?.requestId,
				lastSeq: events.latestSeqInTransaction(tx, conversationId),
				jobId: claim.jobId,
				revision: current.revision,
				conversationId,
				...(requestId ? { requestId } : {}),
				...(storedAnswer ? { storedAnswer: true as const } : {}),
				harness,
				limits: budget.history,
				fitHistory: budget.fit,
				codexLog:
					codex && routed && final.kind === "utterances"
						? logSources(prefix, ids, attachments.sourceMessageId)
						: undefined,
				messages,
				...(observeInput ? { observeInput } : {}),
				utterances: texts,
				...(routed ? { routed } : {}),
				final,
				trigger: triggerOf(current, pending, noticeText, hostNote, notAdopted),
				...(agent ? { agent } : {}),
				memoryItemIds: prefix.memoryItemIds,
				...(prefix.reviewedMemory
					? {
							reviewedMemoryPeerIds: prefix.reviewedMemory.peerIds,
							reviewedMemoryRefs: prefix.reviewedMemory.refs,
						}
					: {}),
				cut: placed.reason,
				inputRevision: prefix.cut?.revision ?? 0,
				offers,
				...(screenScope ? { screenScope } : {}),
				switching: switchingCardInTransaction(deps, tx, conversationId),
				sessionContext: answerSessionContext(
					prefix,
					limits.window !== undefined,
				),
				...(window && memory && prefix.refsKey
					? {
							memory: preparedMemoryInTransaction(memory, tx, {
								window,
								shownMessageIds: shownForMemory,
								refsKey: prefix.refsKey,
							}),
						}
					: {}),
			},
		};
	};
}
