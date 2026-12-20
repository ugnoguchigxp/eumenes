import { z } from "zod";
import { systemContext } from "../../infrastructure/system-context";
import {
	consultationChange,
	consultationReply,
	consultationRoute,
	type Projects,
	type ConsultationDecision,
} from "../../domains/projects";
import { agent, type Read } from "./consultation-reader";

type Consultation = Projects["consultations"];
const parse = (value: unknown) =>
	typeof value === "string" ? JSON.parse(value) : value;
export async function classifyConsultation(
	read: Read,
	input: string,
	explicit: boolean,
	candidates: ReturnType<Consultation["candidates"]>,
	signal: AbortSignal,
) {
	const choices = candidates.map(
		({ thread, projectId: _projectId, requestId: _requestId, ...c }) => ({
			...c,
			thread: !!thread,
		}),
	);
	const value = await read(
		[
			{
				role: "system",
				content: systemContext("projects.contexts.routing", {}),
			},
			{
				role: "user",
				content: JSON.stringify({ input, explicit, candidates: choices }),
			},
		],
		z.toJSONSchema(consultationRoute),
		signal,
		700,
	);
	signal.throwIfAborted();
	const route = consultationRoute.parse(parse(value));
	if (
		route.targetRefs.some((ref) => !choices.some((c) => c.ref === ref)) ||
		new Set(route.targetRefs).size !== route.targetRefs.length ||
		(route.route === "ordinary" &&
			(explicit || route.targetRefs.length || route.consultation !== "new"))
	)
		throw new Error("project_intent_unavailable");
	return route;
}
const lookup = z.strictObject({ read: z.string().min(1) });
export async function answerConsultation(
	read: Read,
	data: ReturnType<Consultation["inspect"]>["data"],
	get: (ref: string) => unknown,
	signal: AbortSignal,
	spoken: boolean,
) {
	const system = agent.system();
	const used = new Set<string>();
	const max = Math.min(3, data.documents.length);
	let final: ConsultationDecision | undefined;
	const tools = max
		? [
				{
					name: "projects.consult",
					description: "案件の資料を参照する",
					parameters: z.toJSONSchema(lookup),
				},
			]
		: [];
	const reply = await agent.respond({
		readOnly: true,
		signal,
		maxToolCalls: max,
		onDelta: () => {},
		messages: [
			{
				role: "system",
				content: [
					system.base,
					spoken ? system.spokenReplyStyle : "",
					systemContext("projects.contexts.consultation", {}),
					systemContext("projects.contexts.operations", {}),
				].join("\n"),
			},
			{ role: "user", content: JSON.stringify(data) },
		],
		tools: {
			tools,
			async call(call, control) {
				control.throwIfAborted();
				const ref = lookup.parse(JSON.parse(call.arguments)).read;
				if (
					call.name !== "projects.consult" ||
					used.has(ref) ||
					used.size >= max ||
					!data.documents.some((d) => d.ref === ref)
				)
					throw new Error("project_evidence_invalid");
				used.add(ref);
				return { content: JSON.stringify(get(ref)) };
			},
		},
		chat: {
			async complete(request, _delta, control) {
				const choices: z.ZodType<
					ConsultationDecision | { read: string; actionRef: string }
				>[] = [];
				if (data.operations.length)
					choices.push(
						consultationChange.extend({
							actionRef: z.enum(data.operations.map((o) => o.ref)),
							inputRef: z.literal(data.input.ref),
							targetRef: z.literal(data.targetRef),
						}),
					);
				if (used.size < max)
					choices.push(
						z.strictObject({
							actionRef: z.literal("read"),
							read: z.enum(
								data.documents
									.map((d) => d.ref)
									.filter((ref) => !used.has(ref)),
							),
						}),
					);
				const replySchema = z.strictObject({
					actionRef: z.literal("reply"),
					...consultationReply.shape,
				});
				choices.push(replySchema);
				const schema = z.strictObject({
					result: choices.length === 1 ? replySchema : z.union(choices),
				});
				const raw = await read(
					request.messages,
					z.toJSONSchema(schema),
					control,
				);
				control.throwIfAborted();
				const { result } = schema.parse(parse(raw));
				if ("read" in result)
					return {
						text: "",
						toolCalls: [
							{
								id: crypto.randomUUID(),
								name: "projects.consult",
								arguments: JSON.stringify({ read: result.read }),
							},
						],
					};
				if ("text" in result) {
					const { actionRef: _ref, ...value } = replySchema.parse(result);
					final = value;
				} else {
					if (!data.input.text.includes(result.instruction))
						throw new Error("project_evidence_invalid");
					final = result;
				}
				return {
					text: "text" in result ? result.text : result.actionRef,
					toolCalls: [],
				};
			},
		},
	});
	signal.throwIfAborted();
	if (
		!final ||
		reply.ended ||
		reply.text !== ("text" in final ? final.text : final.actionRef)
	)
		throw new Error("project_reply_invalid");
	return final;
}
