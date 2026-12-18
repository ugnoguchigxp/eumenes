import { confirmReport } from "../../../domains/conversation";
import { AttachmentImages } from "./AttachmentImages";
import type { EumenesClient } from "../../../../../client";
import type {
	Conversation,
	Message,
} from "../../../../../api/domains/conversation/contracts";
import {
	acceptedEmotion,
	type SpeechDelivery,
} from "../../../../../api/domains/delivery/contracts";
import {
	Fragment,
	type ReactNode,
	memo,
	useEffect,
	useMemo,
	useRef,
	useState,
	type RefObject,
} from "react";
import { emotionEmoji } from "./emotionEmoji";
import { renderSafeMarkdown } from "./markdownRenderer";
import { useMessageWindow } from "./useMessageWindow";

/** A thought line the conversation column draws. The agenda owns the values; this list only places them. */
type ThoughtLine = {
	id: string;
	at: number;
	kind: string;
	text: string;
};
const NO_THOUGHTS: readonly ThoughtLine[] = [];
const ANNOUNCE_LIMIT = 500;

/** A settled answer is announced in full; a very long one is cut with a pointer back to the text. */
function completionAnnouncement(text: string) {
	return text.length <= ANNOUNCE_LIMIT
		? `回答が完了しました。${text}`
		: `回答が完了しました。${text.slice(0, ANNOUNCE_LIMIT)}…続きは会話欄で確認できます。`;
}

const THOUGHT_MARK: Record<string, string> = {
	plan: "💭",
	drop: "💭",
	check: "💭",
	repeat: "💭",
	decline: "💭",
	research: "🔎",
	researched: "📝",
	profile: "🗓",
	quiet: "🤫",
	error: "⚠",
	return: "👋",
};
const THOUGHT_PREFIX: Record<string, string> = {
	plan: "+ ",
	drop: "- ",
};

/**
 * Each thought goes before the first message written after it; the newer ones follow the last message. While older
 * messages are folded away, the thoughts from that time are folded with them.
 */
export function placeThoughts(
	rows: readonly Pick<Message, "createdAt">[],
	thoughts: readonly ThoughtLine[],
	folded: boolean,
) {
	const before: ThoughtLine[][] = rows.map(() => []);
	const after: ThoughtLine[] = [];
	const times = rows.map((m) => Date.parse(m.createdAt));
	for (const thought of thoughts) {
		const index = times.findIndex((t) => t > thought.at);
		if (index === -1) after.push(thought);
		else if (index > 0 || !folded) before[index]!.push(thought);
	}
	return { before, after };
}

/** One thought of the agent: a plain dim line, not a bubble. */
const ThoughtRow = memo(function ThoughtRow({
	thought,
}: {
	thought: ThoughtLine;
}) {
	return (
		<p
			className="agency-thought"
			data-kind={thought.kind}
			title={new Date(thought.at).toLocaleTimeString("ja-JP")}
		>
			<span aria-hidden="true">{THOUGHT_MARK[thought.kind] ?? "💭"}</span>{" "}
			{THOUGHT_PREFIX[thought.kind] ?? ""}
			{thought.text}
		</p>
	);
});

