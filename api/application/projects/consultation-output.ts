import { z } from "zod";
import {
	consultationChange,
	consultationReply,
	projectGoalSelection,
	rejectConsultation,
	type ConsultationDecision,
	type Projects,
} from "../../domains/projects";

type Data = ReturnType<Projects["consultations"]["inspect"]>["data"];
const change = consultationChange.shape;
const segment = z.union([
	z.strictObject({ text: z.string().min(1).max(4000) }),
	z.strictObject({
		option: consultationReply.shape.options.element.extend({
			recommended: z.boolean(),
		}),
	}),
]);
const reply = z.strictObject({
	actionRef: z.literal("reply"),
	...consultationReply.omit({ text: true, options: true, recommended: true })
		.shape,
	parts: z.array(segment).min(1).max(40),
});
export function factReply(text: string, ask = false): ConsultationDecision {
	return consultationReply.parse({
		kind: ask ? "ask" : "explain",
		text,
		basis: [],
		goalRef: null,
		options: [],
		recommended: null,
		question: ask ? text : null,
		reconsiderWhen: null,
		show: null,
		updates: [],
	});
}
function operationTypes(data: Data) {
	// The wire format can never need more characters than the source.
	// Keep exact substring validation below, including for providers that ignore maxLength.
	const quote = change.instruction
		.max(data.input.text.length)
		.describe(
			"input.text の連続した抜粋。原文の末尾で閉じ、参照IDや理由を付け足さない。",
		);
	const folderIds = data.folders.map((f) => f.ref);
	const delegations = data.version?.delegations.map((d) => d.id) ?? [];
	const goalIds =
		data.registeredGoals?.filter(({ busy }) => !busy).map(({ ref }) => ref) ??
		[];
	const register = projectGoalSelection.options[0];
	const link = projectGoalSelection.options[1].extend({ ref: z.enum(goalIds) });
	return data.operations.map(({ ref, action }) => {
		const operation = {
			actionRef: z.literal(ref),
			instruction: quote,
		};
		if (action === "link")
			return z.strictObject({ ...operation, folderRef: z.enum(folderIds) });
		if (action === "save" || action === "plan" || action === "revise") {
			const newGoal =
				data.conversationEntry && action === "plan" && data.targetRef === "new";
			return z.strictObject({
				...operation,
				optionRefs: change.optionRefs,
				excerpts: newGoal
					? change.excerpts.min(1).describe("開発目標と制約の原文を入れる。")
					: change.excerpts,
				replace: change.replace,
				...(folderIds.length
					? { folderRef: z.enum(folderIds).nullable() }
					: {}),
				...(data.preparationEnabled && action !== "save"
					? {
							planning: newGoal
								? change.planning.unwrap()
								: change.planning.unwrap().nullable(),
						}
					: {}),
				...(data.registeredGoals && action !== "save"
					? {
							registeredGoal: (goalIds.length
								? z.union([register, link])
								: register
							)
								.nullable()
								.optional(),
						}
					: {}),
				...(action === "save" && !data.version
					? { question: change.question }
					: {}),
			});
		}
		if (action === "approve" && delegations.length)
			return z.strictObject({
				...operation,
				delegations: z
					.array(
						z.strictObject({
							id: z.enum(delegations),
							evidence: quote,
						}),
					)
					.max(20),
			});
		return z.strictObject(operation);
	});
}
type Output = ConsultationDecision | { read: string };
export function consultationOutput(data: Data, used: Set<string>, max: number) {
	const choices = [
		...operationTypes(data),
		reply,
		...(data.planState
			? [z.strictObject({ actionRef: z.literal("status") })]
			: []),
		...(used.size < max
			? [
					z.strictObject({
						actionRef: z.literal("read"),
						read: z.enum(
							data.documents.map((d) => d.ref).filter((id) => !used.has(id)),
						),
					}),
				]
			: []),
	];
	const schema = z.strictObject({
		result: choices.length === 1 ? reply : z.union(choices),
	});
	const decode = (wire: unknown): Output => {
		const parsed = schema.safeParse(wire);
		if (!parsed.success) {
			const raw = z
				.object({ result: z.looseObject({ actionRef: z.string() }) })
				.safeParse(wire).data?.result;
			if (
				raw &&
				typeof raw.instruction === "string" &&
				raw.instruction.length > data.input.text.length &&
				data.operations.some((o) => o.ref === raw.actionRef)
			)
				rejectConsultation("quote_mismatch", "project_evidence_invalid");
			if (
				raw &&
				data.operations.some(
					(o) => o.ref === raw.actionRef && o.action === "approve",
				)
			) {
				if (
					"excerpts" in raw ||
					"optionRefs" in raw ||
					"replace" in raw ||
					"question" in raw
				)
					rejectConsultation("extra_evidence", "project_evidence_invalid");
				if ("folderRef" in raw)
					rejectConsultation("extra_folder", "project_evidence_invalid");
				if ("delegations" in raw)
					rejectConsultation("invalid_delegation", "project_evidence_invalid");
			}
			return rejectConsultation("invalid_shape", "project_evidence_invalid");
		}
		const result = parsed.data.result;
		if ("read" in result) return { read: result.read };
		if ("parts" in result) {
			const { parts, actionRef: _kind, ...details } = result;
			const offered = parts.flatMap((p) => ("option" in p ? [p.option] : []));
			if (offered.filter((o) => o.recommended).length > 1)
				rejectConsultation(
					"invalid_recommendation",
					"project_evidence_invalid",
				);
			const recommended = offered.findIndex((o) => o.recommended) + 1 || null;
			const options = offered.map(({ text, conditions }) => ({
				text,
				conditions,
			}));
			const body = parts
				.map((p) => ("option" in p ? p.option.text : p.text))
				.join("")
				.trim();
			if (!body) rejectConsultation("invalid_reply", "project_reply_invalid");
			const text = data.planState ? data.planState + "\n" + body : body;
			return consultationReply.parse({
				...details,
				options,
				recommended,
				text,
			});
		}
		if (!("instruction" in result)) return factReply(data.planState!);
		const input = data.input.text;
		const instruction = result.instruction;
		if (!input.includes(instruction))
			rejectConsultation("quote_mismatch", "project_evidence_invalid");
		const proofIds = new Set<string>();
		const instructionStart = input.indexOf(instruction);
		const usedRanges = [
			[instructionStart, instructionStart + instruction.length] as const,
		];
		const ranges = z
			.array(z.strictObject({ id: z.string(), evidence: change.instruction }))
			.parse("delegations" in result ? result.delegations : [])
			.map(({ id, evidence }) => {
				const start = input.indexOf(evidence);
				if (
					start < 0 ||
					input.lastIndexOf(evidence) !== start ||
					proofIds.has(id) ||
					usedRanges.some(([a, b]) => start < b && start + evidence.length > a)
				)
					rejectConsultation("invalid_delegation", "project_evidence_invalid");
				proofIds.add(id);
				usedRanges.push([start, start + evidence.length]);
				return { id, start, length: evidence.length };
			});
		return consultationChange.parse({
			actionRef: result.actionRef,
			...("planning" in result && result.planning
				? { planning: result.planning }
				: {}),
			...("registeredGoal" in result && result.registeredGoal
				? { registeredGoal: result.registeredGoal }
				: {}),
			instruction,
			inputRef: data.input.ref,
			targetRef: data.targetRef,
			folderRef: "folderRef" in result ? result.folderRef : null,
			optionRefs: "optionRefs" in result ? result.optionRefs : [],
			excerpts: "excerpts" in result ? result.excerpts : [],
			replace: "replace" in result ? result.replace : [],
			question: "question" in result ? result.question : null,
			delegations: ranges.map((r) => r.id),
			delegationRanges: ranges,
		});
	};
	return { schema, decode };
}
