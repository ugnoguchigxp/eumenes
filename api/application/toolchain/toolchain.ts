import type { Database } from "bun:sqlite";
import {
	createWebNote,
	type WebNoteDeps,
	type WebNoteService,
} from "../../domains/web-note";
import {
	createClaudeCode,
	type ClaudeCodeService,
	type Runner as ClaudeRunner,
} from "../../domains/claude-code";
import { createDevelopmentSupervision } from "../../domains/development-supervision";
import { createSupervisionAdapter } from "../work/supervision-adapter";
import { createClaudeCodeTaskAdapter } from "../work/claude-code-task-adapter";
import { createWebNoteAdapters } from "../web-note/web-note-adapter";
import { createMarkdownAdapter } from "../markdown/markdown-adapter";
import { registeredCompose } from "../markdown/compose-adapter";
import { createArchiveResearchAdapter } from "../markdown/archive-research-adapter";
import {
	createArchiveResearchTools,
	isArchiveResearchOperation,
} from "../markdown/archive-research-tools";
import { createDoclingAdapter } from "../docling/docling-adapter";
import { createDotsMessagingAdapter } from "../work/dots-messaging-adapter";
import { createDotsDelegationAdapter } from "../work/dots-delegation-adapter";
import { autonomousResearchSource } from "../../domains/dialogue";
import { createGoogleAccountsAdapter } from "../settings/google-accounts-adapter";
import { createOcrAdapter } from "../media/ocr-adapter";
import { createImageVectorizationAdapter } from "../media/image-vectorization-adapter";
import { createModel3dAdapter } from "../media/model3d-adapter";
import { createBrowserAdapter } from "../browser/browser-adapter";
import { createInteractAdapter } from "../browser/interact-adapter";
import { createTaskAdapter } from "./task-execution-adapter";
import { createPipelinesAdapter } from "../pipelines/pipelines-adapter";
import { createCollaborationHost } from "../collaboration/collaboration-host";
import type { BrowserAssembly } from "../browser/browser-composition";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { QueueService } from "../../domains/queue";
import {
	toolchainInference,
	type ToolchainInference,
} from "./toolchain-inference";
import { createCapabilities } from "../../domains/capabilities";
import {
	createActionRequests,
	createToolRuntime,
	type ToolAdapter,
} from "../../domains/tool-runtime";
import { DEFAULT_TIMER_SCOPE } from "../../domains/timers";
import { createAgentRuntime } from "../../domains/agent-runtime";
import { createTimerAdapter } from "../timers/timer-adapter";
import { createUsageAdapter } from "../usage/usage-adapter";
import { appBackends, createAppAdapters } from "../../../apps/server";
import type { SchedulerAdapterPorts } from "../scheduler/scheduler-adapter";
import {
	createSettingsAdapter,
	publishedSettingsFields,
	type SettingsAdapterPorts,
} from "../settings/settings-adapter";
import {
	createRecordsAdapter,
	type RecordsPorts,
} from "../settings/records-adapter";
import {
	createMemoryAdapter,
	type MemoryAdapterPorts,
} from "../world/memory-adapter";
import { createStockAdapter } from "../stock/stock-adapter";
import { createWeatherAdapter } from "../weather/weather-adapter";
import type { WorldResearchPorts } from "../world/world-research-ports";
import {
	createWorldAdapter,
	type WorldAdapterPortsLookup,
} from "../world/world-adapter";
import {
	createServiceTestsAdapter,
	type ServiceTestsPorts,
} from "../settings/service-tests-adapter";
import {
	createTtsDictionaryAdapter,
	type TtsDictionaryPorts,
} from "../settings/tts-dictionary-adapter";
import {
	createInferenceAdapter,
	type InferenceAdapterPorts,
} from "../settings/inference-adapter";
import { createVideoAdapter } from "../media/video-adapter";
import { createMusicScreenAdapter } from "../media/music-screen-adapter";
import { createImageScreenAdapter } from "../media/image-screen-adapter";
import {
	createImageGenerationAdapter,
	type ImageGenerationAdapterPorts,
} from "../media/image-generation-adapter";
import { createUiCompositionsAdapter } from "../media/ui-compositions-adapter";
import type { SpecialistLinks } from "./specialist-links";
import { createObjectRecognitionScreenAdapter } from "../media/object-recognition-screen-adapter";
import { createShellAdapter } from "../shell/shell-adapter";
import { createTerminalsAdapter } from "../work/terminals-adapter";
import {
	createProjectDocumentsAdapter,
	createProjectsAdapter,
} from "../projects/adapter";
import {
	bundleHostOf,
	createHostAdapterRegistry,
	createRegistryActions,
	createSchemaProvider,
} from "./toolchain-adapters";
import { createReadPorts } from "./research-history-ports";
import { createToolchainHistory } from "../../domains/toolchain-history";
import { createVectorRefresh, type Embed } from "./toolchain-vectors";
type ToolchainOptions = SpecialistLinks & {
	kakudo?: Pick<
		Awaited<ReturnType<typeof import("../kakudo/host").createKakudoHost>>,
		"configured" | "adapter"
	>;
	/** The apps on Eumenes: the conversation's notice input and memory's record of their results. */
	apps?: import("../../../apps/server").AppHostPorts;
	docling?: import("../../domains/docling").DoclingService;
	dotsWork?: import("../work/dots-work").DotsWork;
	dotsConfiguration?: import("../work/dots-tasks").DotsTasks["config"];
	dotsMessages?: import("../work/dots-messages").DotsMessages;
	dots?: boolean;
	music?: boolean;
	image?: boolean;
	imageGeneration?: ImageGenerationAdapterPorts;
	markdown?: import("../../domains/markdown").MarkdownService;
	uiCompositions?: import("../../domains/ui-compositions").UiCompositionsService;
	objectRecognition?: boolean;
	ocr?: import("../../domains/ocr").OcrService;
	imageVectorization?: Parameters<typeof createImageVectorizationAdapter>[0];
	model3d?: import("../../domains/model3d").Model3dService;
	video?: import("../../domains/video").VideoService;
	/** Brave tabs and local captures (absent: not offered). */
	browser?: Pick<BrowserAssembly, "service" | "effects" | "requests"> &
		Partial<Pick<BrowserAssembly, "interact">>;
	/** PTY sessions for the terminal screen (absent: not offered). */
	shell?: import("../../domains/shell").ShellService;
	terminals?: import("../../domains/terminals").TerminalsService;
	projects?: import("../../domains/projects").Projects;
	excalidraw?: boolean;
	history?: boolean;
	/** LARM embedding provider; without it retrieval uses full-text search only. */
	embed?: Embed;
	/**
	 * The research note task (Codex's own web search): one Codex turn and the ledger record of it. Absent: the task is
	 * not offered.
	 */
	webNote?: Pick<WebNoteDeps, "turn" | "record" | "inspectSource">;
	claudeRunner?: ClaudeRunner;
	codex?: { runner: ClaudeRunner; workspaceRef: string };
	worksEnabled?: boolean;
	claudeProtectedPaths?: readonly string[];
	goalClaudeRunners?: ReadonlyMap<string, ClaudeRunner>;
	conversation?: import("../../domains/conversation").ConversationService;
	timers?: import("../../domains/timers").TimersService;
	schedules?: SchedulerAdapterPorts;
	/** Tests that observe a pass immediately after a commit set 0. */
	reconcileThrottleMs?: number;
	/** Settings service for the data-driven settings screens (absent: no settings adapter). */
	googleAccounts?: import("../../domains/google-accounts").GoogleAccounts;
	settings?: SettingsAdapterPorts;
	/** Domain readers for the data-driven records screen (absent: no records adapter). */
	records?: Omit<RecordsPorts, "history">;
	/** Inference service for the data-driven connection checks (needs `settings` too). */
	inference?: InferenceAdapterPorts;
	/** The reading dictionary for the data-driven 読み方辞書 screen (absent: not offered). */
	ttsDictionary?: TtsDictionaryPorts;
	/** The 記憶 screen (memory and continuity services). */
	memory?: MemoryAdapterPorts;
	/** The weather toolchain's adapter and the forecast service it reads (absent: not offered). */
	weather?: { fetch?: typeof fetch; now?: () => number };
	/** The stock toolchain's adapter and the services it reads (absent: not offered). */
	stock?: { fetch?: typeof fetch; now?: () => number };
	/** The sub-agents' `resource.read` (absent: it is not offered). */
	resources?: import("../resources/late").LateResources;
	/** The sub-agents' `scratch.write` (absent: it is not offered). */
	sharedWrite?: import("../../domains/agent-runtime").SharedWritePort;
	/** The conversation's shared files, which 3D generation may start from (absent: none). */
	scratch?: import("../../domains/scratch").ScratchStore;
	/** The World investigation's reads (`world.find`, `world.query`), built over the agent runtime; the toolchain is offered only while World is usable. */
	worldResearch?: (
		runtime: () => import("../../domains/agent-runtime").AgentRuntime,
	) => WorldResearchPorts;
	/** Messages memory forbids reusing; history reads drop them (absent: nothing is dropped). */
	blockedMessages?: Parameters<typeof createReadPorts>[2];
	/** The World screen; the lookup returns undefined while World is OFF. */
	world?: WorldAdapterPortsLookup;
	/** The 動作確認 screen. */
	serviceTests?: ServiceTestsPorts;
	/** Key for HMAC digests of secret-bearing UI actions (absent: such actions are refused). */
	secretKey?: () => Uint8Array | undefined;
};

