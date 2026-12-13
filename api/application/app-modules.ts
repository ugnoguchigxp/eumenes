import { registerKnowledge } from "./knowledge/routes";
import type { Knowledge } from "./knowledge/service";
import { registerAgency } from "./agency/routes";
import { registerMarkdown, type MarkdownService } from "../domains/markdown";
import { registerScratch, type ScratchStore } from "../domains/scratch";
import { registerDocling, type DoclingService } from "../domains/docling";
import { registerSearchCheck } from "./toolchain/toolchain-search-check";
import {
	registerGoogleAccounts,
	type GoogleAccounts,
} from "../domains/google-accounts";
import { registerOcr, type OcrService } from "../domains/ocr";
import { registerCompute, type ComputeHistory } from "../domains/compute";
import { registerImageVectorization } from "../domains/image-vectorization";
import { registerModel3d, type Model3dService } from "../domains/model3d";
import {
	registerParametric3d,
	type Parametric3dService,
} from "../domains/parametric3d";
import type { SqliteStore } from "../infrastructure/sqlite";
import { registerBrowser, type BrowserService } from "../domains/browser";
import {
	registerExcalidraw,
	type ExcalidrawService,
} from "../domains/excalidraw";
import {
	registerObjectRecognition,
	type ObjectRecognitionService,
} from "../domains/object-recognition";
import { CONVERSATION_DEFAULT_PRINCIPAL } from "../domains/conversation/contracts";
import { recognitionSharing } from "./media/recognition-sharing";
import { registerImage, type ImageService } from "../domains/image";
import { registerGooglePhotoImport } from "./media/google-photo-import";
import { registerLibraryAttachment } from "./media/library-attachment";
import { registerVideoAdmission } from "./media/video-admission";
import { registerVideo, type VideoService } from "../domains/video";
import { registerMusic, type MusicService } from "../domains/music";
import {
	registerCapabilities,
	type Capabilities,
} from "../domains/capabilities";
import {
	registerAgentRuntime,
	type AgentRuntime,
} from "../domains/agent-runtime";
import {
	registerAttitudeDataset,
	type AttitudeDataset,
} from "../domains/attitude-dataset";
import type { Hono } from "hono";
import {
	type ConversationService,
	registerConversation,
} from "../domains/conversation";
import { type DialogueService, registerDialogue } from "../domains/dialogue";
import { registerLarmStatus } from "../domains/larm";
import { type QueueService, registerQueue } from "../domains/queue";
import { registerMemory, type MemoryService } from "../domains/memory";
import { registerSteward, type StewardService } from "../domains/steward";
import {
	registerWebResearch,
	type WebResearchService,
} from "../domains/web-research";
import { registerScheduler, type SchedulerService } from "../domains/scheduler";
import { registerTimers, type TimersService } from "../domains/timers";
import { registerResourceRoutes } from "./resources";
import { registerShell, type ShellService } from "../domains/shell";
import { registerTerminals, type TerminalsService } from "../domains/terminals";
import { registerKanban, type KanbanService } from "../domains/kanban";
import {
	registerToolchainActions,
	type ActionRequests,
} from "../domains/tool-runtime";
import {
	registerVoiceDialogue,
	type VoiceDialogueService,
} from "../domains/voice-dialogue";
import { registerSettings, type SettingsService } from "../domains/settings";
import {
	registerInference,
	inferenceQueries,
	type ConnectionModelsService,
	type InferenceQueries,
	type InferenceConnection,
} from "../domains/inference";
import type { Changes } from "./events";
import { registerTasks, type TasksService } from "../domains/tasks";
import {
	registerToolchainHistory,
	type ToolchainHistory,
} from "../domains/toolchain-history";
import {
	registerWorldDocuments,
	type WorldClaimsContext,
	type WorldDocuments,
} from "../domains/world";
import {
	registerServiceTests,
	type ServiceTests,
} from "../domains/service-tests";
import {
	registerMonitoring,
	type MonitoringService,
} from "../domains/monitoring";
import type { Resources } from "./resources/wiring";
import {
	registerLiveVoice,
	type LiveVoiceService,
} from "../domains/live-voice";

/** One independently mountable group of routes. Mounting order is registration order. */
export type AppModule = { mount(app: Hono): void };

/** HTTP routes borrow status, connection and query operations only. */
export function httpInference(source: InferenceConnection & InferenceQueries) {
	return {
		larm: {
			status: source.status.bind(source),
			connect: source.connect.bind(source),
		},
		inference: inferenceQueries(source),
	};
}

