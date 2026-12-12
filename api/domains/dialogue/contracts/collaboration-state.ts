import { z } from "zod";

const ref = z.string().min(1).max(256);
const revision = z.number().int().nonnegative();
const workVersionSchema = z.strictObject({ ref, revision, digest: ref });
const sources = z.array(ref).min(1).max(64);
const collaborationFactSchema = z.strictObject({
	id: ref,
	kind: z.enum(["condition", "decision", "assumption", "question"]),
	status: z.enum(["proposed", "confirmed", "rejected", "retracted"]),
	value: z.json(),
	sourceRefs: sources,
	supersedes: z.array(ref).max(64),
});
export const collaborationStateSchema = z.strictObject({
	stateSchemaVersion: z.literal(1),
	coreContractVersion: z.literal(1),
	packageVersion: ref,
	sessionId: ref,
	revision,
	sourceRevision: revision,
	work: workVersionSchema,
	facts: z.array(collaborationFactSchema).max(1000),
});
export const stateProposalSchema = z.strictObject({
	coreContractVersion: z.literal(1),
	sessionId: ref,
	epoch: revision,
	expectedRevision: revision,
	sourceRevision: revision,
	work: workVersionSchema,
	upserts: z.array(collaborationFactSchema).max(1000),
	removals: z.array(z.strictObject({ id: ref, sourceRefs: sources })).max(1000),
});
type WorkVersion = z.infer<typeof workVersionSchema>;
export type CollaborationFact = z.infer<typeof collaborationFactSchema>;
export type CollaborationState = z.infer<typeof collaborationStateSchema>;
export type StateHostContext = {
	sessionId: string;
	epoch: number;
	sourceRevision: number;
	work: WorkVersion;
	sources: ReadonlyArray<{
		ref: string;
		kind: "user" | "observation" | "assistant" | "host";
		active: boolean;
	}>;
};

/** Conditions are confirmed requirements, not self-reported outcomes. */
export const requirementValueSchema = z.strictObject({
	target: ref,
	check: z.record(z.string(), z.json()),
	dependsOn: z.array(ref).max(64),
});
export const completionRequestSchema = z.strictObject({
	intent: z.enum(["continue", "complete"]),
	reviewed: z.array(ref).max(64),
});
export type CompletionRequest = z.infer<typeof completionRequestSchema>;
export type ConditionEvidence = {
	id: string;
	sourceRefs: string[];
	status: "met" | "unmet" | "unverified";
	reason: string;
	observed?: number;
};
export type VerifiedEdit = {
	sessionId: string;
	epoch: number;
	sourceRevision: number;
	requestRef: string;
	work: WorkVersion;
	checks: ConditionEvidence[];
	complete: boolean;
};
