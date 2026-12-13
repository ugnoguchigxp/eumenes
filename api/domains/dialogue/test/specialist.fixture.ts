import { join } from "node:path";
import { rmSync } from "node:fs";
import { waitFor } from "../../../infrastructure/wait-for";
import type { NativeToolCall } from "../../../infrastructure/chat-stream";
import type { ToolchainCard, ToolchainRuntimeMeta } from "../../capabilities";
import {
	createContinuityService,
	type ConversationEvent,
} from "../../continuity";
import { createConversationService } from "../../conversation";
import { defaults } from "../../settings";
import type { CallSession, DialogueInference, Receipt } from "../../inference";
import { createMemoryService, type MemoryService } from "../../memory";
import { createQueue } from "../../queue";
import { createDialogueService } from "..";
import type {
	AgencyLayerPort,
	RejectedDraft,
	SpecialistPort,
	SpecialistSet,
	StewardPort,
} from "../contracts";
import type { ImagePort } from "../contracts/image";
import type { ToolchainRoutingPort } from "../contracts/toolchains";
import type { ChatMessage } from "../service/context";
import {
	IMAGE,
	sectionLines,
	type Call,
	type Step,
} from "./generation.fixture";
import { openDialogueStore } from "./store.fixture";
import { testConversationAgent } from "./conversation-agent.fixture";
import { conversationSteps } from "./conversation-steps.fixture";

export { IMAGE, type Call, type Step };

/** A routed turn's choice, as the model answers it (held to the schema the host built). */
export const choice = (value: Record<string, unknown>): Step => ({
	text: JSON.stringify(value),
});
export const REVISION = "toolchain:fake.studio@1";
export const OTHER_REVISION = "toolchain:fake.other@1";
export const ADAPTER = "adapter:fake-studio@1";
export const OTHER_ADAPTER = "adapter:fake-other@1";
export const STUDIO_ARTIFACT = "artifact:fake.studio@1";

/** The session toolchains the scripted conversation can hand over to. */
const sessionCard = (
	revisionId: string,
	id: string,
	title: string,
): ToolchainCard => ({
	revisionId,
	id,
	functionName: id.replace(".", "_"),
	title,
	summary: "共同で作る",
	useWhen: ["作る"],
	execution: "session",
	redirects: [],
	score: { rank: 1, ftsRank: null, similarity: null, fromHistory: false },
});
export const STUDIO = sessionCard(REVISION, "fake.studio", "制作担当");
export const OTHER = sessionCard(OTHER_REVISION, "fake.other", "別の担当");

export const NO_AGENT: SpecialistSet["agent"] = {
	document: null,
	sharedTools: [],
};
export const DOCUMENT_AGENT: SpecialistSet["agent"] = {
	document: {
		ref: "workspace:fake.document@1",
		path: "page.json",
		mediaType: "application/json",
	},
	sharedTools: [],
};

export type Options = {
	/** Real memory service (its journal in the test directory); default true. */
	memory?: boolean;
	/** The studio's time limits; the other toolchain keeps the host defaults. */
	limits?: SpecialistSet["timeLimits"];
	/** The studio's agent settings: a work document makes the host offer doc.* tools. */
	agent?: SpecialistSet["agent"];
	/** The agency's assignment port (a pinned screen submit is assigned to it). */
	agency?: AgencyLayerPort;
	/** The studio's binding follows its screen (`session.screenBound`). */
	screenBound?: true;
	/** The studio's adapter reports a `## State` line of its work (`下書き 版<n>`). */
	report?: true;
};

/** The fixture document's canonical text: the same value always gives the same text. */
const canonical = (value: unknown) => JSON.stringify(value, null, 2);

type Work = {
	workRef: string;
	adapterRef: string;
	savedRef: string | null;
	dirty: boolean;
	holder: string | null;
	revision: number;
	label: string;
	current: unknown;
	ended: boolean;
	/** The work document's canonical text and the whole draft kept after a failed check. */
	text: string;
	rejected: RejectedDraft | null;
};

/** A specialist model call as the fake saw it. */
export type SpecialistCall = Array<{ role: string; content: string }>;

