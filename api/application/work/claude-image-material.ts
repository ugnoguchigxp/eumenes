import type { Host } from "../../domains/claude-code";
import type { DialogueService } from "../../domains/dialogue";
import type { ScratchStore } from "../../domains/scratch";
import { scratchUri } from "../../domains/scratch";

const formats = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
} as const;

export function claudeImageMaterial(
	scratch: ScratchStore,
	dialogue: Pick<DialogueService, "resourceLedger">,
): NonNullable<Host["imageInTransaction"]> {
	return (db, conversationId, reference) => {
		if (
			reference.kind !== "resource" ||
			reference.ref !== scratchUri(reference.id)
		)
			return undefined;
		const resource = dialogue.resourceLedger?.byUriInTransaction(
			db,
			conversationId,
			reference.ref,
		);
		const item = scratch.get(reference.id);
		if (
			!resource ||
			resource.forgottenAt ||
			!item ||
			item.internal ||
			item.origin !== "attached" ||
			item.conversationId !== conversationId ||
			new Date(item.createdAt).toISOString() !== reference.revision ||
			item.bytes > 3 * 1024 * 1024
		)
			return undefined;
		const format = Object.hasOwn(formats, item.mime)
			? formats[item.mime as keyof typeof formats]
			: undefined;
		const file = format && scratch.file(item.id);
		return file && format
			? { path: file.path, digest: item.digest, format }
			: undefined;
	};
}
