import { httpInference } from "./app-modules";
import { modelArchive } from "./media/model-archive";
import { appRoutes } from "../../apps/server";
import { createComputeHistory } from "../domains/compute";
import type { Services } from "./server-services";
import { registerDots } from "./work/dots-http";

export function appServices(s: Services) {
	return {
		appsModule: appRoutes(s.store, modelArchive),
		agency: { ...s.agency, listGoals: s.registeredGoals.list },
		knowledge: s.knowledge,
		capabilities: s.toolchain.capabilities,
		searchCheck: s.searchCheck,
		agents: s.toolchain.agents,
		attitudeDataset: s.attitudeDataset,
		conversation: s.conversation,
		dialogue: s.dialogue,
		voice: s.voice,
		liveVoice: s.liveVoice,
		...httpInference(s.inference),
		queue: s.queue,
		scheduler: s.scheduler,
		settings: s.settings,
		connectionModels: s.connectionModels,
		googleAccounts: s.googleAccounts,
		memory: s.memory,
		steward: s.steward,
		webResearch: s.webResearch,
		changes: s.changes,
		serviceTests: s.serviceTests,
		monitoring: s.monitoring,
		music: s.music,
		image: s.image,
		docling: s.docling,
		markdown: s.markdown,
		markdownObservations: s.store,
		excalidraw: s.excalidraw,
		drawingOperations: s.drawingOperations,
		objectRecognition: s.objectRecognition,
		ocr: s.ocr,
		model3d: s.model3d,
		imageVectorization: s.imageVectorization,
		video: s.video,
		scratch: s.scratch,
		compute: createComputeHistory(s.store),
		browser: s.browser.service,
		tasks: s.delegated.tasks,
		dotsModule: {
			mount: (app: import("hono").Hono) =>
				registerDots(app, s.dots, s.dotsEvents, undefined, s.dotsMessages),
		},
		toolchainHistory: s.toolchain.history,
		timers: s.timers,
		resources: s.resources,
		shell: s.toolchain.shell,
		terminals: s.toolchain.terminals,
		kanban: s.toolchain.kanban,
		toolchainActions: s.toolchain.actionRequests,
		// With World OFF nothing is assembled and the routes do not exist.
		...(s.world
			? {
					worldDocuments: {
						documents: s.world.documents,
						context: s.world.claimsContext,
					},
				}
			: {}),
	};
}
