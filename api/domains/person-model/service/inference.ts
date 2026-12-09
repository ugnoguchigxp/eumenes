import type { Database } from "bun:sqlite";
import { z } from "zod";
import { strictCloudOutput } from "../../../infrastructure/cloud-output-schema";
import { parseLlmJson } from "../../../infrastructure/llm-json";
import { sha256Hex } from "../../../infrastructure/digest";
import {
	agentControl,
	agentSystemMessage,
	type InferencePort,
} from "../../inference";

export type PersonModelInference = Pick<
	InferencePort,
	| "captureUserControlInTransaction"
	| "captureBackgroundControlInTransaction"
	| "executeControl"
	| "countControlTokens"
	| "acceptInTransaction"
	| "releaseTaskSession"
>;

export function classifyControlFailure(error: unknown) {
	return error instanceof Error && error.message === "larm_preempted"
		? "retry"
		: "fail";
}

export function captureControl(
	inference: PersonModelInference,
	db: Database,
	subject: string,
	deadline: number,
) {
	const now = Date.now();
	if (deadline <= now) return undefined;
	return inference.captureUserControlInTransaction?.(db, {
		subject: `person-model:${sha256Hex(subject)}`,
		deadline: Math.min(deadline, now + 120_000),
		maxOutputTokens: 8_000,
		route: "subagent",
		structuredOutput: true,
	});
}

export async function infer<T>(input: {
	inference: PersonModelInference;
	requestId: string;
	signal: AbortSignal;
	background?: true;
	profile: string;
	rules: string;
	data: unknown;
	schema: z.ZodType<T>;
	outputSchema?: Record<string, unknown>;
	example?: T;
	messageIds?: string[];
}) {
	const {
		inference,
		requestId,
		signal,
		background,
		profile,
		rules,
		data,
		schema,
		messageIds,
	} = input;
	if (!inference.executeControl)
		throw new Error("person_model_inference_unavailable");
	const outputSchema = input.outputSchema ?? z.toJSONSchema(schema);
	const cloudOutput = strictCloudOutput(outputSchema);
	const control = {
		...agentControl({ profile, rules, skills: [], tools: [], outputSchema }),
		cloudOutputSchema: cloudOutput.schema,
	};
	const content = JSON.stringify(data);
	const messages = [
		input.example === undefined
			? agentSystemMessage(control)
			: {
					role: "system" as const,
					content:
						control.instructions +
						"\nOUTPUT_FORMAT=" +
						JSON.stringify(input.example),
				},
		{ role: "user" as const, content },
	];
	if (
		(inference.countControlTokens?.(messages) ?? Buffer.byteLength(content)) >
		48_000
	)
		throw new Error("person_model_input_limit");
	const receipt = await inference
		.executeControl(requestId, messages, signal, control, {
			...(background
				? { sessionRole: "auxiliary", yields: true }
				: { sessionRole: "subagent", taskId: requestId }),
			...(messageIds?.length ? { refs: { messageIds, itemIds: [] } } : {}),
		})
		.finally(() => {
			if (!background)
				return inference.releaseTaskSession?.(requestId).catch(() => undefined);
		});
	try {
		const parsed = schema.safeParse(
			cloudOutput.unpack(parseLlmJson(String(receipt.value))),
		);
		if (parsed.success) return { receipt, output: parsed.data };
	} catch {
		signal.throwIfAborted();
	}
	return { receipt, output: null };
}
