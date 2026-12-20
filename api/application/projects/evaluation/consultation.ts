import { z } from "zod";
import type { AgentMessage } from "../../../domains/dialogue/contracts";

import { systemContext } from "../../../infrastructure/system-context";

import type { Material } from "./cases";

const answer = z.strictObject({
	goalRef: z.string().nullable(),
	basis: z.array(z.string()).max(32),
	kind: z.enum(["explain", "propose", "ask", "wait", "finish"]),
	text: z.string().trim().min(1).max(4000),
});
type Answer = z.infer<typeof answer>;
import { agent, type Read } from "../consultation-reader";
export { independentReader } from "../consultation-reader";
export async function consult(
	records: readonly Material[],
	text: string,
	read: Read,
	signal: AbortSignal,
): Promise<Answer> {
	signal.throwIfAborted();
	const materials = records.map((record, i) => ({
		ref: `r${i + 1}`,
		...record,
	}));
	const input = { ref: `r${materials.length + 1}`, text };
	const refs = new Set([...materials.map((m) => m.ref), input.ref]);
	const goals = new Set([
		...materials
			.filter((m) => m.kind === "goal" || m.kind === "user")
			.map((m) => m.ref),
		input.ref,
	]);
	const schema = answer.extend({
		goalRef: z.enum([...goals]).nullable(),
		basis: z.array(z.enum([...refs])).max(32),
	});
	const system = agent.system();
	const messages: AgentMessage[] = [
		{
			role: "system",
			content: [
				system.base,
				system.spokenReplyStyle,
				systemContext("projects.contexts.consultation", {}),
				systemContext("projects.contexts.pilot", {}),
			].join("\n"),
		},
		{ role: "user", content: JSON.stringify({ materials, input }) },
	];
	let final: Answer | undefined;
	const reply = await agent.respond({
		readOnly: true,
		messages,
		signal,
		maxToolCalls: 0,
		onDelta: () => {},
		tools: {
			tools: [],
			async call() {
				throw new Error("project_operation_unavailable");
			},
		},
		chat: {
			async complete(request, _delta, callSignal) {
				if (request.tools.length || final)
					throw new Error("project_operation_unavailable");
				const value = await read(
					request.messages,
					z.toJSONSchema(schema),
					callSignal,
				);
				callSignal.throwIfAborted();
				const parsed = answer.safeParse(
					typeof value === "string" ? JSON.parse(value) : value,
				);
				if (!parsed.success) throw new Error("project_model_invalid");
				const { goalRef, basis } = parsed.data;
				if (
					(goalRef !== null && !goals.has(goalRef)) ||
					basis.some((ref) => !refs.has(ref))
				)
					throw new Error("project_evidence_invalid");
				final = parsed.data;
				return { text: final.text, toolCalls: [] };
			},
		},
	});
	signal.throwIfAborted();
	if (!final || reply.ended || reply.text !== final.text)
		throw new Error("project_reply_invalid");
	return final;
}

export async function runScenario(
	scenario: { records: Material[]; turns: string[] },
	read: Read,
	observe: (answer: Answer, index: number) => void,
	signal: AbortSignal,
) {
	const history = [...scenario.records];
	for (const [index, text] of scenario.turns.entries()) {
		const reply = await consult(history, text, read, signal);
		signal.throwIfAborted();
		observe(reply, index);
		history.push(
			{ kind: "user", text },
			{ kind: "assistant", text: reply.text },
		);
	}
}
