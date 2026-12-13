import { modelArchive } from "../media/model-archive";
import type { ConversationService } from "../../domains/conversation";
import type { InferencePort } from "../../domains/inference";
import type { QueueService } from "../../domains/queue";
import type { TimersService } from "../../domains/timers";
import type { WebResearchService } from "../../domains/web-research";
import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { AppDialogue } from "../../../apps/server";
import { createKanbanSdkHost } from "../work/kanban-sdk-host";
import { dirname, join, resolve } from "node:path";

import { createShell } from "../../domains/shell";
import { reportShellRuns } from "../shell/shell-reports";
import {
	reportFinishedTasks,
	reportTerminalEvents,
	saveHostedTerminalEvents,
	saveHostedTerminalReports,
} from "../work/claude-code-reports";

import { createToolchain } from "./toolchain";
import type { Embed } from "./toolchain-vectors";
import type { InferenceAdapterPorts } from "../settings/inference-adapter";
import type { MemoryAdapterPorts } from "../world/memory-adapter";
import type { RecordsPorts } from "../settings/records-adapter";
import type { ServiceTestsPorts } from "../settings/service-tests-adapter";
import type { SettingsAdapterPorts } from "../settings/settings-adapter";
import type { TtsDictionaryPorts } from "../settings/tts-dictionary-adapter";
import { createWorldResearchPorts } from "../world/world-research-ports";
import type { WorldAdapterPorts } from "../world/world-adapter";
import type { WorldAssembly } from "../world/world";
import type { UiCompositionsService } from "../../domains/ui-compositions";
import { sharedWrites } from "../scratch/scratch-composition";
import type { LateResources } from "../resources/late";
import { createKakudoHost } from "../kakudo/host";
import { KAKUDO_ADAPTER } from "../kakudo/adapter";

type SessionLive = (tx: Database, sessionId: string) => boolean;
type SessionMessagesOf = import("./research-history-ports").SessionMessagesOf;
/** The work of the conversation's live session of an adapter (null: none). */
type LiveWork = (
	tx: Database,
	conversationId: string,
	adapterRef: string,
) => string | null;

/** How many of the person's latest statements a World correction may cite as its reason. */

/**
 * The domain services the data-driven toolchain screens execute through, as the server (and the
 * browser fixture) assembled them before the toolchain. Dialogue is assembled after the
 * toolchain, so its open questions are attached later.
 */
export function createToolchainHostLinks(services: {
	/** The store the World investigation's reads run in (absent: it is not offered). */
	store?: SqliteStore;
	settings: SettingsAdapterPorts & {
		derivedKey(purpose: string): Uint8Array | undefined;
		diagnostics: RecordsPorts["diagnostics"];
	};
	inference: InferenceAdapterPorts;
	conversation: ConversationService;
	dotsMessages?: import("../work/dots-messages").DotsMessages;
	dotsWork?: import("../work/dots-work").DotsWork;
	dotsConfiguration?: import("../work/dots-tasks").DotsTasks["config"];
	googleAccounts?: import("../../domains/google-accounts").GoogleAccounts;
	ttsDictionary?: TtsDictionaryPorts;
	memory?: MemoryAdapterPorts["memory"] &
		Pick<
			import("../../domains/memory").MemoryService,
			"readyInTransaction" | "blockedMessageIdsInTransaction"
		> &
		Partial<
			Pick<
				import("../../domains/memory").MemoryService,
				"recordObservedResultInTransaction"
			>
		>;
	/** The steward the 記憶 screen reads (needs `memory`). */
	steward?: import("../../domains/steward").StewardService;
	world?: WorldAssembly;
	/** The adopted goals the World investigation may name for `gaps` (needs `world`). */
	goals?: import("../world/world-research-ports").WorldResearchGoals;
	serviceTests?: ServiceTestsPorts;
	log?: {
		warn(event: string, fields: { reason: string }, error?: unknown): void;
	};
}) {
	const { settings, inference, world } = services;
	let sessionLive: SessionLive | undefined;
	let liveWork: LiveWork | undefined;
	let sessionMessagesOf: SessionMessagesOf | undefined;
	const worldPorts: WorldAdapterPorts | undefined = world && {
		claims: world.claims,
		documents: world.documents,
		context: world.claimsContext,
	};
	const worldResearch =
		world && services.store
			? (runtime: Parameters<typeof createWorldResearchPorts>[0]["runtime"]) =>
					createWorldResearchPorts({
						store: services.store!,
						world: world.service,
						context: world.claimsContext,
						runtime,
						goals: services.goals,
					})
			: undefined;
	return {
		options: {
			conversation: services.conversation,
			settings,
			inference,
			googleAccounts: services.googleAccounts,
			dotsMessages: services.dotsMessages,
			dotsWork: services.dotsWork,
			dotsConfiguration: services.dotsConfiguration,
			ttsDictionary: services.ttsDictionary,
			memory: services.memory
				? { memory: services.memory, steward: services.steward }
				: undefined,
			blockedMessages: services.memory,
			world: () => worldPorts,
			worldResearch,
			serviceTests: services.serviceTests,
			records: {
				larm: inference.inspect as RecordsPorts["larm"],
				diagnostics: settings.diagnostics,
			},
			secretKey: () => settings.derivedKey("tool-runtime.action-digest"),
			// Until dialogue is attached no specialist session exists, so none is live.
			specialistSessionLive: (tx: Database, sessionId: string) =>
				sessionLive?.(tx, sessionId) ?? false,
			specialistLiveWork: (
				tx: Database,
				conversationId: string,
				adapterRef: string,
			) => liveWork?.(tx, conversationId, adapterRef) ?? null,
			specialistSessionMessages: (tx: Database, ids: readonly string[]) =>
				sessionMessagesOf?.(tx, ids) ?? new Map<string, { title: string }>(),
		},
		attachDialogue(dialogue: {
			specialistSessionLiveInTransaction: SessionLive;
			specialistLiveWorkInTransaction: LiveWork;
			sessionMessagesInTransaction: SessionMessagesOf;
		}) {
			sessionLive = dialogue.specialistSessionLiveInTransaction;
			liveWork = dialogue.specialistLiveWorkInTransaction;
			sessionMessagesOf = dialogue.sessionMessagesInTransaction;
		},
	};
}

