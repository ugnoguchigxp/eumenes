import { READ_NOTE, SHOW_NOTE } from "eumenes-agency/agenda";
import { z } from "zod";
import { systemContext } from "../../../infrastructure/system-context";
import type { AgentToolDefinition } from "../contracts";

export const NOTE_TOOL = "note";
export const noteInput = z.strictObject({
	id: z.string().min(1),
	action: z.enum(["read", "show"]),
});

export function legacyNoteAction(name: string) {
	if (name === READ_NOTE) return "read";
	if (name === SHOW_NOTE) return "show";
}

export function noteToolDefinition(readOnly: boolean): AgentToolDefinition {
	const input = readOnly
		? noteInput.extend({ action: z.literal("read") })
		: noteInput;
	const { $schema: _, ...parameters } = z.toJSONSchema(input);
	const read = systemContext("dialogue.contexts.agency.note-read", {});
	return {
		name: NOTE_TOOL,
		parameters,
		description: readOnly
			? read
			: `${read} ${systemContext("dialogue.contexts.agency.note-show", {})}`,
	};
}
