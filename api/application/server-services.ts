import { dirname, resolve } from "node:path";
import { createSteeringInbox } from "eumenes-steer";
import type { Capabilities } from "../domains/capabilities";
import { createContinuityService } from "../domains/continuity";
import type { GoogleProvider } from "../domains/google-accounts";
import {
	REFERENCE_WINDOW_TOKENS,
	planWindow,
	planningInference,
} from "../domains/inference";
import { NOMINAL_FIXED_TOKENS, createMemoryService } from "../domains/memory";
import { createScheduler } from "../domains/scheduler";
import { createTimers } from "../domains/timers";
import type { ToolchainExecutionPort } from "../domains/tool-runtime";
import type { Config } from "../infrastructure/config";
import { getLogger } from "../infrastructure/logger";
import { createServerCuriosity } from "./agency/curiosity-server";
import { assembleAgency } from "./agency/assembly";
import {
	agendaGoalDeps,
	createAgendaGoalStore,
	goalForgetDeps,
} from "./agency/goal-agenda";
import { createNoteDocuments } from "./agency/note-documents";
import { markdownComposeHost } from "./markdown/compose-host";
import { createRegisteredGoals } from "./agency/registered-goals";
import { createGoalWorkspaceRegistry } from "./agency/goal-workspaces";
import { createLiveBridge } from "./media/live-bridge";
import { createMemoryHostConnection } from "./memory-host";
import { createLateResources } from "./resources/late";
import { prototypeModule } from "./prototype/wiring";
import { buildResources } from "./resources/wiring";
import { buildCore, buildWebResearch } from "./server-core";
import { buildMedia } from "./server-media";
import { buildTasks } from "./server-tasks";
import {
	buildDialogueService,
	buildHostToolchainService,
	buildKnowledgeService,
	buildMonitoringService,
	buildWorkspaceServices,
	registerForgetPurges,
	wireToolchainExecution,
} from "./server-wiring";
import { assembleCuration } from "./server-world";
import { createTimerAnnouncements } from "./timers/timer-announcements";
import { createToolchainRouting } from "./toolchain/toolchain-routing";
import { createSearchCheck } from "./toolchain/toolchain-search-check";
import { createDotsMessages } from "./work/dots-messages";
import { appObservedSources } from "../../apps/server";
import { PARAMETRIC3D_RESULT_SOURCE } from "./media/parametric3d-adapter";
import { buildPersonModelHost } from "./person-model/assembly";
import { PERSON_MODEL_RESULT_SOURCE } from "./person-model/adapter";

const log = getLogger("server");

function buildRegisteredGoalServices(
	core: Awaited<ReturnType<typeof buildCore>>,
	ports: {
		goals: Parameters<typeof goalForgetDeps>[0];
		agendaGoalStore: ReturnType<typeof createAgendaGoalStore>;
		toolchain: Awaited<
			ReturnType<typeof buildHostToolchainService>
		>["toolchain"];
		goalWorkspaces: ReturnType<typeof createGoalWorkspaceRegistry>;
		memory: ReturnType<typeof createMemoryService>;
		continuity: NonNullable<
			Parameters<typeof createRegisteredGoals>[0]["records"]
		>["continuity"];
		markdown: Parameters<typeof createRegisteredGoals>[0]["markdown"];
		onSpeechStart: ReturnType<typeof createLiveBridge>["onSpeechStart"];
	},
) {
	const { store, conversation, settings, inference, queue } = core;
	const {
		goals,
		agendaGoalStore,
		toolchain,
		goalWorkspaces,
		memory,
		continuity,
		markdown,
	} = ports;
	return createRegisteredGoals({
		store,
		goals: agendaGoalStore,
		conversation,
		settings,
		inference,
		queue,
		capabilities: toolchain.capabilities,
		webNote: toolchain.webNote,
		claude: toolchain.claudeCode,
		onWorkerAvailabilityChange: toolchain.claudeCode.onAvailabilityChange,
		workspaces: goalWorkspaces,
		referenceInputs: memory.referenceInputs,
		memoryChanges: memory,
		records: {
			conversation,
			memory,
			continuity,
			agendaGoals: { store: agendaGoalStore, ...goalForgetDeps(goals) },
		},
		markdown,
		activity: inference,
		onSpeechStart: ports.onSpeechStart,
		...(toolchain.developmentSupervision
			? { supervision: toolchain.developmentSupervision }
			: {}),
		blocked: (db, id) => memory.isBlockedInTransaction(db, id),
	});
}

