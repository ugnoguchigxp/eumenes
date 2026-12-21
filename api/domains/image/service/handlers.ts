import { executionCallSession, type ChildExecution } from "../../tool-runtime";
import { parseLlmJson } from "../../../infrastructure/llm-json";
import { z } from "zod";
import { imagePlanV2, imagePlanV3, type Prepared } from "../../capabilities";
import type { Receipt } from "../../inference";
import type { HandlerDefinition } from "../../queue";
import { row, record, patch } from "../repository";
import { imageContext } from "./context";
import {
	registerGenerationHandler,
	type ImageHandlerDependencies,
} from "./generation-handler";

const payload = z.object({ id: z.string() });
export function registerImageHandlers(deps: ImageHandlerDependencies) {
	const { queue, inference, capabilities, enqueue, fail, cancel } = deps;
	type PlanInput = {
		id: string;
		requestId: string;
		prepared: Prepared;
		execution: ChildExecution;
		context: ReturnType<typeof imageContext>;
		automaticProvider: boolean;
	};
	const planHandler: HandlerDefinition<
		{ id: string },
		PlanInput,
		{ receipt: Receipt; plan: z.infer<typeof imagePlanV3> }
	> = {
		kind: "image.plan",
		payloadVersions: [1],
		schema: payload,
		recovery: "interrupt",
		resourceKey: "inference.llm",
		prepareInTransaction(db, claim) {
			const r = row(db, claim.payload.id);
			if (!r || record(r).state !== "planning")
				return { status: "stale", reason: "image_not_planning" };
			if (
				!inference.captureUserControlInTransaction ||
				!inference.executeControl
			)
				throw new Error("image_inference_unavailable");
			const prepared = JSON.parse(r.bindings_json) as Prepared;
			capabilities.validateInTransaction(db, prepared);
			const request = JSON.parse(r.request_json);
			const execution = request.execution as ChildExecution;
			const automaticProvider = request.automaticProvider === true;
			if (!deps.validateExecutionInTransaction?.(db, execution))
				throw new Error("execution_changed");
			const capture = {
				subject: `image:${r.id}:plan`,
				policySubject: r.run_id ?? undefined,
				deadline: Math.min(r.deadline - 15000, Date.now() + 45000),
				maxOutputTokens: 4096,
			};
			const requestId = inference.captureUserControlInTransaction(db, {
				...capture,
				subject: `image-task:${r.id}-plan`,
				...(automaticProvider ? { route: "conversation" as const } : {}),
			});
			return {
				status: "ready",
				input: {
					id: r.id,
					requestId,
					execution,
					prepared,
					context: imageContext(
						prepared,
						request,
						automaticProvider ? imagePlanV3 : imagePlanV2,
					),
					automaticProvider,
				},
			};
		},
		async execute(input, { signal }) {
			const receipt = await inference.executeControl!(
				input.requestId,
				input.context.messages,
				signal,
				input.context.control,
				executionCallSession(input.execution),
			);
			let value: unknown;
			try {
				value = parseLlmJson(receipt.value);
			} catch {
				throw new Error("image_plan_invalid_json");
			}
			const schema = input.automaticProvider ? imagePlanV3 : imagePlanV2;
			const parsed = schema.safeParse(value);
			if (!parsed.success) throw new Error("image_plan_invalid_contract");
			if (parsed.data.action === "generate" && !parsed.data.prompt.trim())
				throw new Error("image_prompt_empty");
			return { receipt, plan: parsed.data };
		},
		classify: () => "fail",
		settleInTransaction(db, claim, input, outcome) {
			const r = row(db, claim.payload.id);
			if (!r || record(r).state !== "planning") return "stale";
			if (outcome.type !== "success" || !input) {
				fail(
					db,
					r.id,
					"errorCode" in outcome ? outcome.errorCode : "image_plan_interrupted",
				);
				return "applied";
			}
			try {
				capabilities.validateInTransaction(db, input.prepared);
			} catch {
				fail(db, r.id, "capability_revoked");
				return "applied";
			}
			if (!inference.acceptInTransaction?.(db, outcome.result.receipt)) {
				fail(db, r.id, "image_plan_invalidated");
				return "applied";
			}
			const plan = outcome.result.plan;
			db.query("UPDATE image_generations SET plan_json=? WHERE id=?").run(
				JSON.stringify(plan),
				r.id,
			);
			const { provider: _requestedProvider, ...view } = plan;
			patch(db, r.id, {
				...view,
				state: plan.action === "generate" ? "generating" : "completed",
				phase: plan.action === "generate" ? "queued" : "completed",
			});
			if (plan.action === "generate") enqueue(db, r.id, r.deadline, "generate");
			return "applied";
		},
		cancelInTransaction: cancel,
	};
	queue.registerHandler(planHandler);
	registerGenerationHandler(deps);
}
