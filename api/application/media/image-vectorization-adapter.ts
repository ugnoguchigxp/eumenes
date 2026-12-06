import type { Database } from "bun:sqlite";
import { z } from "zod";
import { imageListInTransaction } from "../../domains/image";
import type { ImageVectorizationService } from "../../domains/image-vectorization";
import {
	convertInput,
	vectorizationAdapterRef,
	vectorizationJobInput,
	vectorizationQuery,
} from "../../domains/image-vectorization/contracts";
import { formatResourceUri, parseResourceUri } from "../../domains/resources";
import type {
	AdapterResult,
	ChildExecution,
	DomainAdapter,
} from "../../domains/tool-runtime";
import { sha256Hex } from "../../infrastructure/digest";

const convert = "image.vectorize";
const cancel = "image.vectorize.cancel";
const availability = "availability:image-vectorization@1";
const convertForm = "input:image-vectorization-form@1";
const operations = new Map([
	[
		convert,
		{ inputSchemaRef: "builtin:vectorizeImage", effect: "write" as const },
	],
	[
		cancel,
		{
			inputSchemaRef: "schema:image-vectorization-job@1",
			effect: "write" as const,
		},
	],
]);
export const describeImageVectorizationAdapter = () => ({
	owner: "image-vectorization",
	operations,
	queries: new Set([vectorizationQuery]),
	inputAdapters: new Map([
		[
			convertForm,
			(value: Record<string, unknown>) => {
				const { imageRef, maxNewTokens, temperature } = value;
				return {
					ok: true as const,
					value: {
						imageRef,
						maxNewTokens:
							maxNewTokens === undefined
								? undefined
								: Number(String(maxNewTokens)),
						temperature:
							temperature === undefined
								? undefined
								: Number(String(temperature)),
					},
				};
			},
		],
	]),
	projections: new Set(["projection:image-vectorization@1"]),
	availability,
});
const receipt = z.object({
	action: z.enum(["convert", "cancel"]),
	jobId: z.uuid(),
});
export const imageVectorizationDomainSchemas = {
	"domain:image-vectorization.receipt@1": receipt,
};
function result(
	value: z.infer<typeof receipt>,
	requestId: string,
	replay: boolean,
): AdapterResult {
	return {
		receipt: value,
		receiptRef: {
			owner: "image-vectorization",
			operationId: requestId,
			digest: sha256Hex(JSON.stringify(value)),
		},
		resultRefs: [],
		replay,
		answerContext: value,
	};
}

export function createImageVectorizationAdapter(
	service: ImageVectorizationService<ChildExecution>,
): DomainAdapter {
	function snapshot(db: Database, conversationId: string) {
		const attachments = service.attachments(conversationId).slice(0, 8);
		const saved = imageListInTransaction(db, conversationId)
			.filter((image) => image.state === "completed" && image.artifactId)
			.slice(0, 8)
			.map((image) => ({
				ref: formatResourceUri("image", image.artifactId!),
				name: image.title.slice(0, 240),
			}));
		return { images: [...attachments, ...saved] };
	}
	return {
		ref: vectorizationAdapterRef,
		describe: describeImageVectorizationAdapter,
		availableInTransaction: service.available,
		artifactAvailableInTransaction: () => true,
		snapshotInTransaction: (db, context) =>
			snapshot(db, context?.conversationId ?? "main"),
		sourceInTransaction(db, query, target) {
			if (query !== vectorizationQuery || target !== undefined) return null;
			const data = service.snapshotInTransaction(db, "main");
			return {
				revision: data.jobs.reduce(
					(revision, job) => revision + job.revision,
					0,
				),
				data,
			};
		},
		targetInput: () => ({}),
		invokeInTransaction(db, request) {
			const { origin, requestId } = request;
			const conversationId = origin.conversationId ?? "main";
			if (request.operationName === cancel) {
				const { jobId } = vectorizationJobInput.parse(request.input);
				service.cancelInTransaction(db, conversationId, jobId);
				return result({ action: "cancel", jobId }, `cancel:${jobId}`, false);
			}
			if (request.operationName !== convert)
				throw new Error("unsupported_operation");
			const input = convertInput.parse(request.input);
			const ref = parseResourceUri(input.imageRef)!.uri;
			const child = origin.kind === "task" ? origin.execution : undefined;
			if (
				(origin.kind === "conversation" || child) &&
				!snapshot(db, conversationId).images.some(
					(image) => image.ref === ref,
				) &&
				!child?.refs.some(
					(chosen) => chosen.kind === "resource" && chosen.ref === ref,
				)
			)
				throw new Error("vectorization_image_unavailable");
			const { job, replay } = service.startInTransaction(db, {
				requestId,
				conversationId,
				input,
				authorization: child,
				deadline: child?.deadline,
			});
			return result({ action: "convert", jobId: job.id }, requestId, replay);
		},
		readInTransaction(db, requestId) {
			if (requestId.startsWith("cancel:")) {
				const jobId = requestId.slice("cancel:".length);
				return service.hasJobInTransaction(db, jobId)
					? result({ action: "cancel", jobId }, requestId, true)
					: null;
			}
			const job = service.readInTransaction(db, requestId);
			return job
				? result({ action: "convert", jobId: job.id }, requestId, true)
				: null;
		},
		afterCommit: service.afterCommit,
		execution: {
			currentInTransaction(db, operationId) {
				const job = service.readInTransaction(db, operationId);
				const state = !job
					? "failed"
					: job.state === "completed" ||
						  job.state === "failed" ||
						  job.state === "cancelled"
						? job.state
						: "running";
				return {
					state,
					ref: { operationId },
					output: job
						? {
								jobId: job.id,
								state: job.state,
								artifact: job.artifact?.name,
								releaseUnconfirmed: job.releaseUnconfirmed,
							}
						: null,
					summary:
						state === "completed"
							? "SVGを保存しました。"
							: state === "failed"
								? "画像をSVGに変換できませんでした。"
								: state === "cancelled"
									? "SVG変換を取り消しました。"
									: "SVG変換を処理中です。",
					code: job?.errorCode ?? undefined,
					modelCalls: 0,
					references: [],
				};
			},
			cancelInTransaction: service.cancelRequestInTransaction,
			stop: service.stop,
			validateAnswerInTransaction: () => false,
		},
	};
}