export const MessageList = memo(function MessageList({
	conversation,
	thoughts,
	client,
	streaming,
	replayingId,
	onReplay,
	agentName,
	renderInsideMessage,
	renderFollowingMessage,
	renderHiddenMessage,
	editableId,
	editingId,
	editedIds,
	onEdit,
	onOpenResource,
	historyRef,
	followLatest,
}: {
	conversation: Conversation | undefined;
	/** The agent's thoughts, shown as plain lines between the messages by time (not bubbles, not read aloud). */
	thoughts?: readonly ThoughtLine[];
	client?: EumenesClient;
	streaming?: string;
	replayingId?: string | null;
	onReplay?: (message: Pick<Message, "id" | "text" | "runId">) => void;
	agentName?: string;
	renderInsideMessage?: (message: Message) => ReactNode;
	renderFollowingMessage?: (message: Message) => ReactNode;
	/** Shown in the place of an input the list does not display (`presentation: "artifact"`). */
	renderHiddenMessage?: (message: Message) => ReactNode;
	/** The latest utterance, while it can still be edited. */
	editableId?: string;
	/** The utterance the composer is editing: shown faded. */
	editingId?: string;
	/** Utterances sent again after an edit. */
	editedIds?: ReadonlySet<string>;
	onEdit?: () => void;
	/** A link to a resource (`eumenes://`) in an answer; such a link opens the resource, it never navigates. */
	onOpenResource?: (uri: string) => void;
	historyRef?: RefObject<HTMLDivElement | null>;
	/** Undefined preserves standalone manual pagination. */
	followLatest?: boolean;
}) {
	const assistantLabel = agentName || "Eumenes";
	// Streaming text is not announced; a settled answer is, once per message id.
	// Messages present on first load are history and stay silent.
	const messages = useMemo(() => {
		if (!conversation?.messages) return;
		const unique = new Map(
			conversation.messages
				.filter((m) => m.conversationId === conversation.id)
				.map((m) => [m.id, m]),
		);
		return unique.size === conversation.messages.length
			? conversation.messages
			: [...unique.values()];
	}, [conversation]);
	const lastAssistant = useMemo(
		() => messages?.findLast((message) => message.role === "assistant"),
		[messages],
	);
	const lastAssistantId = lastAssistant?.id ?? null;
	const lastAssistantText = lastAssistant?.text ?? "";
	const announced = useRef<string | null | undefined>(undefined);
	const [announcement, setAnnouncement] = useState<{
		id: string;
		text: string;
	} | null>(null);
	useEffect(() => {
		if (!conversation) return;
		if (announced.current === undefined) {
			announced.current = lastAssistantId;
			return;
		}
		if (streaming || !lastAssistantId || lastAssistantId === announced.current)
			return;
		announced.current = lastAssistantId;
		setAnnouncement({
			id: lastAssistantId,
			text: completionAnnouncement(lastAssistantText),
		});
	}, [conversation, lastAssistantId, lastAssistantText, streaming]);
	const { all, rows, hidden, showOlder, listRef } = useMessageWindow(
		conversation?.id,
		messages,
		!!streaming,
		historyRef,
		followLatest,
	);
	const rendered = useRef(new Set<string>());
	useEffect(() => {
		if (!client || !conversation) return;
		function confirm() {
			if (document.visibilityState !== "visible") return;
			for (const m of rows) {
				if (
					!m.hasReport ||
					m.role !== "assistant" ||
					m.presentation === "artifact"
				)
					continue;
				const key = JSON.stringify([m.conversationId, m.id]);
				if (rendered.current.has(key)) continue;
				const sent = confirmReport(client, m.conversationId, m.id, "displayed");
				if (sent) {
					rendered.current.add(key);
					void sent.then((ok) => {
						if (!ok) rendered.current.delete(key);
					});
				}
			}
		}
		confirm();
		document.addEventListener("visibilitychange", confirm);
		window.addEventListener("online", confirm);
		return () => {
			document.removeEventListener("visibilitychange", confirm);
			window.removeEventListener("online", confirm);
		};
	}, [rows, client, conversation]);
	const placed = useMemo(
		() => placeThoughts(rows, thoughts ?? NO_THOUGHTS, hidden > 0),
		[rows, thoughts, hidden],
	);
	return (
		<div className="messages" ref={listRef}>
			<output
				key={announcement?.id}
				className="visually-hidden"
				aria-live="polite"
			>
				{announcement?.text}
			</output>
			{hidden > 0 && (
				<button type="button" className="messages-older" onClick={showOlder}>
					さらに20件表示
				</button>
			)}
			{rows.map((message, index) => (
				<Fragment key={message.id}>
					{placed.before[index]?.map((thought) => (
						<ThoughtRow key={thought.id} thought={thought} />
					))}
					<MessageRow
						message={message}
						client={client}
						assistantLabel={assistantLabel}
						editing={message.id === editingId}
						replaying={message.id === replayingId}
						edited={!!editedIds?.has(message.id)}
						onReplay={onReplay}
						onEdit={message.id === editableId ? onEdit : undefined}
						onOpenResource={onOpenResource}
						renderInsideMessage={renderInsideMessage}
						renderFollowingMessage={renderFollowingMessage}
						renderHiddenMessage={renderHiddenMessage}
					/>
				</Fragment>
			))}
			{placed.after.map((thought) => (
				<ThoughtRow key={thought.id} thought={thought} />
			))}
			{!all.length && !streaming && (
				<p className="empty">
					まだ会話はありません。声か文字で話しかけてください。
				</p>
			)}
			{streaming && (
				<article className="message message-assistant" aria-busy="true">
					<small>{assistantLabel}</small>
					<p>{streaming}</p>
				</article>
			)}
		</div>
	);
});

