import { READ_NOTE, SHOW_NOTE } from "eumenes-agency/agenda";
import { z } from "zod";
import { systemContext } from "../../../infrastructure/system-context";
import type { AgentToolCall, AgentToolDefinition } from "../contracts";

export const NOTE_TOOL = "note";
export const SEARCH_NOTE_REF = "note-search-";
export const noteInput = z.strictObject({
	id: z.string().min(1),
	action: z.enum(["read", "show"]),
});
const searchInput = z.strictObject({
	action: z.literal("search"),
	query: z.string(),
	scope: z.enum(["conversation", "library"]).optional(),
});
export const noteCallInput = z.union([noteInput, searchInput]);

export function legacyNoteAction(name: string) {
	if (name === READ_NOTE) return "read";
	if (name === SHOW_NOTE) return "show";
}

export function ephemeralNoteCall(
	call: Pick<AgentToolCall, "name" | "arguments">,
) {
	if (call.name !== NOTE_TOOL && !legacyNoteAction(call.name)) return false;
	try {
		const args = JSON.parse(call.arguments) as {
			action?: unknown;
			id?: unknown;
		} | null;
		return (
			args?.action === "search" ||
			(typeof args?.id === "string" &&
				args.id.replace(/^note:/u, "").startsWith(SEARCH_NOTE_REF))
		);
	} catch {
		return false;
	}
}

export function noteToolDefinition(
	readOnly: boolean,
	search = !readOnly,
): AgentToolDefinition {
	const input = readOnly
		? noteInput.extend({ action: z.literal("read") })
		: search
			? z.strictObject({
					action: z.enum(["read", "show", "search"]),
					id: noteInput.shape.id.optional(),
					query: searchInput.shape.query.optional(),
					scope: searchInput.shape.scope,
				})
			: noteInput;
	const { $schema: _, ...parameters } = z.toJSONSchema(input);
	const read = systemContext("dialogue.contexts.agency.note-read", {});
	return {
		name: NOTE_TOOL,
		parameters,
		description: readOnly
			? read
			: [
					...(search
						? [systemContext("dialogue.contexts.agency.note-search", {})]
						: []),
					read,
					systemContext("dialogue.contexts.agency.note-show", {}),
				].join(" "),
	};
}
