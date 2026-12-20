import { memo, useEffect, useMemo, type ComponentProps } from "react";
import type { EumenesClient } from "../../../client";
import { MessageList } from "../components/domains/conversation/MessageList";
import { useRunProgress } from "../domains/dialogue";

/**
 * Owns the streamed-token subscription: each token re-renders only this list,
 * not the workspace that holds the rest of the conversation screen.
 */
export const LiveMessageList = memo(function LiveMessageList({
	client,
	activeRunId,
	awaitingInput,
	announcement,
	followLatestIfPinned,
	...list
}: Omit<ComponentProps<typeof MessageList>, "streaming"> & {
	client: EumenesClient;
	activeRunId: string | undefined;
	awaitingInput?: boolean;
	announcement?: string | null;
	followLatestIfPinned: () => void;
}) {
	const streaming = useRunProgress(client, activeRunId);
	const messages = list.conversation?.messages;
	const adopted = useMemo(
		() =>
			messages?.some(
				(message) =>
					message.role === "assistant" && message.runId === activeRunId,
			),
		[messages, activeRunId],
	);
	const messageCount = list.conversation?.messages.length ?? 0;
	const lastThought = list.thoughts?.at(-1)?.id;
	const visibleText = adopted || awaitingInput ? "" : streaming;
	useEffect(() => {
		followLatestIfPinned();
	}, [
		messageCount,
		lastThought,
		activeRunId,
		announcement,
		visibleText,
		followLatestIfPinned,
	]);
	return <MessageList client={client} streaming={visibleText} {...list} />;
});
