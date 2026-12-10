import { videoGenerate } from "./video";
import { cliRun } from "./cli";
export { cliRun };
import { recognitionManageV2, recognitionCommand } from "./object-recognition";
export { recognitionCommand };
import { drawingRequest, drawingPlan } from "./excalidraw";
export { drawingRequest, drawingPlan };
import { z } from "zod";
import { vectorizeImage } from "./image";
import { collaborationInputs } from "./collaboration";
import { appReviewInput } from "./review";
export { collaborationInputs } from "./collaboration";
export { appReviewInput } from "./review";
import { guidedResearchInput } from "./guided-research";
import {
	uiCompositionDelete,
	uiSourceApply,
	uiResponseFields,
	uiSubmitRequest,
	uiTargetRef,
	uiWorkSave,
	uiWorkStep,
} from "./ui-compositions";
import { claudeCodeHandoff, claudeCodeRequest } from "./claude-code";
import {
	kanbanSharedAdd,
	kanbanExecutorRef,
	kanbanSelectExecutor,
	kanbanInspect,
	kanbanGitRequest,
	codexTaskRequest,
	codexTaskRef,
	codexTaskFollowup,
	codexTaskConfigure,
} from "./kanban-shared";
export {
	kanbanSharedAdd,
	kanbanExecutorRef,
	kanbanSelectExecutor,
	kanbanInspect,
	kanbanGitRequest,
	codexTaskRequest,
	codexTaskRef,
	codexTaskFollowup,
};
import { worldDocuments, worldFind, worldQuery } from "./world-query";
export { claudeCodeHandoff, claudeCodeRequest };
import {
	KANBAN_PROMPT_MAX,
	kanbanAdd,
	kanbanCardAnswer,
	kanbanCardRef,
	kanbanEdit,
	kanbanFollowup,
	kanbanList,
	kanbanMove,
	kanbanNoticeRef,
} from "./kanban";
export {
	KANBAN_PROMPT_MAX,
	kanbanAdd,
	kanbanCardRef,
	kanbanEdit,
	kanbanFollowup,
	kanbanList,
	kanbanMove,
};
export {
	uiCompositionDelete,
	uiSourceApply,
	uiResponseFields,
	uiSubmitRequest,
	uiWorkSave,
	uiWorkStep,
};
import { imageRequest, imagePlan, imagePlanV2 } from "./image";
export { imageRequest, imagePlan, imagePlanV2 };
import { musicRequest, musicPlanV3 } from "./music";
export { musicRequest, musicPlanV3 };
import {
	timerCancel,
	timerCommand,
	timerDurationAnswer,
	timerHms,
	timerList,
	timerStart,
	timerTargetAnswer,
} from "./timers";
import { answerText, emptyInput } from "./inputs";
import { publicUrl } from "./public-url";
import { toolchainRequest } from "./toolchains";
import { stockQuote } from "./stock";
import { musicPlaybackPlanV2 } from "./music-playback-v2";
import { resourceRead, scratchWrite } from "./resource-read";
import { weatherPlace } from "./weather";
import {
	kakudoEffortInput,
	kakudoSloInput,
	kakudoTestPlanInput,
} from "./kakudo";
export * from "./kakudo";
export {
	parametric3dProjectDelete,
	parametric3dProjectRename,
	parametric3dRestoreVersion,
	parametric3dTargetRef,
	parametric3dTiltPart,
	parametric3dWorkRestore,
	parametric3dWorkSave,
} from "./parametric3d";
import {
	parametric3dProjectDelete,
	parametric3dProjectRename,
	parametric3dRestoreVersion,
	parametric3dTargetRef,
	parametric3dTiltPart,
	parametric3dWorkRestore,
	parametric3dWorkSave,
} from "./parametric3d";
import { appValidators } from "../../../../apps/schemas";
import {
	model3dFind,
	model3dGenerate,
	model3dJobTarget,
	model3dTarget,
	model3dUpdate,
} from "./model3d";
import {
	browserCaptureStart,
	browserCaptureTarget,
	browserHistoryDelete,
	browserHistoryDeleteInput,
	browserHistoryReplay,
	browserHistoryReplayInput,
	browserHistoryTarget,
	browserReplayTarget,
	browserScriptPublish,
	browserScriptPublish2,
	browserPageCapture,
	browserPageClick,
	browserPageHover,
	browserPagePress,
	browserPageSelect,
	browserPageType,
	browserPageType2,
	browserPageTypeValue,
	browserPageTypeValue2,
	browserPageWait,
	browserTabOpen,
	browserTabTarget,
	browserTaskBegin,
	browserTaskStart,
	browserTaskTarget,
} from "./browser";
import {
	browserInteractStart,
	browserInteractTarget,
	browserInteractAnswer,
} from "./browser-interact";
export { stockQuote } from "./stock";
export * from "./read-tools";
export { musicPlaybackPlanV2, resourceRead, scratchWrite };
export { weatherPlace } from "./weather";
export { publicUrl };
export const researchInput = z
	.object({
		question: z.string().min(1).max(8000),
		urls: z.array(publicUrl).max(3).optional(),
		detail: z.enum(["brief", "normal"]).default("normal"),
	})
	.strict();