/** The services a production or test composition may route to. Only the core five are mandatory. */
export type AppServices = {
	agency?: Parameters<typeof registerAgency>[1];
	liveVoice?: {
		live: LiveVoiceService;
		displayed: (id: string, notice: string) => Promise<void>;
	};
	appsModule?: AppModule;
	dotsModule?: AppModule;
	knowledge?: Knowledge;
	capabilities?: Capabilities;
	searchCheck?: import("./toolchain/toolchain-search-check").SearchCheck;
	agents?: AgentRuntime;
	attitudeDataset?: AttitudeDataset;
	conversation: ConversationService;
	dialogue: DialogueService;
	voice: VoiceDialogueService;
	larm: InferenceConnection;
	queue: QueueService;
	scheduler: SchedulerService;
	googleAccounts?: GoogleAccounts;
	settings?: SettingsService;
	inference?: InferenceQueries;
	connectionModels?: ConnectionModelsService;
	memory?: MemoryService;
	steward?: StewardService;
	webResearch?: WebResearchService;
	changes?: Changes;
	serviceTests?: ServiceTests;
	/** The Spatial background's monitoring snapshot (absent: the route does not exist). */
	monitoring?: MonitoringService;
	music?: MusicService;
	video?: VideoService;
	image?: ImageService;
	docling?: DoclingService;
	markdown?: MarkdownService;
	markdownObservations?: Pick<
		import("../infrastructure/sqlite").SqliteStore,
		"read" | "write"
	>;
	/** Server-lifetime shared files (absent: the routes do not exist). */
	scratch?: ScratchStore;
	excalidraw?: ExcalidrawService;
	drawingOperations?: { list: (conversationId: string) => unknown };
	objectRecognition?: ObjectRecognitionService;
	ocr?: OcrService;
	model3d?: Model3dService;
	parametric3d?: { store: SqliteStore; service: Parametric3dService };
	compute?: ComputeHistory;
	imageVectorization?: Parameters<typeof registerImageVectorization>[1];
	browser?: BrowserService;
	tasks?: TasksService;
	toolchainHistory?: ToolchainHistory;
	timers?: TimersService;
	/** Resource URIs (absent: the routes do not exist). */
	resources?: Pick<Resources, "access">;
	/** PTY sessions of the terminal screen (absent: the routes do not exist). */
	shell?: ShellService;
	terminals?: TerminalsService;
	/** The task board's notices (absent: the routes do not exist). */
	kanban?: KanbanService;
	/** UI actions and artifact registrations of bound toolchains. */
	toolchainActions?: ActionRequests;
	/** World document import. Absent with World OFF: the route does not exist. */
	worldDocuments?: {
		documents: WorldDocuments;
		context: () => WorldClaimsContext;
	};
};

/**
 * The route modules for a set of services, in the order they are mounted (an
 * earlier module wins a path conflict). A service that is absent contributes
 * no module: with World OFF the claim routes do not exist.
 */