const autonomousResearchAllowed = (db: Database, root: string) =>
	autonomousResearchSource(db, root, Date.now()) !== null;

const createResearchRuntime = (
	deps: Parameters<typeof createAgentRuntime>[0],
) =>
	createAgentRuntime({
		...deps,
		autonomousResearch: autonomousResearchAllowed,
	});

/** Backends enabled by the host's available service ports. */
function enabledBackends(options: ToolchainOptions) {
	return new Set([
		...appBackends,
		...(options.projects ? ["projects"] : []),
		...(options.docling ? ["docling"] : []),
		...(options.markdown ? ["markdown", "development-supervision"] : []),
		"task-execution",
		...(options.kakudo?.configured ? ["kakudo"] : []),
		...(options.webNote?.turn ? ["web-note"] : []),
		...(options.webNote?.inspectSource ? ["inspect-source"] : []),
		...(options.timers ? ["timer"] : []),
		...(options.dots ? ["dots"] : []),
		...(options.music ? ["music"] : []),
		...(options.image ? ["image"] : []),
		...(options.uiCompositions ? ["ui-compositions"] : []),
		...(options.objectRecognition ? ["object-recognition"] : []),
		...(options.shell ? ["shell"] : []),
		...(options.claudeRunner ||
		options.codex ||
		options.terminals ||
		options.worksEnabled
			? ["claude-code"]
			: []),
		...(options.weather ? ["weather"] : []),
		...(options.stock ? ["stock"] : []),
		...(options.worldResearch ? ["world-query"] : []),
		...(options.ocr ? ["ocr"] : []),
		...(options.model3d ? ["model3d"] : []),
		...(options.video ? ["video"] : []),
		...(options.imageVectorization ? ["image-vectorization"] : []),
		...(options.browser ? ["browser"] : []),
		...(options.excalidraw ? ["excalidraw"] : []),
		...(options.conversation && options.history !== false ? ["history"] : []),
	]);
}