import { lookupInput } from "./lookup";
import type { ToolchainArtifact, ToolchainRedirect } from "./toolchains";
export { lookupInput };
const readInput = z.object({ url: publicUrl }).strict();
const savedFindInput = z
	.object({
		sourceRef: z.string().uuid(),
		query: z.string().trim().min(1).max(200),
		cursor: z.string().uuid().optional(),
	})
	.strict();
const savedReadInput = z
	.object({
		sourceRef: z.string().uuid(),
		cursor: z.string().uuid().optional(),
		start: z.literal("head").optional(),
		characters: z.number().int().min(1).max(2400).default(2400),
	})
	.strict()
	.refine((v) => !(v.cursor && v.start));
const historyInput = z
	.object({
		question: z.string().min(1).max(8000),
		detail: z.enum(["brief", "normal"]).default("normal"),
	})
	.strict();
const historySearch = z
	.object({
		query: z.string().trim().max(200).default(""),
		from: z.string().datetime({ offset: true }).optional(),
		until: z.string().datetime({ offset: true }).optional(),
		speaker: z.enum(["user", "assistant"]).optional(),
		cursor: z.string().uuid().optional(),
		limit: z.number().int().min(1).max(20).default(10),
	})
	.strict()
	.refine(
		(v) => !v.from || !v.until || Date.parse(v.from) < Date.parse(v.until),
	);
const historyRead = z
	.object({
		messageRef: z.string().uuid(),
		before: z.number().int().min(0).max(9).default(2),
		after: z.number().int().min(0).max(9).default(2),
		cursor: z.string().uuid().optional(),
	})
	.strict()
	.refine((v) => v.before + v.after < 10);
import {
	dotsWorkStartV1,
	dotsWorkListV1,
	dotsWorkInspectV1,
	dotsWorkAnswerV1,
	dotsWorkStopV1,
} from "./dots-work";
import type { ResourceDefinitionData } from "./resource-kinds";
export {
	dotsWorkStartV1,
	dotsWorkListV1,
	dotsWorkInspectV1,
	dotsWorkAnswerV1,
	dotsWorkStopV1,
} from "./dots-work";
const imageCoordinate = z.number().int().min(0).max(1000);
const imageRegion = z
	.strictObject({
		left: imageCoordinate,
		top: imageCoordinate,
		right: imageCoordinate,
		bottom: imageCoordinate,
	})
	.refine((r) => r.left < r.right && r.top < r.bottom, "image_region_empty");

