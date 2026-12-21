import { buildAnalysisFactory } from "./media/visual-perception";
import { registerCaptureLibrary } from "./media/capture-library";
import type { CapabilityBindingPort } from "../domains/capabilities";
import {
	createExcalidraw,
	registerDrawingOperations,
} from "../domains/excalidraw";
import { createImage, type PrototypeImageGuard } from "../domains/image";
import type { PlanningInference } from "../domains/inference";
import type { ConversationService } from "../domains/conversation";
import { sharedImageImports } from "./scratch/shared-image-import";
import { createModel3d } from "../domains/model3d";
import {
	createVideoClient,
	createLarmPlayground,
	createLocalServices,
} from "../domains/larm";
import { createVideo } from "../domains/video";
import { createMusic } from "../domains/music";
import {
	createObjectRecognition,
	type ObjectRecognitionService,
} from "../domains/object-recognition";
import type { Config } from "../infrastructure/config";
import type { Core } from "./server-core";
import { createCodexCloudImage } from "./media/codex-cloud-image";

/** Music, image, drawing and object recognition. */
export function buildMedia(
	config: Config,
	deps: {
		core: Pick<Core, "store" | "queue" | "inference" | "settings">;
		capabilities: CapabilityBindingPort;
		prototypeGuard?: PrototypeImageGuard;
		agents?: import("../domains/agent-runtime").AgentRuntime;
	},
) {
	const { store, queue, inference, settings } = deps.core;
	const mediaGateway = () => {
		const s = settings.get();
		return createLarmPlayground({
			baseUrl: s.larm.baseUrl ?? undefined,
			token: config.larmToken,
			profile: s.larm.profile,
			audience: s.larm.audience,
			providerHosts: config.larmProviderHosts,
		});
	};
	const mediaDependencies = {
		validateExecutionInTransaction:
			deps.agents?.executions.authorizeChildInTransaction,
		store,
		queue,
		inference: inference satisfies Required<PlanningInference>,
		capabilities: deps.capabilities,
	};
	const music = createMusic({ ...mediaDependencies, gateway: mediaGateway });
	const image = createImage({
		...mediaDependencies,
		gateway: mediaGateway,
		cloud: createCodexCloudImage(
			config.env,
			config.researchCodexExecutable,
			settings,
		),
		prototypeGuard: deps.prototypeGuard,
	});
	const excalidraw = createExcalidraw({
		store,
		webOrigin: config.origin,
		connection: () => {
			const saved = settings.excalidrawCredentials(),
				larmUrl = settings.get().larm.baseUrl;
			if (!saved || !larmUrl)
				throw new Error("excalidraw_connection_unconfigured");
			if (
				saved.consumerToken === config.larmToken ||
				saved.appToken === config.larmToken
			)
				throw new Error("excalidraw_credential_roles_invalid");
			return {
				version: `${larmUrl}:${saved.revision}`,
				gatewayUrl: saved.gatewayUrl,
				gatewayOrigin: saved.gatewayOrigin,
				leaseEndpoint: saved.leaseEndpoint,
				appToken: saved.appToken,
				client: createLocalServices({
					baseUrl: larmUrl,
					token: saved.consumerToken,
				}),
			};
		},
	});
	const drawingOperations = registerDrawingOperations({
		...mediaDependencies,
		service: excalidraw,
	});
	let objectRecognition!: ObjectRecognitionService;
	const captureSaveInTransaction = registerCaptureLibrary(
		queue,
		image,
		() => objectRecognition,
		() => mediaGateway().imageImports.identity,
	);
	objectRecognition = createObjectRecognition({
		analyses: buildAnalysisFactory(config, settings, store, queue),
		store,
		queue,
		connection: () => settings.objectRecognitionCredentials(),
		captureSaveInTransaction,
		captureResumeInTransaction: captureSaveInTransaction.resumeInTransaction,
	});
	return {
		gateway: mediaGateway,
		music,
		image,
		excalidraw,
		drawingOperations,
		objectRecognition,
	};
}

/**
 * 3D generation on LARM's mesh service, over the saved Control connection and its Bearer. It is
 * built before the toolchain (its adapter is registered there); finished generations are reported
 * into the asking conversation in the same writer transaction.
 */
export function buildModel3d(
	config: Config,
	deps: {
		core: Pick<Core, "store" | "queue" | "settings" | "scratch">;
		conversation: ConversationService;
	},
) {
	const { store, queue, settings } = deps.core;
	const playground = () => {
		const s = settings.get();
		if (!s.larm.baseUrl || !config.larmToken) return null;
		return createLarmPlayground({
			baseUrl: s.larm.baseUrl,
			token: config.larmToken,
			profile: s.larm.profile,
			audience: s.larm.audience,
			providerHosts: config.larmProviderHosts,
		});
	};
	return createModel3d({
		store,
		queue,
		larm: () => playground()?.meshes ?? null,
		// An attached image becomes a LARM library image before its generation is sent (scratch spec §11.1).
		sharedImages: sharedImageImports(
			deps.core.scratch,
			() => playground()?.imageImports ?? null,
		),
		announceInTransaction(tx, notice) {
			const id = `model3d-notice:${notice.id}`;
			if (deps.conversation.messageInTransaction(tx, id)) return;
			deps.conversation.appendInTransaction(tx, {
				id,
				conversationId: notice.conversationId,
				role: "assistant",
				text: notice.message,
				createdAt: notice.at,
				runId: null,
			});
		},
	});
}

export function buildVideo(
	config: Config,
	core: Pick<Core, "store" | "queue" | "settings">,
) {
	const { store, queue, settings } = core;
	return createVideo({
		store,
		queue,
		port: () => {
			const baseUrl = settings.get().larm.baseUrl;
			return baseUrl && config.larmToken
				? createVideoClient({ baseUrl, token: config.larmToken })
				: null;
		},
	});
}
