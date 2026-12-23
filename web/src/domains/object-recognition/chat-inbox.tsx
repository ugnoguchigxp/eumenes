import {
	createContext,
	useCallback,
	useContext,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from "react";
import type { EumenesClient } from "../../../../client";
import { artifactIdOf } from "../toolchain-artifacts/launcher";

type Attachment = Awaited<ReturnType<EumenesClient["recognitionAttach"]>>;

/** A saved chat attachment (a still with its detections) waiting for the chat input to take it. */
export type RecognitionChatImage = { attachment: Attachment; file: File };

type Inbox = {
	items: readonly RecognitionChatImage[];
	take(): RecognitionChatImage[];
};
const InboxContext = createContext<Inbox | null>(null);
const PushContext = createContext<
	((item: RecognitionChatImage) => void) | null
>(null);

/** The screen hands attachments to the chat input through this queue; the input drains it. */
export function RecognitionChatInbox({ children }: { children: ReactNode }) {
	const waiting = useRef<RecognitionChatImage[]>([]);
	const [items, setItems] = useState<readonly RecognitionChatImage[]>([]);
	const push = useCallback((item: RecognitionChatImage) => {
		waiting.current = [...waiting.current, item];
		setItems(waiting.current);
	}, []);
	const take = useCallback(() => {
		const taken = waiting.current;
		// Emptied at once, so that a second reader never gets the same images.
		waiting.current = [];
		if (taken.length) setItems(waiting.current);
		return taken;
	}, []);
	const inbox = useMemo(() => ({ items, take }), [items, take]);
	return (
		<PushContext value={push}>
			<InboxContext value={inbox}>{children}</InboxContext>
		</PushContext>
	);
}

function provided<T>(value: T | null): T {
	if (value === null) throw new Error("recognition_chat_inbox_missing");
	return value;
}
export const useRecognitionChatInbox = () => provided(useContext(InboxContext));
export const usePushRecognitionImage = () => provided(useContext(PushContext));

const workspaceArtifactId = "object-recognition.workspace";
/** The still the focused recognition tab shows, sent with a message so "this photo" has a referent. */
export function recognitionViewing(
	tab:
		| { kind: string; artifactRevisionId?: string; targetRef?: string }
		| null
		| undefined,
): { artifactRevisionId: string; targetRef: string } | undefined {
	return tab?.kind === "toolchain" &&
		tab.artifactRevisionId &&
		tab.targetRef &&
		artifactIdOf(tab.artifactRevisionId) === workspaceArtifactId
		? { artifactRevisionId: tab.artifactRevisionId, targetRef: tab.targetRef }
		: undefined;
}