async function seedToolchainCapabilities(
	store: SqliteStore,
	registry: ReturnType<typeof createHostAdapterRegistry>,
	options: ToolchainOptions,
) {
	const capabilities = createCapabilities(store, enabledBackends(options), {
		bundleHost: () =>
			bundleHostOf(
				registry
					.all()
					.filter(
						(adapter) =>
							adapter.ref !== "adapter:claude-code-task@1" ||
							options.claudeRunner?.ready() ||
							!!options.goalClaudeRunners?.size,
					),
			),
	});
	await capabilities.seed();
	return capabilities;
}

export async function createToolchain(
	store: SqliteStore,
	queue: QueueService,
	source: ToolchainInference,
	options: ToolchainOptions = {},
) {
	const { app, decision, runtime } = toolchainInference(source);
	let webNoteRuntime: WebNoteService | undefined;
	let claudeCode: ClaudeCodeService | undefined;
	let supervision: ReturnType<typeof createDevelopmentSupervision> | undefined;
	let taskRuntime:
		import("../../domains/agent-runtime").AgentRuntime | undefined;
	const weather = options.weather && createWeatherAdapter(options.weather);
	const stock = options.stock && createStockAdapter(options.stock);
	const collaboration = createCollaborationHost(queue, options.schedules);
	const markdownCompose = registeredCompose(
		store,
		queue,
		options.markdown,
		() => capabilities,
	);
	const registry = createHostAdapterRegistry([
		...(options.kakudo ? [options.kakudo.adapter] : []),
		...collaboration.adapters,
		...(options.markdown ? [createMarkdownAdapter(options.markdown)] : []),
		...(markdownCompose ? [markdownCompose.adapter] : []),
		...(options.markdown
			? [createArchiveResearchAdapter(options.markdown, () => taskRuntime)]
			: []),
		...(options.docling ? [createDoclingAdapter(options.docling)] : []),
		createTaskAdapter(() => taskRuntime),
		...createWebNoteAdapters(() => webNoteRuntime),
		createClaudeCodeTaskAdapter(() => claudeCode),
		createClaudeCodeTaskAdapter(() => claudeCode, "image"),
		createClaudeCodeTaskAdapter(() => claudeCode, "codex"),
		createClaudeCodeTaskAdapter(() => claudeCode, "works-codex"),
		...(options.worksEnabled
			? [createClaudeCodeTaskAdapter(() => claudeCode, true)]
			: []),
		createSupervisionAdapter(() => supervision),
		createPipelinesAdapter(() => taskRuntime),
		...createAppAdapters({ store, queue, ...app, ...options.apps }),
		...(options.dotsMessages
			? [createDotsMessagingAdapter(options.dotsMessages)]
			: []),
		...(options.dotsWork && options.dotsConfiguration
			? [
					createDotsDelegationAdapter(
						options.dotsWork,
						() => capabilities,
						options.dotsConfiguration,
					),
				]
			: []),
		...(options.googleAccounts
			? [createGoogleAccountsAdapter(options.googleAccounts)]
			: []),
		...(options.music ? [createMusicScreenAdapter()] : []),
		...(options.video ? [createVideoAdapter(options.video)] : []),
		...(options.image ? [createImageScreenAdapter()] : []),
		...(options.imageGeneration
			? [createImageGenerationAdapter(options.imageGeneration)]
			: []),
		...(options.uiCompositions
			? [
					createUiCompositionsAdapter(options.uiCompositions, {
						sessionLive: options.specialistSessionLive,
					}),
				]
			: []),
		...(options.ocr ? [createOcrAdapter(options.ocr)] : []),
		...(options.model3d
			? [createModel3dAdapter(options.model3d, options.scratch)]
			: []),
		...(options.imageVectorization
			? [createImageVectorizationAdapter(options.imageVectorization)]
			: []),
		...(options.browser
			? [
					createBrowserAdapter(
						options.browser.service,
						options.browser.effects,
						options.browser.requests,
					),
					...(options.browser.interact
						? [
								createInteractAdapter(
									options.browser.interact,
									options.browser.requests,
								),
							]
						: []),
				]
			: []),
		...(options.objectRecognition
			? [createObjectRecognitionScreenAdapter()]
			: []),
		...(options.shell ? [createShellAdapter(options.shell)] : []),
		...(options.terminals ? [createTerminalsAdapter(options.terminals)] : []),
		...(options.projects
			? [
					createProjectsAdapter(options.projects),
					createProjectDocumentsAdapter(options.projects),
				]
			: []),
		...(options.timers ? [createTimerAdapter(options.timers)] : []),
		...(options.settings
			? [
					createUsageAdapter(options.settings),
					createSettingsAdapter(options.settings, {
						fields: publishedSettingsFields(() => capabilities),
					}),
				]
			: []),
		...(options.records
			? [createRecordsAdapter({ ...options.records, history: () => history })]
			: []),
		...(options.inference && options.settings
			? [createInferenceAdapter(options.inference, options.settings)]
			: []),
		...(options.ttsDictionary
			? [createTtsDictionaryAdapter(options.ttsDictionary)]
			: []),
		...(options.memory ? [createMemoryAdapter(options.memory)] : []),
		...(options.world ? [createWorldAdapter(options.world)] : []),
		...(weather ? [weather] : []),
		...(stock ? [stock] : []),
		...(options.serviceTests
			? [createServiceTestsAdapter(options.serviceTests)]
			: []),
	]);
	const capabilities = await seedToolchainCapabilities(
		store,
		registry,
		options,
	);
	const taskDeps = { store, queue, capabilities };
	supervision = createDevelopmentSupervision({ ...taskDeps, ...decision });
	webNoteRuntime = createWebNote({ ...taskDeps, ...options.webNote });
	claudeCode = createClaudeCode({
		...taskDeps,
		...decision,
		runner: options.claudeRunner,
		codex: options.codex,
		goalRunners: options.goalClaudeRunners,
		root: process.cwd(),
		protectedPaths: options.claudeProtectedPaths,
	});
	const history = createToolchainHistory(store);
	const reads = createReadPorts(
		options.history === false ? undefined : options.conversation,
		() => agents,
		options.blockedMessages,
		options.specialistSessionMessages,
	);
	const world = options.worldResearch?.(() => agents);
	const worldPorts = () => {
		if (!world) throw new Error("capability_unavailable");
		return world;
	};
	const adapter = researchToolAdapter({
		archive:
			options.markdown &&
			createArchiveResearchTools(queue, options.markdown.research),
		reads,
		world,
		worldPorts,
		options,
	});

	const actions = registry.all().length
		? createRegistryActions(registry, () => agents)
		: undefined;
	const tools = createToolRuntime(
		store,
		capabilities,
		queue,
		adapter,
		Date.now,
		actions,
	);
	const agents = createResearchRuntime({
		store,
		capabilities,
		tools,
		queue,
		inference: runtime,
		reconcileThrottleMs: options.reconcileThrottleMs,
		...(options.resources ? { resources: options.resources.read } : {}),
		...(options.sharedWrite ? { sharedWrite: options.sharedWrite } : {}),
	});
	taskRuntime = agents;
	const vectors = createVectorRefresh(store, capabilities, options.embed);
	return {
		capabilities,
		webNote: webNoteRuntime,
		markdownCompose: markdownCompose?.service,
		developmentSupervision: supervision,
		claudeCode,
		collaboration,
		registry,
		/** UI actions of registered artifacts: acceptance, execution and receipt in one write. */
		actionRequests: createActionRequests({
			store,
			capabilities,
			registry,
			// The only host scope until per-user scopes exist (design §8).
			scope: options.timers?.scope ?? DEFAULT_TIMER_SCOPE,
			// Secret-bearing UI actions are matched by HMAC under a settings-derived key.
			secretKey: options.secretKey,
			// `authority_epoch` of an acceptance row is the host's authority epoch. The host has a
			// single owner and no revocation yet, so the ledger's default (0) is the whole truth;
			// a per-user scope would pass its own `authorityEpoch` here.
		}),
		schemas: createSchemaProvider(capabilities),
		/** Keeps the weather toolchain's list of forecast areas read (absent: no weather toolchain). */
		weather: weather && { maintain: weather.maintain },
		/** Keeps the stock toolchain's list of listed companies read (absent: no stock toolchain). */
		stock: stock && { maintain: stock.maintain },
		/** World is usable now (the World investigation is offered only then); absent: never. */
		worldAvailable: world?.available,
		tools,
		agents,
		history,
		/** Embed passages that have no vector in the provider's current space. */
		refreshVectors: vectors.refresh,
		/** Embed passages outside the index (a draft's trial); undefined when embedding is unavailable. */
		embedPassages: vectors.embedPassages,
		/** Embed one request for retrieval; undefined when embedding is disabled. */
		embedQuery: vectors.embedQuery,
	};
}

