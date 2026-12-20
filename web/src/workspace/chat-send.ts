import type { Dispatch, FormEvent, SetStateAction } from "react";
import type { useChatAttachments } from "./useChatAttachments";
import type {
	Addressee,
	RunViewing,
} from "../../../api/domains/dialogue/contracts";
import type { useSubmit } from "../domains/dialogue";
export type ChatDraft = { text: string; dictated: boolean };

/** The button and keyboard submission must agree, including when a rejected image has no preview. */
export function canSendChat(
	text: string,
	images: ReturnType<typeof useChatAttachments>,
	automaticInput: boolean,
	pending: boolean,
) {
	const carried = images.items.length + images.files.items.length;
	return (
		(carried > 0 || (!!text.trim() && !automaticInput)) &&
		!images.rejected &&
		!images.blocked &&
		!pending &&
		!images.busy &&
		!images.files.busy
	);
}

/** Accept exactly this draft; subsequent edits and added images survive the acknowledgement. */
export function chatSend(
	input: ChatDraft,
	setInput: Dispatch<SetStateAction<ChatDraft>>,
	images: ReturnType<typeof useChatAttachments>,
	submit: ReturnType<typeof useSubmit>,
	automaticInput: boolean,
	watchRun: (id: string) => void,
	/** The saved item the focused screen shows when the message is sent, if any. */
	viewing: () => RunViewing | undefined = () => undefined,
	/** The addressee the user saw when sending; the host refuses if it changed since. */
	addressee: () => Addressee | undefined = () => undefined,
	claimDraft: () => void = () => {},
) {
	return (event: FormEvent) => {
		event.preventDefault();
		if (!canSendChat(input.text, images, automaticInput, submit.isPending))
			return;
		const text = input.text.trim();
		const { files } = images;
		claimDraft();
		const fileSnapshot = [...files.items];
		// What is on screen now is what the message refers to, not what is shown after the upload.
		const shown = viewing();
		const sentTo = addressee();
		let fileIds: string[] = [];
		void images
			.sendImages(
				async (attachmentIds) => {
					const run = await submit.mutateAsync({
						text,
						attachmentIds,
						...(images.shot ? { withCapture: true } : {}),
						...(fileIds.length ? { fileIds } : {}),
						...(shown ? { viewing: shown } : {}),
						...(sentTo ? { addressee: sentTo } : {}),
					});
					files.clear(fileSnapshot);
					if (run?.id) watchRun(run.id);
					setInput((current) =>
						current === input ? { text: "", dictated: false } : current,
					);
					return { runId: run.id };
				},
				async () => {
					fileIds = await files.upload(fileSnapshot);
				},
				input,
			)
			.catch(() => {});
	};
}
