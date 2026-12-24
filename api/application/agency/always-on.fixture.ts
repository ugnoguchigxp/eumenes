import type { LlmPort, LlmRequest, ToolDefinition } from "eumenes-agency";
import { createSteeringInbox } from "eumenes-steer";
import { SET_QUIET, START_PREPARATION } from "eumenes-agency/agenda";
import {
	createAgencyStatePort,
	type ConversationResourcePort,
} from "../../domains/dialogue";
import { createAlwaysOnHost } from "./always-on-host";
import { settle } from "../../infrastructure/wait-for";
import { harness } from "../toolchain/toolchain.fixture";
import type { imageFixture } from "../media/image.fixture";
import type { AgencyHostDeps, NoteDocumentPort } from "./host-types";
import { createContinuityService } from "../../domains/continuity";
import { createGoalsService } from "../../domains/goals";
import { createMemoryHostConnection } from "../memory-host";
import {
	createAgendaGoalStore,
	forgetGoalDocuments,
	goalForgetDeps,
} from "./goal-agenda";
import { join } from "node:path";
import { backgroundPlanSchema, followUpPlanSchema } from "./background-plan";
import { planSchema } from "eumenes-agency/agenda";
import { createNoteDocuments } from "./note-documents";
import type { ArchivePort } from "../../domains/markdown";

const offline = async (): Promise<never> => {
	throw new Error("offline");
};
export const offlineNoteArchive: ArchivePort = {
	available: () => false,
	binding: () => null,
	capabilities: offline,
	list: offline,
	read: offline,
	save: offline,
};

export type CallKind =
	| "plan"
	| "check"
	| "ask_check"
	| "compose"
	| "records"
	| "target"
	| "development"
	| "goal_mock"
	| "goal_verify";

/** Which of the agenda's four model calls a request is, by the call's own instruction. */
export function callKind(request: { system: string }): CallKind {
	if (request.system.startsWith("開発結果の整理です。")) return "development";
	if (request.system.includes("この呼び出しは「計画」")) return "plan";
	if (request.system.includes("調べものの重複チェック")) return "check";
	if (request.system.includes("質問の聞き直しチェック")) return "ask_check";
	if (request.system.includes("話す文を書く")) return "compose";
	if (request.system.includes("記録係")) return "records";
	if (request.system.includes("整理係")) return "target";
	if (request.system.includes("Claude Code モックです")) return "goal_mock";
	if (request.system.includes("模擬成果物を目標と設計書に照らして検査"))
		return "goal_verify";
	throw new Error("fixture_unknown_call");
}

export const noRecords = (): Record<"plans" | "questions", unknown[]> => ({
	plans: [],
	questions: [],
});
export const planNothing = () => ({ add: [], drop: [], focus: "" });
export const composeDecline = () => ({
	utterance: null,
	emotion: null,
	decline: "fixture",
	questions: 0,
	choice: false,
});
export const composeSay = (utterance: string) => ({
	utterance,
	emotion: null,
	decline: null,
	questions: 0,
	choice: false,
});

const fallback = (kind: CallKind) =>
	kind === "development"
		? {
				work: "担当の作業が終了しました。",
				checks: [],
				remaining: [],
				requiredChecks: [],
				decisions: [],
				review: null,
			}
		: kind === "plan"
			? planNothing()
			: kind === "check"
				? { verdict: "new", coveredBy: null, request: null, reason: "fixture" }
				: kind === "ask_check"
					? { verdicts: [] }
					: kind === "records"
						? noRecords()
						: kind === "target"
							? { targets: [], term: null }
							: composeDecline();

