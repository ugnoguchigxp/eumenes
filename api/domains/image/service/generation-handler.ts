import type { Database } from "bun:sqlite";
import { z } from "zod";
import {
	imagePlanV3,
	MEDIA_GENERATION_TIMEOUT_MS,
	type Prepared,
} from "../../capabilities";
import type { HandlerDefinition } from "../../queue";
import {
	isCapacityBusy,
	LARM_CAPACITY_TIMEOUT,
	LARM_CAPACITY_WAITING,
	settleCapacityWait,
	type TestOutput,
} from "../../larm";
import {
	row,
	record,
	patch,
	stampGeneratedVersion,
	saveCloudImage,
	type Row,
} from "../repository";
import {
	cloudImageIdPrefix,
	cloudImageModelCalls,
	cloudImageStorage,
	type CloudImageModel,
	type CloudImageOutput,
} from "../contracts/cloud";
import { generatedImageVersion } from "./version";
import { imageGenerationProvider } from "./generation-provider";
import type { createImage } from "./index";
import type { ChildExecution } from "../../tool-runtime";

const payload = z.object({ id: z.string() });
export type ImageHandlerDependencies = Parameters<typeof createImage>[0] & {
	enqueue: (
		db: Database,
		id: string,
		deadline: number,
		stage: "plan" | "generate",
		wait?: { at: number; count: number },
	) => string;
	fail: (db: Database, id: string, code: string) => void;
	cancel: (db: Database, job: { payload: { id: string } }) => void;
};

const safeError = (error: unknown) =>
	error instanceof Error && /^[a-z_0-9]{1,80}$/.test(error.message)
		? error.message
		: "image_generation_failed";
