import { z } from "zod";
import { readToolInputs } from "../../capabilities";
import {
	operationChoices,
	type ConversationOperations,
} from "./conversation-operations";

const sourceSchema = z.string().min(1).max(160);
const querySchema = z.string().trim().min(1).max(200);
const evidenceFields = {
	authority: z.string().trim().min(1).max(1000),
	contextRefs: z.array(sourceSchema).max(6).optional(),
	screenOnly: z.boolean().optional(),
};
const openArtifact = z.strictObject({
	choice: z.enum(["open_artifact"]),
	basis: z.enum(["user", "proposal"]),
	basisRef: sourceSchema.optional(),
	query: querySchema,
	...evidenceFields,
});
const readResult = z.strictObject({
	choice: z.enum(["read_screen_result"]),
	query: querySchema,
	...evidenceFields,
});
const intent = z.strictObject({
	choice: z.enum(["execute", "ask"]),
	kind: z.enum(["development", "research", "feature"]),
	...evidenceFields,
	basis: z.enum(["user", "proposal", "answer"]),
	basisRef: sourceSchema.optional(),
	request: z.string().trim().min(1).max(8000),
	assignee: z.string().trim().min(1).max(160).optional(),
	query: querySchema.optional(),
	lookupOnly: z.boolean().optional(),
	resources: z
		.array(z.string().regex(/^a[0-9]+$/))
		.max(8)
		.optional(),
	diagnosticRef: z
		.string()
		.regex(/^e[0-9]+$/)
		.optional(),
	say: z.string().trim().min(1).max(160).optional(),
});
const reply = z.strictObject({ choice: z.enum(["reply"]) });
const historyLookup = z.strictObject({
	choice: z.enum(["lookup_history"]),
	query: readToolInputs.read_history.shape.query,
});
export const action = z.union([openArtifact, readResult, intent]);

const project = z.strictObject({
	choice: z.enum(["project"]),
	authority: evidenceFields.authority,
});

export function intentChoices(
	refs: string[],
	historyRead: boolean,
	operations: ConversationOperations | undefined,
	projects = false,
) {
	const refsField = refs.length
		? { contextRefs: z.array(z.enum(refs)).max(6).optional() }
		: {};
	const artifactDecision = openArtifact
		.omit({ contextRefs: true })
		.extend(refsField);
	const workDecision = intent.omit({ contextRefs: true }).extend(refsField);
	return z.union([
		reply,
		...(projects ? [project] : []),
		...(historyRead ? [] : [historyLookup]),
		artifactDecision,
		readResult.omit({ contextRefs: true }).extend(refsField),
		workDecision,
		...operationChoices(operations, refs),
	]);
}

export function developmentSchema(available: ConversationOperations) {
	return z.toJSONSchema(z.union([reply, ...operationChoices(available, [])]));
}