export async function agendaFixture(
	options: {
		curiosity?: AgencyHostDeps["curiosity"];
		/** The scripted model: the value each call returns (default: nothing to plan, nothing to say). */
		script?(
			kind: CallKind,
			request: LlmRequest<unknown>,
			n: number,
			signal: AbortSignal,
		): unknown | Promise<unknown>;
		media?: ReturnType<typeof imageFixture>;
		/** More of the toolchain harness's own seams (a music gateway, a model that answers more than one media plan). */
		harness?: NonNullable<Parameters<typeof harness>[0]>;
		/** Which toolchains the agenda's catalog shows (with `media`: the image one). */
		catalog?: (revisionId: string) => boolean;
		routeSpeech?: NonNullable<AgencyHostDeps["routeSpeechInTransaction"]>;
		steering?: boolean;
		webNote?: NonNullable<Parameters<typeof harness>[0]>["webNote"];
		dialogue?: Pick<
			NonNullable<Parameters<typeof harness>[0]>,
			"voiceText" | "firstRound"
		>;
		/** Drive assignments through dialogue's actual delegate operation. */
		connectAssignments?: boolean;
		/** Run the structured work decision before generating the conversation reply. */
		routeWork?: boolean;
		pausedConversations?: AgencyHostDeps["pausedConversations"];
		developmentPreview?: AgencyHostDeps["developmentPreview"];
		goals?: Pick<
			NonNullable<AgencyHostDeps["agendaGoals"]>,
			"designer" | "analysisMs" | "trace"
		>;
		/** How many looks find a shown note's document still being saved. */
		noteSavingPolls?: number;
		/** The real note index and its forget hooks, installed before the harness recovers Memory. */
		noteSearch?: boolean;
		/** The conversation's active screen-bound work, as dialogue tells it (null: none). */
		screenWork?: (conversationId: string) => string | null;
		/** The messages a specialist session took or said, as dialogue records them. */
		sessionMessages?: ReadonlySet<string>;
	} = {},
) {
	let host: ReturnType<typeof createAlwaysOnHost>;
	let realDocuments: ReturnType<typeof createNoteDocuments> | undefined;
	let ledger: ConversationResourcePort | undefined;
	const h = await harness({
		memory: true,
		resources: true,
		everyday: true,
		...(options.connectAssignments
			? {
					agency: {
						assign: (input) => host.dialoguePort.assign!(input),
						...(options.routeWork
							? {
									assignWorkInTransaction: (
										...args: Parameters<
											NonNullable<
												ReturnType<
													typeof createAlwaysOnHost
												>["dialoguePort"]["assignWorkInTransaction"]
											>
										>
									) => host.dialoguePort.assignWorkInTransaction!(...args),
								}
							: {}),
						servesRepliesInTransaction: (db, id) =>
							host.dialoguePort.servesRepliesInTransaction!(db, id),
						steeredInTransaction: (db, runId) =>
							host.dialoguePort.steeredInTransaction!(db, runId),
						linkReplyResourcesInTransaction: (...args) =>
							host.dialoguePort.linkReplyResourcesInTransaction?.(...args),
						replyInputInTransaction: (...args) =>
							options.noteSearch
								? (host.dialoguePort.replyInputInTransaction?.(...args) ?? null)
								: null,
					},
				}
			: {}),
		...(options.dialogue || options.connectAssignments
			? {
					...options.dialogue,
					conversationAgent: {
						system: () => host.conversationAgent.system(),
						handsWork: () => host.conversationAgent.handsWork?.() ?? false,
						operationContext: (id) =>
							host.conversationAgent.operationContext?.(id),
						respond: (args) => host.conversationAgent.respond(args),
					},
				}
			: {}),
		...(options.webNote ? { webNote: options.webNote } : {}),
		...(options.media
			? { model: options.media.model, imageGateway: options.media.gateway }
			: {}),
		...options.harness,
		// Tests requesting a detailed intake script must explicitly choose the handoff on the first call.
		...(options.routeWork &&
			options.harness?.structuredResponse && {
				firstRound: (tools, question, messages) =>
					tools.some((t) => t.function.name === "request_intake")
						? { calls: [{ name: "request_intake", args: {} }] }
						: (options.harness?.firstRound ?? options.dialogue?.firstRound)?.(
								tools,
								question,
								messages,
							),
			}),
		beforeMemoryRecovery(input) {
			options.harness?.beforeMemoryRecovery?.(input);
			if (!options.noteSearch || !input.markdown) return;
			realDocuments = createNoteDocuments({
				store: input.store,
				markdown: input.markdown,
				scratch: options.harness?.scratch,
				ledger: () => ledger,
			});
			input.memory.registerForgetPurge(
				realDocuments.purgeInTransaction,
				realDocuments.planForgetInTransaction,
			);
		},
	});
	ledger = h.dialogue.resourceLedger;
	const config = h.settings.get();
	config.agency.emotion = false;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: config.revision,
		settings: config,
		keys: [],
	});
	let now = Date.now(),
		serial = 0,
		published = 0,
		foreground = false;
	const goalsService = options.goals
		? createGoalsService(() => new Date(now).toISOString())
		: undefined;
	const goalStore = goalsService
		? createAgendaGoalStore(h.store, goalsService)
		: undefined;
	const memoryHost = options.goals
		? createMemoryHostConnection(h.memory!, h.dir)
		: undefined;
	const timers = new Map<number, { at: number; fn(): void }>();
	const requests: LlmRequest<unknown>[] = [];
	const kinds: CallKind[] = [];
	const signals: AbortSignal[] = [];
	const activities = new Set<() => void>();
	const gestures = new Set<(at: number) => void>();
	const voices = new Set<() => void>();
	const steering = createSteeringInbox({ now: () => now });
	const port = createAgencyStatePort({
		agents: h.toolchain.agents,
		toolchains: h.routing,
		execution: () => h.executionPort,
		settings: h.settings,
		resources: h.resources,
		producesInTransaction: h.toolchain.capabilities.producesInTransaction,
		memory: h.memory!,
		queue: h.queue,
		repairDiagnostic: h.dialogue.repairDiagnosticReferenceInTransaction,
		now: () => now,
	});
	const catalogOf = (db: Parameters<typeof port.catalogInTransaction>[0]) =>
		port
			.catalogInTransaction(db)
			.filter(
				(c) =>
					options.catalog?.(c.revisionId) ??
					(!options.media ||
						c.revisionId.startsWith("toolchain:image.create@")),
			);
	/** The Markdown domain's side of a shown note, in memory: saved after `noteSavingPolls` looks, then linked. */
	const documents = {
		started: [] as Array<{ id: string; title: string; markdown: string }>,
		originals: new Map<string, { title: string; markdown: string }>(),
		links: [] as Array<{ messageId: string; uri: string; label: string }>,
		forgotten: [] as string[],
		polls: new Map<string, number>(),
		failing: null as string | null,
	};
	const modeledDocuments: NoteDocumentPort = {
		readInTransaction(_db, id) {
			return documents.forgotten.includes(id.replace(/^doc-/u, ""))
				? null
				: (documents.originals.get(id) ?? null);
		},
		startInTransaction(_db, note) {
			const id = `doc-${note.noteId}`;
			documents.originals.set(id, {
				title: note.title,
				markdown: note.markdown,
			});
			if (!documents.started.some((d) => d.id === id)) {
				documents.started.push({
					id,
					title: note.title,
					markdown: note.markdown,
				});
				documents.polls.set(id, options.noteSavingPolls ?? 0);
			}
			return id;
		},
		stateInTransaction(_db, id) {
			const left = documents.polls.get(id) ?? 0;
			if (left > 0) {
				documents.polls.set(id, left - 1);
				return "pending";
			}
			if (documents.failing) return { code: documents.failing };
			return {
				uri: `eumenes://markdown.document/generated-${id}`,
				label: documents.started.find((d) => d.id === id)!.title,
			};
		},
		linkInTransaction(_db, input) {
			documents.links.push({
				messageId: input.messageId,
				uri: input.uri,
				label: input.label,
			});
		},
		forget(_conversationId, noteIds) {
			documents.forgotten.push(...noteIds);
		},
	};
	const noteDocuments = realDocuments ?? modeledDocuments;
	// The harness keeps its continuity service to itself: this one reads and writes the same tables.
	const continuity = createContinuityService();
	const deps = {
		previewWorkInTransaction: h.dialogue.previewWorkInTransaction,
		developmentPreview: options.developmentPreview,
		...(options.curiosity ? { curiosity: options.curiosity } : {}),
		noteDocuments,
		...(options.screenWork
			? {
					screenWorkInTransaction: (_db: unknown, id: string) =>
						options.screenWork!(id),
				}
			: {}),
		...(options.sessionMessages
			? {
					sessionMessagesInTransaction: (
						_db: unknown,
						ids: readonly string[],
					) =>
						new Set([...ids].filter((id) => options.sessionMessages!.has(id))),
				}
			: {}),
		store: h.store,
		conversation: h.conversation,
		settings: h.settings,
		memory: h.memory!,
		continuity,
		...(goalStore && goalsService && memoryHost
			? {
					agendaGoals: {
						...options.goals,
						...goalForgetDeps(goalsService),
						mockDir: join(h.dir, "goal-mock"),
						store: goalStore,
						readMemory: memoryHost.readForGoals,
						isGoalContextCurrent: memoryHost.isGoalContextCurrent,
					},
				}
			: {}),
		state: { ...port, catalogInTransaction: catalogOf },
		inference: {
			foregroundBusy: () => foreground,
			onActivity(listener: () => void) {
				activities.add(listener);
				return () => {
					activities.delete(listener);
				};
			},
			onScreenGesture(listener: (at: number) => void) {
				gestures.add(listener);
				return () => {
					gestures.delete(listener);
				};
			},
		},
		onVoiceInput(listener: () => void) {
			voices.add(listener);
			return () => {
				voices.delete(listener);
			};
		},
		createLlm: (
			next: Parameters<
				Parameters<typeof createAlwaysOnHost>[0]["createLlm"]
			>[0],
		): LlmPort => ({
			async complete<T>(request: LlmRequest<T>, signal: AbortSignal) {
				next(request as LlmRequest<unknown>);
				const kind = callKind(request);
				requests.push(request as LlmRequest<unknown>);
				kinds.push(kind);
				signals.push(signal);
				let value = await (options.script?.(
					kind,
					request as LlmRequest<unknown>,
					requests.length,
					signal,
				) ?? fallback(kind));
				if (
					kind === "compose" &&
					value &&
					typeof value === "object" &&
					"utterance" in value &&
					value.utterance &&
					!("reportRefs" in value)
				) {
					const item = JSON.parse(request.prompt.split("\n\n")[0]!).item;
					if (item?.report) value = { ...value, reportRefs: [item.report] };
				}
				if (
					Object.is(request.schema, backgroundPlanSchema) ||
					Object.is(request.schema, followUpPlanSchema)
				) {
					const withReview = Object.is(request.schema, followUpPlanSchema);
					const {
						assessment = null,
						nextCheck = null,
						...plainValue
					} = (value ?? {}) as Record<string, unknown>;
					const { followUp = null } = plainValue;
					if (withReview) delete plainValue.followUp;
					// Some scripts already declare public/work. Preserve that decision on the extended wire too.
					value = {
						...plainValue,
						assessment,
						nextCheck,
						...(withReview ? { followUp } : {}),
					};
					const plain = planSchema.safeParse(plainValue);
					if (plain.success)
						value = {
							...plain.data,
							assessment,
							nextCheck,
							...(withReview ? { followUp } : {}),
							add: plain.data.add.map((item) => ({
								...item,
								researchSource: item.kind === "research" ? "public" : null,
							})),
						};
				}
				signal.throwIfAborted();
				return {
					value: request.schema.parse(value),
					model: "fixture",
					inputTokens: 1,
					outputTokens: 1,
					cacheReadTokens: 0,
					latencyMs: 1,
				};
			},
		}),
		busyConversations: () => new Set<string>(),
		...(options.pausedConversations
			? { pausedConversations: options.pausedConversations }
			: {}),
		recordSpokeInTransaction: () => {},
		publish: () => {
			published++;
		},
		nowMs: () => now,
		setTimer(fn: () => void, ms: number) {
			timers.set(++serial, { at: now + ms, fn });
			return serial;
		},
		clearTimer(id: unknown) {
			timers.delete(id as number);
		},
		...(options.steering === false ? {} : { steering }),
		...(options.media
			? {
					researchRevision: (catalog: ReadonlyArray<{ revisionId: string }>) =>
						catalog.find((c) =>
							c.revisionId.startsWith("toolchain:image.create@"),
						)?.revisionId,
				}
			: {}),
		...(options.routeSpeech
			? { routeSpeechInTransaction: options.routeSpeech }
			: {}),
	};
	if (goalStore)
		h.memory!.registerForgetPurge((db, purge) =>
			forgetGoalDocuments(
				db,
				goalStore,
				noteDocuments,
				h.memory!.referenceInputs,
				purge,
			),
		);
	host = createAlwaysOnHost(deps);
	h.memory!.registerForgetPurge(
		(db, p) => host.forgetInTransaction(db, p),
		(db, p) => host.planForgetInTransaction(db, p),
	);
	return {
		h,
		requests,
		kinds,
		signals,
		documents,
		noteDocuments,
		goalStore,
		goalsService,
		memoryHost,
		port,
		deps,
		steering,
		get host() {
			return host;
		},
		get now() {
			return now;
		},
		/** How many times the host told the screens something changed outside a commit (its thoughts). */
		get published() {
			return published;
		},
		/** The calls of one kind, in order. */
		calls: (kind: CallKind) => requests.filter((_, i) => kinds[i] === kind),
		async start() {
			await memoryHost?.recover();
			await memoryHost?.listen();
			memoryHost?.start();
			await host.recover();
			host.start();
			await host.attend("ao");
			await settle();
		},
		async user(id: string, conversationId = "ao", text = `fixture ${id}`) {
			await h.store.write((db) =>
				h.conversation.appendInTransaction(db, {
					id,
					conversationId,
					role: "user",
					text,
					runId: null,
					createdAt: new Date(now).toISOString(),
				}),
			);
			await settle();
		},
		async assistant(id: string, text: string, conversationId = "ao") {
			await h.store.write((db) =>
				h.conversation.appendInTransaction(db, {
					id,
					conversationId,
					role: "assistant",
					text,
					runId: null,
					createdAt: new Date(now).toISOString(),
				}),
			);
			await settle();
		},
		/** Time spent inside a scripted call, before control returns to the timer queue. */
		elapse(ms: number) {
			now += ms;
		},
		async advance(ms = 10_000) {
			now += ms;
			for (const [id, timer] of Array.from(timers))
				if (timer.at <= now) {
					timers.delete(id);
					timer.fn();
				}
			await settle();
		},
		/** The user pressed or typed on a screen now (a sign they are there). */
		async gesture() {
			for (const listener of gestures) listener(now);
			await settle();
		},
		/** A recording of the user's voice reached the server now. */
		async voice() {
			for (const listener of voices) listener();
			await settle();
		},
		/** Whether the main conversation holds the model now (what `setBusy` set). */
		busy: () => foreground,
		setBusy(value: boolean) {
			foreground = value;
			for (const listener of activities) listener();
		},
		async restart() {
			await host.close();
			host = createAlwaysOnHost(deps);
			await host.recover();
			host.start();
			await settle();
		},
		async close() {
			await host.close();
			await memoryHost?.close();
			await h.close();
		},
	};
}

