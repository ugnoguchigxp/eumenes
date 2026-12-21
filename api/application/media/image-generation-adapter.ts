import type { Database } from "bun:sqlite";
import { z } from "zod";
import { imageRequest } from "../../domains/capabilities";
import type { ConversationService } from "../../domains/conversation";
import { cloudImageModelCalls, type ImageService } from "../../domains/image";
import type { AdapterResult, DomainAdapter } from "../../domains/tool-runtime";
import { sha256Hex } from "../../infrastructure/digest";

export const imageGenerationAdapterRef = "adapter:image-generation@1";
const availability = "availability:image-generation@1";
const operation = "image.request";
const receipt = z.strictObject({ generationId: z.uuid() });
export const imageGenerationDomainSchemas = {
	"domain:image-generation.receipt@1": receipt,
};

export const describeImageGenerationAdapter = () => ({
	owner: "image",
	operations: new Map([
		[
			operation,
			{
				inputSchemaRef: "builtin:imageRequest",
				effect: "write" as const,
				autonomy: "create" as const,
			},
		],
	]),
	queries: new Set<string>(),
	inputAdapters: new Map(),
	projections: new Set(["projection:image-generation@1"]),
	availability,
});

export type ImageGenerationAdapterPorts = {
	service(): ImageService | undefined;
	isStudioSource(db: Database, messageId: string): boolean;
};

export const imageGenerationAdapterPorts = (
	service: ImageGenerationAdapterPorts["service"],
	conversation: Pick<ConversationService, "messageInTransaction">,
): ImageGenerationAdapterPorts => ({
	service,
	isStudioSource: (db, id) =>
		conversation.messageInTransaction(db, id)?.message.presentation ===
		"artifact",
});

function accepted(generationId: string, replay: boolean): AdapterResult {
	const value = { generationId };
	return {
		receipt: value,
		answerContext: value,
		receiptRef: {
			owner: "image",
			operationId: generationId,
			digest: sha256Hex(generationId),
		},
		resultRefs: [],
		replay,
	};
}

export function createImageGenerationAdapter(
	ports: ImageGenerationAdapterPorts,
): DomainAdapter {
	return {
		ref: imageGenerationAdapterRef,
		describe: describeImageGenerationAdapter,
		availableInTransaction: () => !!ports.service(),
		snapshotInTransaction: () => null,
		sourceInTransaction: () => null,
		targetInput: () => ({}),
		invokeInTransaction(db, request) {
			const service = ports.service();
			const { origin } = request;
			if (
				!service ||
				origin.kind !== "task" ||
				request.operationName !== operation
			)
				throw new Error("image_execution_source_required");
			const { question } = imageRequest.parse(request.input);
			const studio =
				!!origin.messageId && ports.isStudioSource(db, origin.messageId);
			const child = origin.execution;
			const replay = !!service.resultForCallInTransaction(db, child.id);
			const { id } = service.startInTransaction(db, {
				runId: origin.runId,
				conversationId: origin.conversationId,
				question,
				originalRequest: child.source.request,
				deadline: child.deadline,
				execution: child,
				...(!studio && origin.messageId ? { automaticProvider: true } : {}),
			});
			return accepted(id, replay);
		},
		readInTransaction(db, id) {
			return ports.service()?.resultForCallInTransaction(db, id)
				? accepted(id, true)
				: null;
		},
		execution: {
			currentInTransaction(db, id) {
				const view = ports.service()?.resultForCallInTransaction(db, id);
				const state = !view
					? "failed"
					: view.state === "planning" || view.state === "generating"
						? "running"
						: view.state;
				return {
					state,
					ref: { id },
					output: view,
					summary: JSON.stringify(
						view ?? { errorCode: "generation_missing" },
					).slice(0, 2000),
					modelCalls: view?.provider === "openai" ? cloudImageModelCalls : 1,
					references: [],
					...(view?.errorCode ? { code: view.errorCode } : {}),
				};
			},
			cancelInTransaction: (db, id) =>
				ports.service()?.cancelCallInTransaction(db, id),
			validateAnswerInTransaction: () => false,
		},
	};
}