/** One input or answer; `onEdit` is given only to the editable one. It re-renders only when its own props change, so a streamed token does not touch the settled rows. */
const MessageRow = memo(function MessageRow({
	message,
	client,
	assistantLabel,
	editing,
	replaying,
	edited,
	onReplay,
	onEdit,
	onOpenResource,
	renderInsideMessage,
	renderFollowingMessage,
	renderHiddenMessage,
}: {
	message: Message;
	client?: EumenesClient;
	assistantLabel: string;
	editing: boolean;
	replaying: boolean;
	edited: boolean;
	onReplay?: (message: Pick<Message, "id" | "text" | "runId">) => void;
	onEdit?: () => void;
	onOpenResource?: (uri: string) => void;
	renderInsideMessage?: (message: Message) => ReactNode;
	renderFollowingMessage?: (message: Message) => ReactNode;
	renderHiddenMessage?: (message: Message) => ReactNode;
}) {
	if (message.presentation === "artifact")
		return <>{renderHiddenMessage?.(message)}</>;
	const transcript = message.attribution?.namespace === "live-voice";
	return (
		<>
			<article
				className={`message message-${message.role}${editing ? " message-editing" : ""}`}
			>
				<small className="message-author">
					{(!transcript ? message.attribution?.displayName : undefined) ??
						(message.role === "user" ? "あなた" : assistantLabel)}
					{message.role === "assistant" && (
						<EmotionIcon delivery={message.delivery} />
					)}
				</small>
				{transcript && <small>{message.attribution?.displayName}</small>}
				{message.role === "assistant" && onReplay && (
					<button
						type="button"
						className="message-replay"
						aria-label={replaying ? "読み上げを停止" : "読み上げ直す"}
						title={replaying ? "読み上げを停止" : "読み上げ直す"}
						aria-pressed={replaying}
						onClick={() => onReplay(message)}
					>
						<svg
							viewBox="0 0 24 24"
							width="16"
							height="16"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
							aria-hidden="true"
						>
							{replaying ? (
								<rect x="6" y="6" width="12" height="12" rx="1.5" />
							) : (
								<>
									<path d="M11 5 6 9H3v6h3l5 4z" />
									<path d="M15.5 8.5a5 5 0 0 1 0 7" />
									<path d="M18.5 5.5a9 9 0 0 1 0 13" />
								</>
							)}
						</svg>
					</button>
				)}
				{client && message.attachments?.length ? (
					<AttachmentImages client={client} attachments={message.attachments} />
				) : null}
				{onEdit && (
					<button
						type="button"
						className="message-edit"
						aria-label="編集"
						title="編集"
						onClick={onEdit}
					>
						<svg
							viewBox="0 0 24 24"
							width="16"
							height="16"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
							aria-hidden="true"
						>
							<path d="M12 20h9" />
							<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
						</svg>
					</button>
				)}
				{message.role === "assistant" ? (
					<MarkdownContent
						text={message.displayText ?? message.text}
						collapseCode={message.displayText !== undefined}
						onOpenResource={onOpenResource}
					/>
				) : (
					<p>{message.text}</p>
				)}
				{edited && <small className="message-edited">編集済み</small>}
				{renderInsideMessage?.(message)}
			</article>
			{renderFollowingMessage?.(message)}
		</>
	);
});

const RESOURCE_LINK = /^eumenes:/i;

const MarkdownContent = memo(function MarkdownContent({
	text,
	collapseCode,
	onOpenResource,
}: {
	text: string;
	collapseCode?: boolean;
	onOpenResource?: (uri: string) => void;
}) {
	const html = useMemo(
		() => renderSafeMarkdown(text, collapseCode),
		[text, collapseCode],
	);
	return (
		// Links are handled by delegation: the HTML is a string, so it has no handlers of its own.
		// eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
		<div
			className="markdown-content"
			onClick={(event) => {
				if (!(event.target instanceof Element)) return;
				const href = event.target.closest("a")?.getAttribute("href");
				if (!href || !RESOURCE_LINK.test(href)) return;
				event.preventDefault();
				onOpenResource?.(href);
			}}
			dangerouslySetInnerHTML={{ __html: html }}
		/>
	);
});

function EmotionIcon({ delivery }: { delivery?: SpeechDelivery }) {
	const emotion = delivery ? acceptedEmotion(delivery) : null;
	if (!emotion) return null;
	const { emoji, label } = emotionEmoji[emotion];
	return (
		<span
			className="message-emotion"
			data-emotion={emotion}
			data-emotion-source={delivery?.source}
			// Emoji is text and has no image URL.
			// eslint-disable-next-line jsx-a11y/prefer-tag-over-role
			role="img"
			aria-label={label}
			title={label}
		>
			{emoji}
		</span>
	);
}