export const validators = {
	vectorizeImage,
	personModelTargetRef: z.uuid(),
	...collaborationInputs,
	appReview: appReviewInput,
	browserInteractStart,
	browserInteractTarget,
	browserInteractAnswer,
	dotsWorkStartV1,
	dotsWorkListV1,
	dotsWorkInspectV1,
	dotsWorkAnswerV1,
	dotsWorkStopV1,
	browserPageImageRegions: z.strictObject({
		regions: z
			.array(imageRegion)
			.min(1)
			.max(2)
			.describe(
				"画像全体の左上(0,0)・右下(1000,1000)を基準にした矩形。指定された順",
			),
	}),
	browserPageText: z.strictObject({
		observationRef: z.uuid(),
		elementRef: z
			.string()
			.regex(/^e[1-9][0-9]*$/)
			.optional(),
		quote: z.string().trim().min(1).max(3000).optional(),
	}),
	browserResearchCollect: z.strictObject({
		observationRef: z.uuid(),
		blockRefs: z
			.array(z.string().regex(/^b[1-9][0-9]*$/))
			.min(1)
			.max(80),
		purpose: z.enum(["candidates", "facts"]),
		linkBlockRefs: z.array(z.string().regex(/^b[1-9][0-9]*$/)).max(5),
	}),
	browserResearch: z.strictObject({
		request: z.string().trim().min(1).max(4000),
		url: publicUrl.optional(),
	}),
	kanbanSharedAdd,
	kanbanExecutorRef,
	kanbanSelectExecutor,
	kanbanInspect,
	kanbanGitRequest,
	codexTaskRequest,
	codexTaskRef,
	codexTaskFollowup,
	codexTaskConfigure,
	cliRun,
	claudeCodeHandoff,
	claudeCodeRequest,
	kanbanAdd,
	kanbanEdit,
	kanbanMove,
	kanbanCardRef,
	kanbanCardAnswer,
	kanbanFollowup,
	kanbanList,
	kanbanNoticeRef,
	uiSourceApply,
	uiWorkStep,
	uiWorkSave,
	uiCompositionDelete,
	uiTargetRef,
	uiResponseFields,
	uiSubmitRequest,
	parametric3dTargetRef,
	parametric3dWorkSave,
	parametric3dProjectDelete,
	parametric3dProjectRename,
	parametric3dRestoreVersion,
	parametric3dTiltPart,
	parametric3dWorkRestore,
	recognitionManageV2,
	drawingRequest,
	drawingPlan,
	imageRequest,
	imagePlan,
	imagePlanV2,
	musicRequest,
	musicPlanV3,
	dotsDelegation: z.strictObject({}),
	find: savedFindInput,
	readSaved: savedReadInput,
	history: historyInput,
	historySearch,
	historyRead,
	research: researchInput,
	archiveSearch: z.strictObject({
		terms: z.array(z.string().trim().min(1).max(120)).max(5),
		pageRef: z.uuid().optional(),
	}),
	archiveRead: z.strictObject({
		documentRef: z.uuid(),
		offset: z.number().int().nonnegative().max(10_000_000),
	}),
	guidedResearch: guidedResearchInput,
	guidedCandidates: guidedResearchInput,
	readCandidate: z
		.object({
			url: publicUrl.optional(),
			candidateRef: z
				.string()
				.regex(/^c[1-9][0-9]*$/)
				.optional(),
		})
		.strict()
		.refine((v) => !!v.url !== !!v.candidateRef),
	lookupV2: lookupInput,
	read: readInput,
	toolchainRequest,
	timerStart,
	timerList,
	timerCancel,
	timerCommand,
	answerText,
	timerDurationAnswer,
	timerTargetAnswer,
	timerHms,
	emptyInput,
	schedulePrompt: z.strictObject({
		text: z.string().trim().min(1).max(8000),
		at: z.iso.datetime({ offset: true }),
		intervalMs: z.number().int().min(60_000).max(31_536_000_000).optional(),
	}),
	ocrTarget: z.strictObject({ id: z.uuid() }),
	ocrCorrectionRequest: z.strictObject({
		sourceId: z.uuid(),
		expectedRevision: z.number().int().nonnegative(),
		frameIndex: z.number().int().nonnegative().max(59).optional(),
	}),
	worldDocuments,
	worldFind,
	worldQuery,
	weatherPlace,
	kakudoEffortInput,
	kakudoSloInput,
	kakudoTestPlanInput,
	// The apps' tool inputs (the conversation's moves in the games).
	...appValidators,
	musicPlaybackPlanV2,
	resourceRead,
	scratchWrite,
	stockQuote,
	videoGenerate,
	model3dGenerate,
	model3dFind,
	model3dTarget,
	model3dUpdate,
	model3dJobTarget,
	browserCaptureStart,
	browserCaptureTarget,
	browserTabTarget,
	browserTabOpen,
	browserTaskStart,
	browserTaskBegin,
	browserTaskTarget,
	browserPageClick,
	browserPageHover,
	browserPageType,
	browserPageType2,
	browserPageTypeValue,
	browserPageTypeValue2,
	browserPageSelect,
	browserPagePress,
	browserPageWait,
	browserScriptPublish,
	browserScriptPublish2,
	browserHistoryTarget,
	browserHistoryDelete,
	browserHistoryDeleteInput,
	browserHistoryReplay,
	browserHistoryReplayInput,
	browserReplayTarget,
	browserPageCapture,
};
export type SchemaKey = keyof typeof validators;
export type Owner = { rootRunId: string; taskId: string; cancelEpoch: number };
/** What a piece of work does to what exists, least first. */
export const toolchainImpacts = [
	"none",
	"create",
	"modify_existing",
	"irreversible",
] as const;
export type ToolchainImpact = (typeof toolchainImpacts)[number];
export type Definition = {
	kind:
		| "package"
		| "profile"
		| "skill"
		| "tool"
		| "requirement"
		| "toolchain"
		| "resource-kind"
		| "resource-actions";
	requirementData?: import("./requirements").RequirementProfileData;
	resourceKindData?: ResourceDefinitionData;
	id: string;
	revision: number;
	/** Register this revision while advancing only the specified published predecessors. */
	publishFromRevision?: number | number[];
	title: string;
	summary: string;
	aliases: string[];
	tags: string[];
	useWhen: string[];
	avoidWhen: string[];
	dependencies: string[];
	backend?: string;
	schemaKey?: SchemaKey;
	body?: string;
	schemaHash?: string;
	toolRevisionIds?: string[];
	requiredSkillRevisionIds?: string[];
	profileRevisionId?: string;
	/** Toolchain only: the function the conversation model calls. */
	functionName?: string;
	/** Toolchain only: representative requests; indexed and used as the routing evaluation set. */
	examples?: string[];
	/** Toolchain only: the one package (profile, SKILL, tools) its sub-agent runs. */
	packageRevisionId?: string;
	/** Toolchain only: the result display. */
	artifact?: ToolchainArtifact;
	/** Toolchain only: which other toolchain to use instead, and when. */
	redirects?: ToolchainRedirect[];
	/**
	 * Toolchain only: the least impact its work has on what exists (the ContextWindow specification, section 6.7).
	 * The conversation's own estimate is raised to it; `modify_existing` and `irreversible` need a confirmation.
	 */
	minImpact?: ToolchainImpact;
	/**
	 * Toolchain only: a general toolchain serves requests of any topic by a general means (the Web, a browser, a
	 * shell, a general agent). The search offers it in its own slot, and a dedicated toolchain that fits comes first
	 * (the toolchain search and choice design, sections 2 to 4).
	 */
	general?: true;
	/**
	 * Toolchain only: `false` keeps the toolchain out of every selection (the router's cards, the search behind
	 * `find_toolchain` and the agency's catalog search, the search check). It stays registered and runs as before for
	 * work that names its revision (earlier works, explicit calls); nothing offers it any more.
	 */
	selectable?: false;
	/**
	 * Toolchain only, new revisions only (absent from the JSON of earlier ones): the stored
	 * binding that connects the package's tools to a host adapter, and the stored artifact
	 * registration that presents it. Both are set together.
	 */
	bindingRevisionId?: string;
	artifactRevisionId?: string;
};
export type FixedDefinition = Definition & {
	revisionId: string;
	hash: string;
	generation: number;
};
export type Candidate = {
	candidateRef: string;
	id: string;
	title: string;
	summary: string;
	useWhen: string[];
	avoidWhen: string[];
};
export type Prepared = {
	package: FixedDefinition;
	dependencies: FixedDefinition[];
	input: unknown;
};
export const bytes = (v: unknown) =>
	new TextEncoder().encode(typeof v === "string" ? v : JSON.stringify(v))
		.length;
export const hash = (v: unknown) =>
	new Bun.CryptoHasher("sha256")
		.update(typeof v === "string" ? v : JSON.stringify(v))
		.digest("hex");

export * from "./bindings";
export * from "./requirements";
export * from "./runtime-meta";
export * from "./toolchains";
export * from "./resource-kinds";