export function appModules(services: AppServices): AppModule[] {
	const s = services;
	s.markdown?.observeArchiveSave({
		runForSessionInTransaction: s.dialogue.specialistRunForSaveInTransaction,
		failureInTransaction(db, runId, code, status) {
			s.dialogue.recordRunFailureInTransaction(db, {
				runId,
				operation: "markdown.archive",
				code,
				status,
			});
		},
	});
	const modules: Array<AppModule | undefined> = [
		s.appsModule,
		s.video && { mount: (app) => registerVideoAdmission(app, s.video!) },
		s.agency && { mount: (app) => registerAgency(app, s.agency!) },
		s.liveVoice && {
			mount: (app) =>
				registerLiveVoice(app, {
					...s.liveVoice!.live,
					delivery: {
						...s.liveVoice!.live.delivery,
						displayed: s.liveVoice!.displayed,
					},
				}),
		},
		s.docling && { mount: (app) => registerDocling(app, s.docling!) },
		s.markdown && {
			mount: (app) =>
				registerMarkdown(
					app,
					s.markdown!,
					s.markdownObservations
						? async ({ specialistSessionId, epoch, ...observation }) => {
								const scope = { specialistSessionId, epoch };
								s.markdownObservations!.read((db) => {
									if (observation.ok)
										return s.dialogue.recordMarkdownRecoveryInTransaction(
											db,
											observation.runId,
											scope,
										);
									const { ok: _failed, ...failure } = observation;
									return s.dialogue.recordRunFailureInTransaction(
										db,
										{ ...failure, operation: "markdown.capabilities" },
										scope,
									);
								});
							}
						: undefined,
				),
		},
		s.scratch && {
			mount: (app) =>
				registerScratch(
					app,
					s.scratch!,
					s.markdown && s.markdownObservations
						? (id) =>
								s.markdownObservations!.read((db) =>
									s.markdown!.generated.allowsScratchReadInTransaction(db, id),
								)
						: undefined,
				),
		},
		s.changes && {
			mount: (app) =>
				app.get("/api/events", (c) =>
					s.changes!.open(c.req.raw.signal, c.req.header("last-event-id")),
				),
		},
		s.dotsModule,
		s.knowledge && { mount: (app) => registerKnowledge(app, s.knowledge!) },
		s.ocr && {
			mount: (app) =>
				registerOcr(
					app,
					s.ocr!,
					CONVERSATION_DEFAULT_PRINCIPAL,
					(text, conversationId, requestId) =>
						s.dialogue.submit({ text, conversationId, requestId }),
				),
		},
		s.compute && {
			mount: (app) =>
				registerCompute(app, s.compute!, CONVERSATION_DEFAULT_PRINCIPAL),
		},
		s.imageVectorization && {
			mount: (app) => registerImageVectorization(app, s.imageVectorization!),
		},
		s.model3d && {
			mount: (app) =>
				registerModel3d(app, s.model3d!, CONVERSATION_DEFAULT_PRINCIPAL),
		},
		s.parametric3d && {
			mount: (app) => registerParametric3d(app, s.parametric3d!),
		},
		s.browser && {
			mount: (app) =>
				registerBrowser(app, s.browser!, CONVERSATION_DEFAULT_PRINCIPAL),
		},
		s.objectRecognition && {
			mount: (app) =>
				registerObjectRecognition(
					app,
					s.objectRecognition!,
					CONVERSATION_DEFAULT_PRINCIPAL,
					recognitionSharing({
						conversation: s.conversation,
						submit: (input) => s.dialogue.submit(input),
					}),
				),
		},
		s.excalidraw && {
			mount: (app) => {
				registerExcalidraw(app, s.excalidraw!);
				if (s.drawingOperations)
					app.get("/api/excalidraw/operations", (c) =>
						c.json(
							s.drawingOperations!.list(
								c.req.query("conversationId") ?? "main",
							),
						),
					);
			},
		},
		s.image && {
			mount: (app) => {
				registerImage(app, s.image!);
				registerLibraryAttachment(app, s.image!, s.conversation);
				if (s.googleAccounts)
					registerGooglePhotoImport(app, s.image!, s.googleAccounts);
			},
		},
		s.music && { mount: (app) => registerMusic(app, s.music!) },
		s.video && { mount: (app) => registerVideo(app, s.video!) },
		s.capabilities && {
			mount: (app) => registerCapabilities(app, s.capabilities!),
		},
		s.searchCheck && {
			mount: (app) => registerSearchCheck(app, s.searchCheck!),
		},
		s.agents && {
			mount: (app) => registerAgentRuntime(app, s.agents!, s.dialogue.cancel),
		},
		s.attitudeDataset && {
			mount: (app) => registerAttitudeDataset(app, s.attitudeDataset!),
		},
		{ mount: (app) => registerLarmStatus(app, s.larm) },
		s.googleAccounts && {
			mount: (app) => registerGoogleAccounts(app, s.googleAccounts!),
		},
		s.settings && { mount: (app) => registerSettings(app, s.settings!) },
		s.inference && {
			mount: (app) => registerInference(app, s.inference!, s.connectionModels),
		},
		s.serviceTests && {
			mount: (app) => registerServiceTests(app, s.serviceTests!),
		},
		s.monitoring && {
			mount: (app) => registerMonitoring(app, s.monitoring!),
		},
		s.tasks && { mount: (app) => registerTasks(app, s.tasks!) },
		s.toolchainHistory && {
			mount: (app) => registerToolchainHistory(app, s.toolchainHistory!),
		},
		s.memory && { mount: (app) => registerMemory(app, s.memory!) },
		s.steward && { mount: (app) => registerSteward(app, s.steward!) },
		s.webResearch && {
			mount: (app) => registerWebResearch(app, s.webResearch!),
		},
		{ mount: (app) => registerConversation(app, s.conversation) },
		{ mount: (app) => registerDialogue(app, s.dialogue) },
		{ mount: (app) => registerVoiceDialogue(app, s.voice) },
		{ mount: (app) => registerQueue(app, s.queue) },
		{ mount: (app) => registerScheduler(app, s.scheduler) },
		s.timers && { mount: (app) => registerTimers(app, s.timers!) },
		s.resources && {
			mount: (app) =>
				registerResourceRoutes(app, { access: s.resources!.access }),
		},
		s.kanban && { mount: (app) => registerKanban(app, s.kanban!) },
		s.shell && { mount: (app) => registerShell(app, s.shell!) },
		s.terminals && {
			mount: (app) => registerTerminals(app, s.terminals!),
		},
		s.toolchainActions && {
			mount: (app) => registerToolchainActions(app, s.toolchainActions!),
		},
		s.worldDocuments && {
			mount: (app) =>
				registerWorldDocuments(app, s.worldDocuments!.documents, () => {
					const ctx = s.worldDocuments!.context();
					return { principal: ctx.principal, scopeKey: ctx.scopeKeys[0]! };
				}),
		},
	];
	return modules.filter((module): module is AppModule => module !== undefined);
}