/**
 * The server's toolchain: every data-driven screen's adapter wired to the services assembled
 * before it, and the host's fixed set of legacy toolchains.
 */
export async function createHostToolchain(
	s: Parameters<typeof createToolchainHostLinks>[0] & {
		store: SqliteStore;
		dbPath?: string;
		kakudoConfigPath?: string;
		queue: QueueService;
		uiCompositions?: UiCompositionsService;
		parametric3d?: import("../../domains/parametric3d").Parametric3dService;
		personModel?: import("../../domains/tool-runtime").DomainAdapter;
		markdown?: import("../../domains/markdown").MarkdownService;
		ocr?: import("../../domains/ocr").OcrService;
		docling?: import("../../domains/docling").DoclingService;
		imageVectorization?: Parameters<
			typeof import("../media/image-vectorization-adapter").createImageVectorizationAdapter
		>[0];
		model3d?: import("../../domains/model3d").Model3dService;
		video?: import("../../domains/video").VideoService;
		browser?: import("../browser/browser-composition").BrowserAssembly;
		inference: InferencePort &
			Parameters<typeof createToolchainHostLinks>[0]["inference"];
		webResearch: WebResearchService;
		claudeRunner?: import("../../domains/claude-code").Runner;
		worksEnabled?: boolean;
		goalClaudeRunners?: ReadonlyMap<
			string,
			import("../../domains/claude-code").Runner
		>;
		/** The research note task's Codex turn and its ledger record (absent: the task is not offered). */
		webNote?: Pick<
			import("../../domains/web-note").WebNoteDeps,
			"turn" | "record" | "inspectSource"
		>;
		timers?: TimersService;
		schedules?: import("../scheduler/scheduler-adapter").SchedulerAdapterPorts;
		history?: boolean;
		webResearchEnabled?: boolean;
		embed?: Embed;
		/** The registry, ledger and screen commands, reached once the dialogue exists. */
		resources?: LateResources;
		/** The conversation's shared files: the sub-agents' `scratch.write` and 3D generation's attached images. */
		scratch?: import("../../domains/scratch").ScratchStore;
		/** This server's loopback URL for Claude Code hooks, and the change publisher. */
		terminalHooks?: { baseUrl: string; publish: () => void; socket?: string };
	},
) {
	const links = createToolchainHostLinks(s);
	// Claude Code sessions start in the server's working directory (the repository).
	let loadedCapabilities:
		import("../../domains/capabilities").Capabilities | undefined;
	const kakudo = await createKakudoHost({
		configPath: s.kakudoConfigPath,
		store: s.store,
		queue: s.queue,
		scratch: s.scratch,
		authorizeStart(db, { source, toolchainRevisionId, bindingRevisionId }) {
			if (!source.messageId || !toolchainRevisionId || !bindingRevisionId)
				return false;
			const message = s.conversation.messageInTransaction(
				db,
				source.messageId,
			)?.message;
			const binding = loadedCapabilities?.toolchainBindingInTransaction(
				db,
				toolchainRevisionId,
			)?.binding;
			return (
				message?.role === "user" &&
				message.conversationId === source.conversationId &&
				message.runId === source.runId &&
				message.text === source.request &&
				binding?.revisionId === bindingRevisionId &&
				binding.document.adapterRef === KAKUDO_ADAPTER
			);
		},
		answerText(db, conversationId, messageId) {
			const source = s.conversation.sourceInTransaction(db, messageId);
			if (
				source.state === "available" &&
				source.message.role === "user" &&
				source.message.conversationId === conversationId &&
				source.message.runId &&
				!s.memory
					?.blockedMessageIdsInTransaction(db, conversationId)
					.has(messageId)
			)
				return source.message.text;
		},
	});
	const sdkHost = createKanbanSdkHost({
		store: s.store,
		settings: s.settings,
		dbPath: s.dbPath ?? join(process.cwd(), "data/eumenes.sqlite3"),
		hooks: s.terminalHooks,
		capabilities: () => {
			if (!loadedCapabilities) throw new Error("capability_unavailable");
			return loadedCapabilities;
		},
	});
	const { terminals, kanban } = sdkHost;
	const shell = createShell({
		store: s.store,
		cwd: process.cwd(),
		onChange: s.terminalHooks?.publish,
	});
	const kanbanRuns = sdkHost.runs;
	// The apps' screens (the games' moves and phases) are told to the conversation once the dialogue is attached.
	let appDialogue: AppDialogue | undefined;
	const toolchain = await createToolchain(
		s.store,
		s.queue,
		s.inference,
		s.webResearch,
		{
			kakudo,
			apps: {
				models: modelArchive,
				dialogue: () => appDialogue,
				recordObservedResult: s.memory?.recordObservedResultInTransaction,
			},
			timers: s.timers,
			schedules: s.schedules,
			uiCompositions: s.uiCompositions,
			parametric3d: s.parametric3d,
			personModel: s.personModel,
			markdown: s.markdown,
			ocr: s.ocr,
			docling: s.docling,
			model3d: s.model3d,
			video: s.video,
			imageVectorization: s.imageVectorization,
			browser: s.browser,
			...links.options,
			history: s.history,
			dots: true,
			music: true,
			image: true,
			excalidraw: true,
			objectRecognition: true,
			shell,
			terminals,
			kanban,
			kanbanSdk: sdkHost,
			claudeRunner: s.claudeRunner,
			worksEnabled: s.worksEnabled,
			claudeProtectedPaths:
				s.dbPath && s.dbPath !== ":memory:" ? [dirname(resolve(s.dbPath))] : [],
			goalClaudeRunners: s.goalClaudeRunners,
			webResearch: s.webResearchEnabled,
			...(s.webNote ? { webNote: s.webNote } : {}),
			weather: {},
			stock: {},
			embed: s.embed,
			...(s.resources ? { resources: s.resources } : {}),
			...(s.scratch
				? { scratch: s.scratch, sharedWrite: sharedWrites(s.scratch) }
				: {}),
		},
	);
	loadedCapabilities = toolchain.capabilities;
	// The output API can read the recording of a specific Claude Code work by id.
	if (toolchain.claudeCode)
		terminals.configureWatch(toolchain.claudeCode.watch);
	return {
		toolchain: { ...toolchain, shell, terminals, kanban, kanbanRuns, kakudo },
		links: {
			...links,
			attachDialogue(
				dialogue: Parameters<typeof links.attachDialogue>[0] & AppDialogue,
			) {
				links.attachDialogue(dialogue);
				appDialogue = dialogue;
				// A finished conversation task is reported in that conversation.
				if (terminals.hosted) {
					saveHostedTerminalReports(terminals, s.conversation);
					saveHostedTerminalEvents(terminals, s.conversation);
				} else {
					reportFinishedTasks(terminals, dialogue, s.log);
					reportTerminalEvents(terminals, dialogue, s.log);
				}
				reportShellRuns(shell, dialogue);
			},
		},
	};
}