function buildServerAgency(
	core: Awaited<ReturnType<typeof buildCore>>,
	ports: Omit<
		Parameters<typeof buildRegisteredGoalServices>[1],
		"agendaGoalStore" | "onSpeechStart"
	> & {
		dbPath: string;
		toolchains: ReturnType<typeof createToolchainRouting> | undefined;
		steward: ReturnType<typeof assembleCuration>["steward"];
		world: ReturnType<typeof assembleCuration>["world"];
		resources: ReturnType<typeof buildResources>;
		liveBridge: ReturnType<typeof createLiveBridge>;
		noteDocuments: ReturnType<typeof createNoteDocuments>;
		works?: ReturnType<typeof prototypeModule>;
		dialogue: Parameters<typeof assembleAgency>[1];
		execution: () => ToolchainExecutionPort | undefined;
	},
) {
	const { store, settings, changes } = core;
	const {
		dbPath,
		goals,
		toolchain,
		toolchains,
		goalWorkspaces,
		memory,
		continuity,
		markdown,
		steward,
		resources,
		liveBridge,
		noteDocuments,
	} = ports;
	// One steering inbox per server (eumenes-steer): words the user sends while a reply is written reach that
	// reply's next model call. The agency opens one target per reply.
	const steering = createSteeringInbox({ now: Date.now });
	const memoryHost = createMemoryHostConnection(
		memory,
		dirname(resolve(dbPath)),
	);
	const agendaGoalStore = createAgendaGoalStore(store, goals);
	const registeredGoals = buildRegisteredGoalServices(core, {
		goals: goals,
		agendaGoalStore,
		toolchain,
		goalWorkspaces,
		memory,
		continuity,
		markdown,
		onSpeechStart: liveBridge.onSpeechStart,
	});
	const agency = assembleAgency(
		{
			...core,
			memory,
			continuity,
			steward,
			noteDocuments,
			developmentTerminals: toolchain.terminals,
			developmentPreview: (id, generation) => {
				const service = ports.works?.service;
				if (!service) return null;
				try {
					const project = service
						.list()
						.projects.find(
							(item) => item.id === id && item.generation === generation,
						);
					const revision = project && service.sourceRevision(id, generation);
					if (!project || !revision) return null;
					const preview = service.preview(id);
					return {
						name: project.name,
						revision,
						ready: preview.state === "ready" && preview.version === revision,
					};
				} catch {
					return null;
				}
			},
			terminalObservationInTransaction: (db, conversationId) =>
				toolchain.terminals.conversationStateInTransaction(
					db,
					conversationId,
					5,
				),
			cancelDiscoveryNote: toolchain.webNote.discovery.cancelInTransaction,
			createCuriosity: (host) =>
				createServerCuriosity({
					...core,
					host,
					...(ports.world && { world: ports.world }),
					webNote: toolchain.webNote,
					memory,
					continuity,
					goals: agendaGoalStore,
					idle: registeredGoals.idle,
					active: (db) =>
						ports.dialogue().conversationsWithActiveRunInTransaction(db).size >
						0,
					onSpeechStart: liveBridge.onSpeechStart,
				}),
			goalResearchNoteInTransaction: registeredGoals.adoptNote,
			goalWork: registeredGoals.work,
			agendaGoals: agendaGoalDeps({
				store: agendaGoalStore,
				goals: goals,
				mockDir: resolve(dirname(dbPath), "agenda-goal-mock"),
				memoryHost,
				reply: registeredGoals.reply,
				quiet: registeredGoals.quiet,
				readDesign: registeredGoals.readDesign,
			}),
			research: {
				agents: toolchain.agents,
				toolchains,
				settings,
				resources: resources.access.registry,
				producesInTransaction: resources.dialogue.producesInTransaction,
				execution: ports.execution,
				// A stopped assignment's queued jobs are aborted at once (a LARM request is cancelled there).
				queue: core.queue,
			},
			...liveBridge.agency,
			steering,
			publish: () => changes.publish(),
		},
		ports.dialogue,
	);
	return { agency, agendaGoalStore, registeredGoals, memoryHost };
}