/** LARM had no free memory: schedules the same generate stage later, or fails once the wait cannot go on. */
function waitForCapacity(
	db: Database,
	r: Row,
	retryAfterMs: number | null,
	ports: {
		enqueue: (
			db: Database,
			id: string,
			deadline: number,
			stage: "generate",
			wait: { at: number; count: number },
		) => string;
		fail: (db: Database, id: string, code: string) => void;
	},
) {
	// The execution's deadline is fixed by its caller; the wait ends at it.
	settleCapacityWait({
		domain: "image",
		subjectId: r.id,
		now: Date.now(),
		previous: record(r).capacityWait,
		retryAfterMs,
		budgetMs: MEDIA_GENERATION_TIMEOUT_MS,
		limitAt: r.hard_deadline ?? r.deadline,
		expire: () => ports.fail(db, r.id, LARM_CAPACITY_TIMEOUT),
		schedule(plan) {
			if (r.origin === "prototype")
				db.query("UPDATE image_generations SET deadline=? WHERE id=?").run(
					plan.deadline,
					r.id,
				);
			patch(db, r.id, {
				phase: LARM_CAPACITY_WAITING,
				capacityWait: { startedAt: plan.startedAt, count: plan.count },
			});
			return ports.enqueue(db, r.id, plan.deadline, "generate", {
				at: plan.at,
				count: plan.count,
			});
		},
	});
}
export function registerGenerationHandler(deps: ImageHandlerDependencies) {
	const { store, queue, capabilities, enqueue, fail, cancel } = deps;
	const authorized = (db: Database, r: Row) => {
		if (r.origin === "prototype") {
			if (!deps.prototypeGuard?.(db, r.prototype_id!, r.grant_revision!))
				throw new Error("prototype_grant_revoked");
			return;
		}
		const execution = JSON.parse(r.request_json).execution as
			ChildExecution | undefined;
		if (execution && !deps.validateExecutionInTransaction?.(db, execution))
			throw new Error("execution_changed");
		capabilities.validateInTransaction(
			db,
			JSON.parse(r.bindings_json) as Prepared,
		);
	};
	type GenerateInput = {
		id: string;
		plan: z.infer<typeof imagePlanV3>;
		deadline: number;
		modelCalls: number;
		automaticProvider: boolean;
		originalRequest: string;
		selected?: "openai" | "larm";
	};
	/** LARM had no free memory: the generate stage waits and is queued again, never sent from here. */
	type CapacityWait = { capacityWait: number | null };
	const generateHandler: HandlerDefinition<
		{ id: string },
		GenerateInput,
		| { output: TestOutput; version: string }
		| { cloud: CloudImageOutput; choice: CloudImageModel }
		| CapacityWait
	> = {
		kind: "image.generate",
		payloadVersions: [1],
		schema: payload,
		recovery: "interrupt",
		resourceKey: "image.generate",
		prepareInTransaction(db, claim) {
			const r = row(db, claim.payload.id);
			if (!r || record(r).state !== "generating" || !r.plan_json)
				return { status: "stale", reason: "image_not_generating" };
			authorized(db, r);
			const request = JSON.parse(r.request_json);
			if (record(r).phase === LARM_CAPACITY_WAITING)
				patch(db, r.id, { phase: "queued" });
			return {
				status: "ready",
				input: {
					id: r.id,
					deadline: r.deadline,
					modelCalls: request.execution?.modelCalls ?? 0,
					plan: imagePlanV3.parse(JSON.parse(r.plan_json)),
					automaticProvider:
						r.origin === "conversation" && request.automaticProvider === true,
					originalRequest:
						typeof request.originalRequest === "string"
							? request.originalRequest
							: "",
					selected: record(r).provider,
				},
			};
		},
		async execute(input, { signal }) {
			try {
				if (Date.now() >= input.deadline - 15000)
					throw new Error("deadline_exceeded");
				const route = await imageGenerationProvider({
					...input,
					gateway: deps.gateway,
					cloud: deps.cloud,
					signal,
				});
				if (
					route.provider === "openai" &&
					input.modelCalls < cloudImageModelCalls
				)
					throw new Error("execution_budget_exceeded");
				await store.write((db) => {
					const r = row(db, input.id);
					if (!r || record(r).state !== "generating")
						throw new Error("image_not_generating");
					authorized(db, r);
					signal.throwIfAborted();
					if (Date.now() >= input.deadline - 15_000)
						throw new Error("deadline_exceeded");
					if (input.automaticProvider)
						patch(db, input.id, { provider: route.provider });
				});
				signal.throwIfAborted();
				if (route.provider === "openai") {
					const cloud = await route.cloud.generate({
						choice: route.choice,
						prompt: input.plan.prompt,
						format: input.plan.format,
						deadline: input.deadline - 15_000,
						signal,
					});
					return { cloud, choice: route.choice };
				}
				const { gateway, target } = route;
				const output = await gateway.execute(
					target,
					{
						text: input.plan.prompt,
						...(input.plan.model ? { model: input.plan.model } : {}),
						width: input.plan.width,
						height: input.plan.height,
						format: input.plan.format,
						seed: input.plan.seed,
					},
					signal,
					async (p) => {
						await store.write((db) => {
							const r = row(db, input.id);
							if (!r || record(r).state !== "generating" || signal.aborted)
								return;
							authorized(db, r);
							patch(db, input.id, {
								phase: p.phase,
								...(p.artifact
									? {
											artifactId: p.artifact.id,
											mime: p.artifact.mime,
											actualModel:
												p.artifact.actualModel ??
												input.plan.model ??
												target.model,
										}
									: {}),
							});
						});
					},
				);
				if (
					!output.artifact ||
					!output.bytes?.length ||
					!output.mime?.startsWith("image/")
				)
					throw new Error("image_content_missing");
				// Bound image reads; persistent media remains owned by LARM.
				if (output.bytes.length > 32 * 1024 * 1024)
					throw new Error("image_content_too_large");
				return {
					output,
					version: generatedImageVersion(gateway.mediaBinding, output.bytes),
				};
			} catch (e) {
				if (isCapacityBusy(e)) return { capacityWait: e.retryAfterMs };
				throw new Error(safeError(e));
			}
		},
		classify: () => "fail",
		settleInTransaction(db, claim, input, outcome) {
			const r = row(db, claim.payload.id);
			if (!r || record(r).state !== "generating") return "stale";
			if (
				outcome.type === "success" &&
				input &&
				"capacityWait" in outcome.result
			) {
				try {
					authorized(db, r);
				} catch {
					fail(db, r.id, "capability_revoked");
					return "applied";
				}
				waitForCapacity(db, r, outcome.result.capacityWait, {
					enqueue,
					fail,
				});
				return "applied";
			}
			if (outcome.type !== "success" || !input) {
				fail(
					db,
					r.id,
					"errorCode" in outcome
						? outcome.errorCode
						: "image_generation_interrupted",
				);
				return "applied";
			}
			try {
				authorized(db, r);
			} catch {
				fail(db, r.id, "capability_revoked");
				return "applied";
			}
			if (Date.now() >= r.deadline - 15000) {
				fail(db, r.id, "deadline_exceeded");
				return "applied";
			}
			if ("capacityWait" in outcome.result) return "stale";
			if ("cloud" in outcome.result) {
				const { cloud, choice } = outcome.result;
				if (!deps.cloud?.current(choice)) {
					fail(db, r.id, "cloud_image_connection_changed");
					return "applied";
				}
				const artifactId = `${cloudImageIdPrefix}${r.id}`;
				saveCloudImage(db, {
					id: artifactId,
					generationId: r.id,
					bytes: cloud.bytes,
					mime: cloud.mime,
				});
				stampGeneratedVersion(
					db,
					r.id,
					generatedImageVersion(cloudImageStorage, cloud.bytes),
				);
				patch(db, r.id, {
					state: "completed",
					phase: "completed",
					artifactId,
					mime: cloud.mime,
					width: cloud.width,
					height: cloud.height,
					seed: null,
					actualModel: choice.model,
				});
				return "applied";
			}
			const { output, version } = outcome.result;
			stampGeneratedVersion(db, r.id, version);
			patch(db, r.id, {
				state: "completed",
				phase: "completed",
				artifactId: output.artifact!.id,
				mime: output.mime!,
				actualModel:
					output.actualModel ??
					output.artifact?.actualModel ??
					record(r).actualModel,
			});
			return "applied";
		},
		cancelInTransaction: cancel,
	};
	queue.registerHandler(generateHandler);
}
