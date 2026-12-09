import type { Database } from "bun:sqlite";
import { z } from "zod";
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
	| "executeControl"
	| "countControlTokens"
	| "acceptInTransaction"
	| "releaseTaskSession"
>;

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
	profile: string;
	rules: string;
	data: unknown;
	schema: z.ZodType<T>;
	messageIds?: string[];
}) {
	const {
		inference,
		requestId,
		signal,
		profile,
		rules,
		data,
		schema,
		messageIds,
	} = input;
	if (!inference.executeControl)
		throw new Error("person_model_inference_unavailable");
	const control = agentControl({
		profile,
		rules,
		skills: [],
		tools: [],
		outputSchema: z.toJSONSchema(schema),
	});
	const content = JSON.stringify(data);
	const messages = [
		agentSystemMessage(control),
		{ role: "user" as const, content },
	];
	if (
		(inference.countControlTokens?.(messages) ?? Buffer.byteLength(content)) >
		48_000
	)
		throw new Error("person_model_input_limit");
	const receipt = await inference
		.executeControl(requestId, messages, signal, control, {
			sessionRole: "subagent",
			taskId: requestId,
			...(messageIds?.length ? { refs: { messageIds, itemIds: [] } } : {}),
		})
		.finally(() =>
			inference.releaseTaskSession?.(requestId).catch(() => undefined),
		);
	try {
		const parsed = schema.safeParse(parseLlmJson(String(receipt.value)));
		if (parsed.success) return { receipt, output: parsed.data };
	} catch {
		signal.throwIfAborted();
	}
	return { receipt, output: null };
}
