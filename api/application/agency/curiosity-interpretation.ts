import type { Database } from "bun:sqlite";
import type { LlmPort } from "eumenes-agency";
import type { Graph, Proposal, Ref, Target } from "eumenes-curiosity/graph";
import { z } from "zod";
import { systemContext } from "../../infrastructure/system-context";

export type Material = { anchor: Target; source: Ref; draft: string };
const schema = z.strictObject({
	evidence: z.string(),
	conclusion: z.union([
		z.strictObject({
			decision: z.literal("propose"),
			predicate: z.string(),
			ifTrue: z.string(),
			ifFalse: z.string(),
		}),
		z.strictObject({ decision: z.enum(["refute", "hold"]) }),
	]),
	reason: z.string(),
});
export type Interpretation = {
	decision: "propose" | "refute" | "hold";
	source: Ref;
	reason: string;
	proposal?: Proposal;
};
export type CuriosityReasoning = {
	llm: LlmPort;
	// Only a bounded, authorized, unreviewed draft. The owner reserves the
	// model budget separately from the cost of any subsequent source read.
	material(db: Database, graph: Graph): Material | null;
	record(db: Database, interpretation: Interpretation): void;
};

export async function interpretPremise(
	llm: LlmPort,
	m: Material,
	signal: AbortSignal,
): Promise<Interpretation> {
	signal.throwIfAborted();
	const { source, anchor, draft } = m;
	if (!draft.trim() || draft.length > 8192) throw new Error("invalid_material");
	const result = await llm.complete(
		{
			purpose: "think",
			schema: schema as unknown as Parameters<LlmPort["complete"]>[0]["schema"],
			maxOutputTokens: 1600,
			system: systemContext("dialogue.contexts.agency.curiosity-premise", {}),
			prompt: JSON.stringify({ id: source.id, subject: anchor.subject, draft }),
		},
		signal,
	);
	signal.throwIfAborted();
	const { conclusion, evidence, reason } = schema.parse(result.value);
	if (evidence !== source.id || !reason.trim() || reason.length > 512)
		throw new Error("unsupported_basis");
	if (conclusion.decision !== "propose")
		return { decision: conclusion.decision, source, reason };
	const { decision, predicate, ifTrue, ifFalse } = conclusion;
	if (
		!predicate?.trim() ||
		!ifTrue?.trim() ||
		!ifFalse?.trim() ||
		ifTrue.trim() === ifFalse.trim() ||
		[predicate, ifTrue, ifFalse].some((s) => s.length > 256)
	)
		throw new Error("invalid_proposal");
	// The model cannot choose another subject, invent references, grant
	// permissions, assert a fact, or register a method.
	const target: Target = {
		subject: anchor.subject,
		predicate: predicate.trim(),
		kind: "boolean",
		...(anchor.period ? { period: anchor.period } : {}),
		...(anchor.condition ? { condition: anchor.condition } : {}),
	};
	const assumption = { kind: "boolean" as const, value: true };
	const proposal: Proposal = {
		target,
		anchor,
		basis: [source],
		assumption,
		alternatives: [
			{ id: "yes", prediction: assumption, decision: ifTrue },
			{
				id: "no",
				prediction: { kind: "boolean", value: false },
				decision: ifFalse,
			},
		],
	};
	return { decision, source, reason, proposal };
}
