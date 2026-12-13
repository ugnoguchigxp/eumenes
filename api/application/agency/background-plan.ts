import type { LlmPort, LlmRequest } from "eumenes-agency";
import {
	FIND_TOOLCHAIN,
	planSchema,
	type AgendaToolchain,
	type ReplyCall,
} from "eumenes-agency/agenda";
import { z } from "zod";

const searchResult = z.object({
	candidates: z.array(z.object({ id: z.string().min(1), summary: z.string() })),
});

/** Only the agenda's copy uses the package's catalog format. The dialogue keeps its original tool exchange. */
export function planningCall(call: ReplyCall): ReplyCall {
	if (call.name !== FIND_TOOLCHAIN) return call;
	let result: unknown;
	try {
		result = JSON.parse(call.content);
	} catch {
		return call;
	}
	const found = searchResult.safeParse(result);
	if (!found.success) return call;
	const candidates: AgendaToolchain[] = found.data.candidates.map(
		({ id, summary }) => ({ toolchain: id, description: summary }),
	);
	return { ...call, content: JSON.stringify({ candidates }) };
}

const addition = planSchema.shape.add.element.extend({
	researchSource: z.enum(["public", "work"]).nullable(),
});
export const backgroundPlanSchema = planSchema.extend({
	add: addition.array().max(7),
});

/** The model chooses the source. Only its public research proposals reach the external researcher. */
export async function completeBackgroundPlan<T>(
	llm: LlmPort,
	request: LlmRequest<T>,
	signal: AbortSignal,
	eligible: (research: { text: string; refs: string[] }) => boolean,
) {
	if (!Object.is(request.schema, planSchema))
		return llm.complete(request, signal);
	const result = await llm.complete(
		{ ...request, schema: backgroundPlanSchema },
		signal,
	);
	signal.throwIfAborted();
	const add = result.value.add
		.filter(
			(item) =>
				item.kind !== "research" ||
				(item.researchSource === "public" && eligible(item)),
		)
		.map(({ researchSource: _source, ...item }) => item);
	return { ...result, value: request.schema.parse({ ...result.value, add }) };
}
