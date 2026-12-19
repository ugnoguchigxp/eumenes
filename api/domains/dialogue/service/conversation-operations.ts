import { z } from "zod";
import type {
	ConversationOperation,
	ConversationOperationContext,
} from "../contracts/conversation-operation";
import { conversationGoalInputs } from "./memory-tool";
import { noteInput } from "./note-tool";

const evidence = {
	authority: z.string().trim().min(1).max(500),
	contextRefs: z.array(z.string().min(1).max(160)).max(6).optional(),
	screenOnly: z.boolean().optional(),
};
const recordGoal = z.strictObject({
	choice: z.enum(["record_goal"]),
	...evidence,
	...conversationGoalInputs.record.shape,
});
const registerGoal = z.strictObject({
	choice: z.enum(["goal_register"]),
	...evidence,
	...conversationGoalInputs.register.shape,
});
const note = z.strictObject({
	choice: z.enum(["note_read", "note_show"]),
	...evidence,
	noteId: noteInput.shape.id,
});
const quietSpeech = z.strictObject({
	choice: z.enum(["quiet_speech"]),
	...evidence,
});
const question = z.strictObject({
	choice: z.enum(["clarify_operation"]),
	...evidence,
	say: z.string().trim().min(1).max(160),
});
const development = z.strictObject({
	choice: z.enum(["development_update"]),
	...evidence,
	developmentId: z.string().min(1).max(160),
	change: z.enum(["confirm", "hold", "revise", "continue"]),
	assignee: z
		.string()
		.max(160)
		.optional()
		.describe(
			"Explicitly requested Works assignee from the selected record's assignees; otherwise omit.",
		),
});
const decision = z.discriminatedUnion("choice", [
	recordGoal,
	registerGoal,
	note,
	quietSpeech,
	development,
	question,
]);

export type ConversationOperations = ConversationOperationContext & {
	goalRecording: boolean;
};

export function operationChoices(
	available: ConversationOperations | undefined,
	contextRefs: string[],
) {
	const choices = [];
	if (available?.goalRecording) choices.push(recordGoal);
	if (available?.goalRegistration) choices.push(registerGoal);
	if (available?.notes.length) {
		choices.push(
			note.extend({
				noteId: z.enum(available.notes.map(({ id }) => id)),
			}),
		);
	}
	if (available?.development?.length)
		choices.push(
			development.extend({
				developmentId: z.enum(available.development.map(({ id }) => id)),
				change: available.development.some(({ review }) => review)
					? development.shape.change
					: z.enum(["continue"]),
			}),
		);
	if (choices.length) choices.push(question);
	if (available?.quietSpeech) choices.push(quietSpeech);
	return choices.map((choice) =>
		contextRefs.length
			? choice.extend({
					contextRefs: z.array(z.enum(contextRefs)).max(6).optional(),
				})
			: choice,
	);
}

const operationNames = new Set<string>(
	decision.options.flatMap(({ shape }) => shape.choice.options),
);
export const isOperationChoice = (choice: string) => operationNames.has(choice);

function selectedOperation(
	decided: z.infer<typeof decision>,
	available: ConversationOperations,
): ConversationOperation | { question: string } | undefined {
	switch (decided.choice) {
		case "record_goal":
			return available.goalRecording
				? { action: decided.choice, what: decided.what, detail: decided.detail }
				: undefined;
		case "goal_register":
			return available.goalRegistration
				? {
						action: decided.choice,
						desiredState: decided.desiredState,
						quote: decided.authority,
						slot: decided.slot,
						priority: decided.priority,
					}
				: undefined;
		case "note_read":
		case "note_show":
			return available.notes.some(({ id }) => id === decided.noteId)
				? { action: decided.choice, id: decided.noteId }
				: undefined;
		case "quiet_speech":
			return available.quietSpeech ? { action: decided.choice } : undefined;
		case "development_update":
			return available.development?.some(
				({ id, review, assignees }) =>
					id === decided.developmentId &&
					(decided.change === "continue" || review !== undefined) &&
					(!decided.assignee ||
						((decided.change === "revise" || decided.change === "continue") &&
							assignees?.some((option) => option.id === decided.assignee))),
			)
				? {
						action: decided.choice,
						id: decided.developmentId,
						change: decided.change,
						...(decided.assignee ? { assignee: decided.assignee } : {}),
					}
				: undefined;
		case "clarify_operation":
			return { question: decided.say };
	}
}

export function parseOperationChoice(
	value: unknown,
	available: ConversationOperations | undefined,
) {
	const parsed = decision.safeParse(value);
	if (!parsed.success || !available) return undefined;
	const { authority, contextRefs, screenOnly } = parsed.data;
	const operation = selectedOperation(parsed.data, available);
	return operation && { operation, authority, contextRefs, screenOnly };
}