/** A real store, queue, memory and dialogue with a scripted conversation model, a fake specialist and session toolchains. */
export async function setup(options: Options = {}) {
	const { dir, store } = openDialogueStore("eumenes-specialist-");
	const conversation = createConversationService(store);
	const continuity = createContinuityService();
	const memory: MemoryService | undefined =
		options.memory === false
			? undefined
			: createMemoryService(store, conversation, continuity, {
					journalPath: join(dir, "journal.jsonl"),
				});
	await memory?.recover();
	const state = {
		offsetMs: 0,
		receiptAllowed: true,
		/** While set, a specialist model call waits for it (a turn in flight). */
		gate: null as Promise<void> | null,
		/** The conversation model's replies, in order (one per model call). */
		steps: [] as Step[],
		/** Every call the conversation model received. */
		calls: [] as Call[],
		/** The specialist's replies in order (objects are JSON-encoded; a function is called for its reply). */
		specialist: [] as unknown[],
		specialistPrompts: [] as SpecialistCall[],
		specialistSessions: [] as unknown[],
		captures: [] as Array<Record<string, unknown>>,
		/** Model-request deadlines the run moved later (subject and new deadline). */
		extended: [] as Array<{ subject: string; deadline: number }>,
		works: new Map<string, Work>(),
		invocations: [] as Array<Record<string, unknown>>,
		endWorkFails: false,
		/** The toolchains a search finds, by id; null: every card. */
		found: null as string[] | null,
		/** Saved items deleted since: no longer offered, and opening one is refused. */
		gone: new Set<string>(),
		/** A safe code the next operations are refused with. */
		invokeError: null as string | null,
		/** The error the selection record throws (a write that fails after the hand-over's earlier statements). */
		selectionError: null as string | null,
		/** A refusal the fake work document's commit throws (as a domain does, a plain Error(code)). */
		commitError: null as string | null,
		/** A repair hint the refusal carries (as the ui adapter's errors do). */
		invokeDetail: null as string | null,
		calledPort: [] as string[],
		released: [] as string[],
		runEnds: [] as Array<Parameters<StewardPort["runEndedInTransaction"]>[1]>,
	};
	const receipt = (requestId: string, step: Step): Receipt => ({
		requestId,
		attemptId: crypto.randomUUID(),
		value: step.text ?? "",
		toolCalls: (step.calls ?? []).map((call): NativeToolCall => ({
			id: crypto.randomUUID(),
			name: call.name,
			arguments: JSON.stringify(call.args),
		})),
	});
	const aborted = (signal?: AbortSignal) =>
		new Promise<void>((_, reject) => {
			if (signal?.aborted) reject(new Error("aborted"));
			signal?.addEventListener("abort", () => reject(new Error("aborted")));
		});
	const cards: ToolchainCard[] = [STUDIO, OTHER, IMAGE];
	const nextModelStep = conversationSteps(state.steps, cards);
	const initial = defaults({});
	const larm: DialogueInference = {
		snapshotInTransaction: () => ({
			...initial,
			general: {
				...initial.general,
				agentName: "",
				userName: "",
				persona: "butler",
			},
		}),
		captureInTransaction: (_tx, id) => "req:" + id,
		captureControlInTransaction: (
			_db: unknown,
			input: Record<string, unknown>,
		) => {
			state.captures.push(input);
			return "control";
		},
		requestFor: (_db: unknown, runId: string) => `req:${runId}`,
		llmContextWindowInTransaction: () => null,
		setContextPolicyInTransaction: () => {},
		validateReceiptInTransaction: () => state.receiptAllowed,
		acceptInTransaction: () => state.receiptAllowed,
		releaseTaskSession: async (taskId: string) => {
			state.released.push(taskId);
		},
		extendDeadlineInTransaction: (
			_db: unknown,
			subject: string,
			deadline: number,
		) => {
			state.extended.push({ subject, deadline });
		},
		answer: async () => {
			throw new Error("unexpected_answer");
		},
		/** The specialist's call: its next scripted reply. */
		executeControl: async (
			requestId: string,
			prompt: SpecialistCall,
			signal?: AbortSignal,
			_control?: unknown,
			session?: unknown,
		) => {
			state.specialistPrompts.push([...prompt]);
			state.specialistSessions.push(session);
			// A call waiting on the gate still honours cancellation, as a provider call does.
			await Promise.race([state.gate, aborted(signal)]);
			// A step may be a function: it runs while the turn is in flight (e.g. forgets what was just read).
			const step = state.specialist.shift();
			const next =
				typeof step === "function" ? await (step as () => unknown)() : step;
			if (next === undefined) throw new Error("fixture_specialist_missing");
			return {
				requestId,
				attemptId: `s${state.specialistPrompts.length}`,
				value: typeof next === "string" ? next : JSON.stringify(next),
			} as Receipt;
		},
		/** The conversation's call: its next scripted step. */
		executeStream: async (
			requestId: string,
			messages: ChatMessage[],
			signal: AbortSignal,
			/** Absent for a silent call (a routed turn's choice). */
			delta: ((text: string) => void) | undefined,
			_preparation: unknown,
			tools: Array<{ function: { name: string } }> | undefined,
			session?: CallSession,
		) => {
			state.calls.push({
				messages: messages.map((m) => ({ ...m })),
				tools: (tools ?? []).map((t) => t.function.name),
				...(session ? { session } : {}),
			});
			const step = nextModelStep(requestId, messages, !!session?.outputSchema);
			if (!step) throw new Error("fixture_step_missing");
			signal.throwIfAborted();
			if (step.text) delta?.(step.text);
			return receipt(requestId, step);
		},
	};

	const fail = (code: string): never => {
		throw new Error(code);
	};
	const workOf = (adapterRef: string, workRef: string) => {
		const work = state.works.get(workRef);
		return work && work.adapterRef === adapterRef ? work : undefined;
	};
	const view = (work: Work) => ({
		workRef: work.workRef,
		savedRef: work.savedRef,
		dirty: work.dirty,
		busy: work.holder !== null,
		revision: work.revision,
		label: work.label,
		current: work.current,
	});
	const setFor = (revisionId: string): SpecialistSet => {
		const other = revisionId === OTHER_REVISION;
		return {
			toolchainId: other ? "fake.other" : "fake.studio",
			toolchainRevisionId: revisionId,
			title: other ? "別の担当" : "制作担当",
			bindingRevisionId: other
				? "binding:fake.other@1"
				: "binding:fake.studio@1",
			adapterRef: other ? OTHER_ADAPTER : ADAPTER,
			artifactRevisionId: other ? "artifact:fake.other@1" : STUDIO_ARTIFACT,
			packageRevisionId: other
				? "package:fake.other@1"
				: "package:fake.studio@1",
			profile: "制作の専門担当",
			skills: ["手順"],
			tools: [
				{
					id: "draft.apply",
					toolRevisionId: "tool:draft.apply@1",
					operationName: "fake.draft.apply",
					inputSchemaRef: "builtin:fakeDraft",
					summary: "下書きへ反映する",
					schema: {
						type: "object",
						properties: { title: { type: "string" } },
						required: ["title"],
						additionalProperties: false,
					},
				},
			],
			targetSchemaRef: other ? null : "builtin:fakeTarget",
			timeLimits: other ? null : (options.limits ?? null),
			agent: other ? NO_AGENT : (options.agent ?? NO_AGENT),
			...(!other && options.screenBound ? { screenBound: true as const } : {}),
		};
	};
	const specialist: SpecialistPort = {
		setInTransaction: (_db, revision) => {
			if (![REVISION, OTHER_REVISION].includes(revision))
				fail("capability_unavailable");
			return setFor(revision);
		},
		// "item-old" is a real saved item beyond the recent choices: only an `include` offers it.
		targetChoicesInTransaction: (_db, set, include) =>
			set.targetSchemaRef
				? [
						...(include === "item-old"
							? [{ ref: "item-old", label: "古い項目" }]
							: []),
						{ ref: "item-1", label: "保存済み1" },
						{ ref: "item-2", label: "保存済み2" },
					].filter((item) => !state.gone.has(item.ref))
				: [],
		openWorkInTransaction: (_db, set, input) => {
			if (
				input.targetRef &&
				(!["item-1", "item-2", "item-old"].includes(input.targetRef) ||
					state.gone.has(input.targetRef))
			)
				fail("target_not_found");
			const work: Work = {
				workRef: `work-${input.sessionId}`,
				adapterRef: set.adapterRef,
				savedRef: input.targetRef,
				dirty: false,
				holder: null,
				revision: 1,
				label: input.targetRef ? `保存済み ${input.targetRef}` : "新規",
				current: { title: "" },
				ended: false,
				text: canonical({ view: "page", items: [] }),
				rejected: null,
			};
			state.works.set(work.workRef, work);
			state.calledPort.push("open");
			return view(work);
		},
		workStateInTransaction: (_db, adapterRef, workRef) => {
			const work = workOf(adapterRef, workRef);
			return work && !work.ended ? view(work) : null;
		},
		...(options.report
			? {
					workReportInTransaction: (
						_db: unknown,
						adapterRef: string,
						workRef: string,
					) => {
						const work = workOf(adapterRef, workRef);
						return work && !work.ended ? `下書き 版${work.revision}` : null;
					},
				}
			: {}),
		beginTurnInTransaction: (_db, adapterRef, workRef, runId) => {
			const work = workOf(adapterRef, workRef);
			if (!work || work.ended) return fail("work_not_found");
			if (work.holder) return fail("work_busy");
			work.holder = runId;
		},
		endTurnInTransaction: (_db, adapterRef, workRef, runId) => {
			const work = workOf(adapterRef, workRef);
			if (work?.holder === runId) work.holder = null;
		},
		endWorkInTransaction: (_db, adapterRef, workRef, mode) => {
			const work = workOf(adapterRef, workRef);
			if (!work || work.ended) return;
			if (state.endWorkFails) return fail("domain_down");
			if (work.holder) return fail("work_busy");
			if (mode === "close" && work.dirty) return fail("work_unsaved");
			work.ended = true;
			state.calledPort.push(`end:${mode}`);
		},
		parseInvocation: (set, toolId, args) => {
			const tool = set.tools.find((t) => t.id === toolId);
			if (!tool) return { ok: false, code: "specialist_tool_unknown" };
			const title = (args as { title?: unknown })?.title;
			return typeof title === "string"
				? {
						ok: true,
						operationName: tool.operationName,
						input: { title },
					}
				: {
						ok: false,
						code: "specialist_invalid_arguments",
						detail: ["title: invalid_type expected=string"],
					};
		},
		invokeInTransaction: (_db, set, input) => {
			if (state.invokeError)
				throw Object.assign(
					new Error(state.invokeError),
					state.invokeDetail ? { detail: state.invokeDetail } : {},
				);
			const work = workOf(set.adapterRef, input.workRef);
			if (!work || work.holder !== input.runId) return fail("work_busy");
			work.dirty = true;
			work.revision += 1;
			work.current = { title: input.input.title };
			work.label = String(input.input.title);
			state.invocations.push(input as unknown as Record<string, unknown>);
			return { answerContext: { applied: true, revision: work.revision } };
		},
		afterCommit: () => {},
		documentOf: (adapterRef) =>
			adapterRef !== ADAPTER
				? null
				: {
						readInTransaction: (_db, workRef) => {
							const work = workOf(adapterRef, workRef);
							return work && !work.ended
								? {
										revision: work.revision,
										title: work.label,
										text: work.text,
										rejected: work.rejected,
									}
								: null;
						},
						// A page is an object whose "view" is "page"; a "dropMe" key is what the fixer drops.
						check: (text) => {
							let value: Record<string, unknown>;
							try {
								value = JSON.parse(text);
							} catch {
								return {
									ok: false,
									code: "document_parse_failed",
									issues: [{ path: "(root)", rule: "json" }],
									fixes: [],
								};
							}
							const fixes: string[] = [];
							if ("dropMe" in value) {
								delete value.dropMe;
								fixes.push("drop_part:dropMe");
							}
							return value.view === "page"
								? { ok: true, value, fixes }
								: {
										ok: false,
										code: "document_invalid",
										issues: [{ path: "view", rule: "page_only" }],
										fixes,
									};
						},
						commitInTransaction: (_db, workRef, input) => {
							const work = workOf(adapterRef, workRef);
							if (!work || work.holder !== input.runId)
								return fail("turn_not_current");
							if (input.baseRevision !== work.revision)
								return fail("revision_conflict");
							if (state.commitError) return fail(state.commitError);
							const text = canonical(input.value);
							const title = input.title ?? work.label;
							if (text === work.text && title === work.label)
								return fail("no_change");
							work.text = text;
							work.label = title;
							work.revision += 1;
							work.dirty = true;
							work.rejected = null;
							state.invocations.push({ document: text });
							return { revision: work.revision };
						},
						rejectInTransaction: (_db, workRef, draft) => {
							const work = workOf(adapterRef, workRef);
							if (work)
								work.rejected = {
									...draft,
									createdAt: "2026-10-18T00:00:00.000Z",
								};
						},
					},
	};

	const cardOf = (revisionId: string) =>
		cards.find((c) => c.revisionId === revisionId);
	const sessionRuntime = (revisionId: string): ToolchainRuntimeMeta => {
		const set = setFor(revisionId);
		return {
			execution: "session",
			binding: {
				bindingRevisionId: set.bindingRevisionId,
				adapterRef: set.adapterRef,
				artifactRevisionId: set.artifactRevisionId,
				available: true,
			},
		} as ToolchainRuntimeMeta;
	};
	const runtimeOf = (revisionId: string): ToolchainRuntimeMeta =>
		[REVISION, OTHER_REVISION].includes(revisionId)
			? sessionRuntime(revisionId)
			: ({ execution: "image", requires: "image" } as ToolchainRuntimeMeta);
	const toolchains = {
		// A screen-bound studio's screen tells the part selected on it, checked against the live session's work.
		...(options.screenBound
			? {
					screenInTransaction: (
						_db: unknown,
						revisionId: string,
						screen?: { focus?: string; workRef?: string | null },
					) =>
						revisionId === STUDIO_ARTIFACT
							? {
									title: "制作担当",
									variants: ["main"],
									defaultVariant: "main",
									adapterRefs: [ADAPTER],
									facts:
										screen?.focus && screen.workRef
											? [[`画面で選択中の部品: ${screen.focus}`]]
											: [],
								}
							: null,
				}
			: {}),
		embedQuery: async () => undefined,
		routeInTransaction: () => ({
			cards: state.found
				? cards.filter((card) => state.found!.includes(card.id))
				: cards,
			past: [],
			retrieval: "fts",
		}),
		cardInTransaction: (_db: unknown, revisionId: string) => cardOf(revisionId),
		catalogInTransaction: () =>
			cards.map((c) => ({
				id: c.id,
				revisionId: c.revisionId,
				runtime: runtimeOf(c.revisionId),
			})),
		resolveInTransaction: (_db: unknown, revisionId: string) => {
			if (!cardOf(revisionId)) throw new Error("toolchain_unavailable");
			return {
				toolchain: {},
				packageRevisionId: [REVISION, OTHER_REVISION].includes(revisionId)
					? setFor(revisionId).packageRevisionId
					: "package:fake.image@1",
				runtime: runtimeOf(revisionId),
			};
		},
		sessionSetInTransaction: (_db: unknown, revisionId: string) =>
			specialist.setInTransaction(_db as never, revisionId),
		recordSelectionInTransaction: () => {
			if (state.selectionError) throw new Error(state.selectionError);
			return "selection";
		},
		settleSelectionInTransaction: () => {},
		commandSetInTransaction: () => {
			throw new Error("unexpected_command");
		},
	} as unknown as ToolchainRoutingPort;
	// The conversation only needs to know the image service is there; its work starts as an assignment.
	const image: ImagePort = {};
	const steward: StewardPort = {
		runEndedInTransaction: (_db, input) => {
			state.runEnds.push(input);
		},
		requestInTransaction: () => ({ id: "request", replay: false }),
		excludedInTransaction: () => false,
		targetRequestInTransaction: () => undefined,
		hasPendingForgetInTransaction: () => false,
		takeUnresolvedTargetsInTransaction: () => [],
	};
	const queue = createQueue(store);
	const dialogue = createDialogueService({
		conversationAgent: testConversationAgent,
		store,
		conversation,
		larm,
		queue,
		continuity,
		memory,
		toolchains,
		specialist,
		image,
		steward,
		...(options.agency ? { agency: options.agency } : {}),
		clock: () => new Date(Date.now() + state.offsetMs).toISOString(),
	});
	queue.start();
	const terminal = ["completed", "failed", "cancelled", "interrupted"];
	const h = {
		store,
		conversation,
		continuity,
		memory,
		dialogue,
		larm,
		state,
		async close() {
			await dialogue.close();
			await queue.close(100).catch(() => {});
			await store.close().catch(() => {});
			rmSync(dir, { recursive: true, force: true });
		},
		/** Accept a user message (no waiting). */
		say: (text: string, extra: Record<string, unknown> = {}) =>
			dialogue.submit({
				requestId: crypto.randomUUID(),
				conversationId: "main",
				text,
				...extra,
			}),
		/** Accept a message and wait until its run ended. */
		async ask(text: string, extra: Record<string, unknown> = {}) {
			const run = await h.say(text, extra);
			await h.finished(run.id);
			return dialogue.get(run.id)!;
		},
		finished: (runId: string) =>
			waitFor(() => terminal.includes(dialogue.get(runId)?.status ?? ""), {
				timeout: 4000,
			}),
		until: (check: () => boolean) => waitFor(check, { timeout: 4000 }),
		/**
		 * Script the routed turn's choice that hands the next utterance to a session toolchain: the host searches by
		 * itself, then the one choice names the toolchain with the announcement that precedes the hand-over. A
		 * toolchain with saved items always names its target (`new` unless one is given).
		 */
		handOver(
			args: { request: string; target?: string; resolveUnsaved?: "discard" },
			toolchain: string = STUDIO.id,
		) {
			const target = args.target ?? (toolchain === STUDIO.id ? "new" : null);
			state.steps.push(
				choice({
					choice: toolchain,
					say: "担当に引き継ぎます。",
					request: args.request,
					...(target ? { target } : {}),
					...(args.resolveUnsaved
						? { resolveUnsaved: args.resolveUnsaved }
						: {}),
				}),
			);
		},
		/**
		 * Script ordinary conversation turns, one per text: the request turn's choice is `none`, then the talk turn
		 * answers (the host has no judgement to route by in these tests).
		 */
		talk(...texts: string[]) {
			for (const text of texts)
				state.steps.push(choice({ choice: "none" }), { text });
		},
		session: () => dialogue.specialistSession("main"),
		rows: (sql: string, ...params: Array<string | number>) =>
			store.read((db) => db.query(sql).all(...params) as any[]),
		blocked: () =>
			memory
				? store.read((db) =>
						memory.blockedMessageIdsOfConversationInTransaction(db, "main"),
					)
				: [],
		work: () => [...state.works.values()],
		log(): ConversationEvent[] {
			return store.read((db) => continuity.events.logInTransaction(db, "main"));
		},
		fields(event: ConversationEvent) {
			return JSON.parse(event.text ?? "{}") as Record<string, unknown>;
		},
		/** The index of the latest choice call (a routed turn's schema call): the one that reads the work's `## State`. */
		lastChoice(): number {
			for (let i = state.calls.length - 1; i >= 0; i--)
				if (state.calls[i]!.session?.outputSchema) return i;
			return -1;
		},
		/** The `## State` lines of the last message the nth conversation call received. */
		stateOf(call: number): string[] {
			return sectionLines(state.calls[call]!.messages.at(-1)!.content, "State");
		},
		/** The words the nth conversation call answers (its `## User` section). */
		userOf(call: number): string {
			return sectionLines(
				state.calls[call]!.messages.at(-1)!.content,
				"User",
			).join("\n");
		},
		/** Every message the nth conversation call received, as text. */
		inputOf(call: number): string {
			return state.calls[call]!.messages.map((m) => m.content).join("\n");
		},
		answerText(runId: string) {
			const run = dialogue.get(runId)!;
			return run.answerMessageId
				? conversation.message(run.answerMessageId)!.text
				: null;
		},
	};
	return h;
}
export type Harness = Awaited<ReturnType<typeof setup>>;