function buildMemoryAndCuration(
	config: Config,
	core: Awaited<ReturnType<typeof buildCore>>,
	continuity: ReturnType<typeof createContinuityService>,
	embedder: Awaited<ReturnType<typeof buildCore>>["inference"]["embed"],
	observedResultVisible: NonNullable<
		Parameters<typeof createMemoryService>[3]["observedResultVisible"]
	>,
) {
	const { store, conversation, inference, queue, settings } = core;
	const memoryJournalPath = resolve(config.memoryJournalPath);
	const memory = createMemoryService(store, conversation, continuity, {
		journalPath: memoryJournalPath,
		embed: () => embedder,
		// The apps' screens whose results memory keeps (the games' ends).
		observedSources: new Map([
			...appObservedSources,
			[PARAMETRIC3D_RESULT_SOURCE, "3Dモデリングの保存結果"],
			[PERSON_MODEL_RESULT_SOURCE, "人物モデルの保存結果"],
		]),
		observedResultVisible,
		// The saved model's window plan (the reference window while it is not known): background work sizes from it.
		windowPlan: () =>
			planWindow({
				window: inference.savedLlmContextWindow?.() ?? REFERENCE_WINDOW_TOKENS,
				fixed: NOMINAL_FIXED_TOKENS,
			}),
	});
	// Forgetting revokes agent calls still running on what was forgotten (a no-op when replayed at startup).
	memory.registerForgetPurge((db, purge) =>
		inference.revokeAgentAttemptsInTransaction(db, purge),
	);
	const curation = assembleCuration(config, {
		store,
		memory,
		conversation,
		continuity,
		queue,
		inference,
		dbPath: config.dbPath,
		memoryJournalPath,
		settings,
	});
	return { memory, ...curation };
}

/**
 * Constructs every service. Nothing is recovered, started or listening yet, and
 * the process environment is not read: all values come from `config`.
 */