function researchToolAdapter(deps: {
	archive?: ReturnType<typeof createArchiveResearchTools>;
	reads: ReturnType<typeof createReadPorts>;
	world: ReturnType<NonNullable<ToolchainOptions["worldResearch"]>> | undefined;
	worldPorts: () => ReturnType<NonNullable<ToolchainOptions["worldResearch"]>>;
	options: ToolchainOptions;
}): ToolAdapter {
	const { reads, world, worldPorts, options, archive } = deps;
	return {
		...reads,
		releaseTask(id) {
			reads.releaseTask?.(id);
			archive?.releaseTask(id);
			options.browser?.service.releaseResearchOwner(id);
		},
		operationFingerprintInTransaction(db, r) {
			return r.tool.backend === "world-query"
				? worldPorts().operationFingerprintInTransaction?.(db, r)
				: reads.operationFingerprintInTransaction!(db, r);
		},
		localInTransaction(db, r) {
			return r.tool.backend === "world-query"
				? worldPorts().localInTransaction!(db, r)
				: reads.localInTransaction!(db, r);
		},
		// World readings are checked against the World; every other source against the reads.
		validateEvidenceInTransaction(db, owner, sources, proofs) {
			const readings = sources.filter(
				(s) => s.kind !== "world_claim" && s.kind !== "world_document",
			);
			const archived = readings.filter((s) => s.kind === "archive_document");
			return (
				reads.validateEvidenceInTransaction!(db, owner, readings, proofs) &&
				(!archived.length || !!archive?.validate(archived)) &&
				(readings.length === sources.length ||
					(world?.validateEvidenceInTransaction?.(db, owner, sources, []) ??
						false))
			);
		},
		startInTransaction(db, r) {
			if (r.tool.backend === "markdown") {
				if (!archive) throw new Error("markdown_archive_unavailable");
				return archive.startInTransaction(db, r);
			}
			throw new Error("capability_unavailable");
		},
		get(id) {
			if (isArchiveResearchOperation(id)) return archive?.get(id) ?? null;
			return null;
		},
		cancelInTransaction: (db, id) =>
			isArchiveResearchOperation(id)
				? (archive?.cancelInTransaction(db, id) ?? [])
				: [],
	};
}
