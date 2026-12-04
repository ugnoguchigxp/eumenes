import { z } from "zod";
import type { Settings } from "../../domains/settings/contracts";
import {
	type ApplyKey,
	applyStructures,
	followRouteRules,
} from "./settings-structures";

/**
 * Deletions a row of the connection or model list saves at once, without the shared draft: each
 * applies to the saved document as it is now.
 */
export const rowDeleteOperations = {
	"settings.delete-connection": "schema:settings-delete-connection@1",
	"settings.delete-resource": "schema:settings-delete-resource@1",
	"settings.delete-key": "schema:settings-delete-key@1",
} as const;
export type RowDeleteOperation = keyof typeof rowDeleteOperations;

export const isRowDeleteOperation = (
	name: string,
): name is RowDeleteOperation => Object.hasOwn(rowDeleteOperations, name);

const connectionInput = z.strictObject({ connectionId: z.uuid() });
const resourceInput = z.strictObject({ resourceId: z.uuid() });

/** The document and keys a row deletion saves, and the structure it applied (for the receipt). */
export function rowDeletion(
	operation: RowDeleteOperation,
	saved: Settings,
	rawInput: unknown,
	hasStoredKey: (connectionId: string) => boolean,
): { document: Settings; keys: ApplyKey[]; structure?: string } {
	if (operation === "settings.delete-key") {
		const input = connectionInput.safeParse(rawInput);
		if (!input.success) throw new Error("invalid_input");
		const { connectionId } = input.data;
		if (!saved.connections.some((c) => c.id === connectionId))
			throw new Error("target_not_found");
		if (!hasStoredKey(connectionId)) throw new Error("no_stored_key");
		return {
			document: structuredClone(saved),
			keys: [{ connectionId, delete: true }],
		};
	}
	const structure =
		operation === "settings.delete-connection"
			? "structure:settings.delete-connection@1"
			: "structure:settings.delete-resource@1";
	const input = (
		operation === "settings.delete-connection" ? connectionInput : resourceInput
	).safeParse(rawInput);
	if (!input.success) throw new Error("invalid_input");
	const staged = applyStructures(saved, [{ structure, input: input.data }], []);
	followRouteRules(saved, staged.settings);
	return { document: staged.settings, keys: staged.keys, structure };
}