export async function buildServices(
	config: Config,
	dependencies: { googleProvider?: GoogleProvider } = {},
) {
	const { dbPath } = config;
	const core = await buildCore(config, dependencies);
	const works = prototypeModule(config, core.store);
	const {
		store,
		changes,
		conversation,
		settings,
		googleAccounts,
		ttsDictionary,
		inference,
		serviceTests,
		queue,
	} = core;
	const knowledge = buildKnowledgeService(core, config);
	const webResearch = buildWebResearch(config, core);
	const scheduler = createScheduler(store, queue);
	const timers = createTimers(
		store,
		{ scheduler, queue },
		{
			publish: () => changes.publish(),
			onElapsedInTransaction: createTimerAnnouncements(conversation),
		},
	);
	const tasks = await buildTasks(config, {
		core,
		scheduler,
		capabilities: () => toolchain.capabilities,
	});
	// One embedder on the saved LARM connection serves both the toolchain routing and the memory turn vectors.
	const embedder: typeof inference.embed = (...args) =>
		core.activity.embedding.track(() => inference.embed(...args), args[2]);
	const continuity = createContinuityService();
	const dotsMessages = createDotsMessages({
		store,
		conversation,
		continuity,
		commands: tasks.dots.commands,
		events: tasks.dotsEvents,
	});
	let personResultVisible:
		ReturnType<typeof buildPersonModelHost>["publicationVisible"] | undefined;
	const { memory, stewardAssembly, steward, goals, world } =
		buildMemoryAndCuration(
			config,
			core,
			continuity,
			embedder,
			(db, source, id) =>
				source !== PERSON_MODEL_RESULT_SOURCE ||
				!!personResultVisible?.(db, id),
		);
	const personModel = buildPersonModelHost({
		store,
		conversation,
		memory,
		inference,
		queue: core.queue,
		uiScope: timers.scope,
	});
	personResultVisible = personModel.publicationVisible;
	let toolchainCapabilities: Capabilities | null = null;
	const workspace = buildWorkspaceServices(config, {
		core,
		image: () => media.image,
		getCapabilities: () => toolchainCapabilities,
		getToolchain: () => toolchain,
	});
	const {
		docling,
		markdown,
		uiCompositions,
		ocr,
		model3d,
		imageVectorization,
		video,
		browser,
	} = workspace;
	// The toolchain's `resources` tool and `resource.read` reach the registry and ledger once they exist.
	const lateResources = createLateResources(store);
	const goalWorkspaces = createGoalWorkspaceRegistry(config.goalWorkspaces);
	const { toolchain, links, webNote } = await buildHostToolchainService(
		config,
		{
			core,
			goalWorkspaces,
			worksEnabled: !!works?.execution,
			workspace,
			personModel: personModel.adapter,
			lateResources,
			tasks,
			dotsMessages,
			webResearch,
			memory,
			steward,
			world,
			goals,
			scheduler,
			timers,
			embedder,
			log,
		},
	);
	toolchainCapabilities = toolchain.capabilities;
	const enabled = config.toolchainEnabled;
	const media = buildMedia(config, {
		core,
		prototypeGuard: works?.images?.allows,
		agents: toolchain.agents,
		capabilities: toolchain.capabilities,
	});
	works?.attachImage(media.image);
	const resources = buildResources({
		works: works?.service,
		store,
		markdown,
		retireUiCompositions: true,
		personModel: personModel.resource,
		capabilities: toolchain.capabilities,
		gateway: media.gateway,
		events: continuity.events,
		webResearch,
		shell: toolchain.shell,
		scratch: core.scratch,
	});
	const toolchains = enabled
		? createToolchainRouting(
				toolchain.capabilities,
				toolchain.history,
				toolchain.embedQuery,
				toolchain.registry,
				toolchain.schemas,
				toolchain.worldAvailable,
			)
		: undefined;
	const liveBridge = createLiveBridge();
	let agencyExecution: ToolchainExecutionPort | undefined;
	// The agency's research notes are documents of the Markdown domain, as a research report is.
	const noteDocuments = createNoteDocuments({
		store,
		markdown,
		scratch: core.scratch,
		ledger: () => dialogue.resourceLedger,
	});
	const { agency, agendaGoalStore, registeredGoals, memoryHost } =
		buildServerAgency(core, {
			dbPath,
			goals: goals.goals,
			toolchain,
			toolchains,
			goalWorkspaces,
			memory,
			continuity,
			markdown,
			steward,
			world,
			resources,
			liveBridge,
			noteDocuments,
			dialogue: () => dialogue,
			works,
			execution: () => agencyExecution,
		});
	const dialogue = buildDialogueService(config, {
		...core,
		scheduler,
		liveBridge,
		resources,
		agency,
		webNote,
		media,
		continuity,
		memory,
		steward,
		world,
		toolchain,
		toolchains,
		knowledge,
	});
	const composeHost = markdownComposeHost({
		...core,
		inference: planningInference(inference),
		dialogue,
		memory,
		notes: noteDocuments,
	});
	if (composeHost) toolchain.markdownCompose?.configure(composeHost);
	links.attachDialogue(dialogue);
	knowledge.attachDialogue(dialogue);
	if (enabled && toolchains) {
		agencyExecution = wireToolchainExecution({
			scratch: core.scratch,
			works: works?.execution,
			goalWorkspaces,
			...(registeredGoals.authority
				? { goalAuthority: registeredGoals.authority }
				: {}),
			toolchain,
			toolchains,
			settings,
			browser,
			queue,
			store,
			dialogue,
			conversation,
			memory,
			inference,
			media,
			resources,
			markdown,
			knowledge,
			goals,
			world,
		});
	}
	lateResources.attach(resources.access.registry);
	stewardAssembly.attachDialogue(dialogue);
	registerForgetPurges({
		memory,
		agency,
		agendaGoalStore,
		registeredGoals,
		noteDocuments,
		toolchain,
		knowledge,
		webResearch,
		dialogue,
	});
	const { voice, liveVoice, prewarm } = liveBridge.attach({
		...core,
		conversation,
		dialogue,
		memory,
		agency: agency.dialoguePort,
	});
	const monitoring = buildMonitoringService(config, {
		store,
		settings,
		inference,
		queue,
		activity: core.activity,
		media,
	});
	scheduler.registerTarget(dialogue.promptTarget);
	const searchCheck = toolchains
		? createSearchCheck({
				store,
				capabilities: toolchain.capabilities,
				history: toolchain.history,
				routing: toolchains,
			})
		: undefined;
	return {
		knowledge,
		liveVoice,
		store,
		changes,
		unsubscribeCommits: core.unsubscribeCommits,
		unsubscribeStatus: core.unsubscribeStatus,
		conversation,
		googleAccounts,
		ttsDictionary,
		datasetStore: core.datasetStore,
		attitudeDataset: core.attitudeDataset,
		inference,
		inferenceLifecycle: core.inferenceLifecycle,
		connectionModels: core.connectionModels,
		serviceTests,
		docling,
		excalidraw: media.excalidraw,
		drawingOperations: media.drawingOperations,
		image: media.image,
		uiCompositions,
		markdown,
		scratch: core.scratch,
		objectRecognition: media.objectRecognition,
		ocr,
		model3d,
		imageVectorization,
		video,
		browser,
		music: media.music,
		queue,
		webResearch,
		scheduler,
		timers,
		...tasks,
		dotsMessages,
		continuity,
		memory,
		memoryHost,
		steward,
		settings,
		world,
		toolchain,
		searchCheck,
		resources,
		dialogue,
		agency,
		prewarm,
		registeredGoals,
		goalLedger: goals.goals,
		voice,
		monitoring,
		works,
	};
}
export type Services = Awaited<ReturnType<typeof buildServices>>;