/** A reply of the conversation's agent that calls the given tools (one model call, then the answer). */
export async function replyWith(
	f: Awaited<ReturnType<typeof agendaFixture>>,
	tools: Array<{ name: string; arguments: Record<string, unknown> }>,
	options: {
		conversationId?: string;
		runId?: string;
		messageIds?: string[];
		readOnly?: boolean;
		intake?: Parameters<typeof f.host.conversationAgent.respond>[0]["intake"];
		host?: Pick<typeof f.host, "conversationAgent">;
		/** The host's own read tools: the names it offers (each answers `host tool`). */
		hostTools?: readonly string[];
		pendingDisplay?: () => void;
	} = {},
) {
	let call = 0;
	const seen: Array<{ role: string; content: string }[]> = [];
	const toolDefinitions: ReadonlyArray<ToolDefinition>[] = [];
	const reply = await (options.host ?? f.host).conversationAgent.respond({
		run: {
			conversationId: options.conversationId ?? "ao",
			runId: options.runId ?? "run-1",
			messageIds: options.messageIds ?? ["user-a"],
		},
		messages: [
			{ role: "system", content: "fixture system" },
			{ role: "user", content: "## User\nfixture user" },
		],
		...(options.readOnly ? { readOnly: true } : {}),
		...(options.intake ? { intake: options.intake } : {}),
		chat: {
			async complete(request) {
				seen.push(request.messages.map((m) => ({ ...m })));
				toolDefinitions.push(request.tools);
				call++;
				return call === 1 && tools.length
					? {
							text: "",
							toolCalls: tools.map((t, i) => ({
								id: `call-${i}`,
								name: t.name,
								arguments: JSON.stringify(t.arguments),
							})),
						}
					: { text: "fixture answer", toolCalls: [] };
			},
		},
		tools: {
			tools: (options.hostTools ?? []).map((name) => ({
				name,
				description: name,
				parameters: { type: "object", properties: {} },
			})),
			call: async () => ({ content: "host tool" }),
		},
		signal: new AbortController().signal,
		onDelta: () => {},
		pendingDisplay: options.pendingDisplay,
		maxToolCalls: 0,
	});
	return {
		reply,
		seen,
		offered: toolDefinitions.map((tools) => tools.map((tool) => tool.name)),
		toolDefinitions,
	};
}

export const promiseResearch = [
	{ name: SET_QUIET, arguments: { scope: "all", kind: "said", minutes: 30 } },
	{
		name: START_PREPARATION,
		arguments: { request: "fixture promised research", askedByUser: true },
	},
];
