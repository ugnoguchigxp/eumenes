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
		({ id, summary }) => ({
			toolchain: id,
			description: summary,
		}),
	);
	return { ...call, content: JSON.stringify({ candidates }) };
}

const addition = planSchema.shape.add.element.extend({
	researchSource: z.enum(["public", "work"]).nullable(),
});
const summary = z.string().trim().min(1).max(240);
const nextCheckSchema = z.strictObject({
	change: summary,
	question: summary,
});
export type NextCheck = z.infer<typeof nextCheckSchema>;

export const backgroundPlanSchema = planSchema.extend({
	add: addition.array().max(7),
	assessment: summary.nullable(),
	nextCheck: nextCheckSchema.nullable(),
});

export const followUpPlanSchema = backgroundPlanSchema.extend({
	followUp: z
		.strictObject({
			kind: z.enum(["time", "lookup"]),
			intent: z.string().trim().min(1).max(500),
			sourceId: z.string().min(1),
			planRef: z.string().nullable(),
		})
		.nullable(),
});
export type FollowUp = NonNullable<
	z.infer<typeof followUpPlanSchema>["followUp"]
>;

/** Keep the wire schema strict. A malformed continuation alone must not lose an otherwise valid action. */
export function normalizePlanReceipt(schema: unknown, value: unknown) {
	if (
		(schema !== backgroundPlanSchema && schema !== followUpPlanSchema) ||
		!value ||
		typeof value !== "object" ||
		Array.isArray(value)
	)
		return value;
	if (
		"nextCheck" in value &&
		(value.nextCheck === null ||
			nextCheckSchema.safeParse(value.nextCheck).success)
	)
		return value;
	return { ...value, nextCheck: null };
}

/** The model chooses the source. Only its public research proposals reach the external researcher. */
export async function completeBackgroundPlan<T>(
	llm: LlmPort,
	request: LlmRequest<T>,
	signal: AbortSignal,
	eligible: (research: { text: string; refs: string[] }) => boolean,
	review?: {
		hold?(request: FollowUp): void;
		waiting?: string;
		review?: string;
		unavailable?: boolean;
	},
	holdAssessment?: (text: string | null, next: NextCheck | null) => void,
) {
	if (!Object.is(request.schema, planSchema))
		return llm.complete(request, signal);
	const result = await llm.complete(
		{
			...request,
			schema: review?.hold ? followUpPlanSchema : backgroundPlanSchema,
		},
		signal,
	);
	signal.throwIfAborted();
	const { add: proposals, drop, focus, assessment, nextCheck } = result.value;
	// Decide before filtering: a refused action must not become an invitation to try again.
	const empty = !proposals.length && !drop.length;
	const followUp = review?.hold
		? followUpPlanSchema.parse(result.value).followUp
		: null;
	holdAssessment?.(
		assessment,
		empty && !followUp && assessment ? nextCheck : null,
	);
	if (empty && followUp) {
		review?.hold?.(followUp);
	}
	// The review can propose a single line. It may neither order research nor cancel other work.
	const add = proposals
		.filter((item) => !review?.waiting || !item.refs.includes(review.waiting))
		.filter(
			(item) =>
				!review?.review ||
				(item.kind === "talk" && item.refs.includes(review.review)),
		)
		.filter(
			(item) =>
				item.kind !== "research" ||
				(item.researchSource === "public" && eligible(item)),
		)
		.map(({ researchSource: _source, ...item }) => item);
	return {
		...result,
		value: request.schema.parse({
			focus,
			drop: review?.review ? [] : drop,
			add: review?.unavailable ? [] : review?.review ? add.slice(0, 1) : add,
		}),
	};
}
