import { consultationOutput } from "./consultation-output";
import { destinations } from "./consultation-destination";
import { z } from "zod";
import { systemContext } from "../../infrastructure/system-context";
import {
	rejectConsultation,
	type ConsultationRoute,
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
	observe?: (route: ConsultationRoute) => void,
	conversation = false,
) {
	const { choices, schema, decode } = destinations(
		candidates,
		explicit,
		conversation,
	);
	const value = await read(
		[
			{
				role: "system",
				content: systemContext("projects.contexts.routing", {}),
			},
			{
				role: "user",
				content: JSON.stringify({
					input,
					explicit,
					conversation,
					candidates: choices,
				}),
			},
		],
		z.toJSONSchema(schema),
		signal,
		700,
	);
	signal.throwIfAborted();
	const route = decode(parse(value), input);
	observe?.(route);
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
					rejectConsultation(
						"document_unavailable",
						"project_evidence_invalid",
					);
				used.add(ref);
				return { content: JSON.stringify(get(ref)) };
			},
		},
		chat: {
			async complete(request, _delta, control) {
				const { schema, decode } = consultationOutput(data, used, max);
				const raw = await read(
					request.messages,
					z.toJSONSchema(schema),
					control,
				);
				control.throwIfAborted();
				const result = decode(parse(raw));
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
				final = result;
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
