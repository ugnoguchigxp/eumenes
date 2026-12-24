import { getLogger } from "../../../infrastructure/logger";
import {
	markInput,
	type InputOrigin,
} from "../../../infrastructure/model-input";
import { estimateTextTokens, estimateMessageTokens } from "../../inference";
import { exchangeEnd } from "../../../infrastructure/context-budget";
import { imageReferenceText } from "../../conversation";
import type { ChatMessage } from "./context";
import { withLastMessage, type ConversationPrefix } from "./conversation-input";
import { INPUT_HEADINGS, dataText, joinSections, section } from "./input-text";
import { stateText } from "./state-text";

const log = getLogger("dialogue");

/** Splits the stable history from the current turn while keeping the opening memory and summary together. */
export function answerSessionContext(
	{
		messages,
		separateMemory,
	}: Pick<ConversationPrefix, "messages" | "separateMemory">,
	preserveHistory = separateMemory,
) {
	const joinsLast =
		!separateMemory && messages.length > 1 && messages.at(-1)!.role === "user";
	const historyCount = messages.length - 1 - (joinsLast ? 1 : 0);
	const historyRoles = messages
		.slice(1, 1 + historyCount)
		.map((message) => message.role);
	const protectedCount =
		historyCount > 0 && messages[1]!.content.startsWith(INPUT_HEADINGS.memory)
			? separateMemory
				? 1
				: exchangeEnd(historyRoles, 0, historyCount)
			: 0;
	return {
		instructionCount: 1,
		historyCount,
		...(protectedCount ? { protectedCount } : {}),
		...(preserveHistory ? { preserveHistory: true as const } : {}),
	};
}

/** Draw the answering call's State, notice and latest words, with attribution at the renderer's offsets. */
export function answerMessages(
	prefix: ConversationPrefix,
	input: {
		stateLines: string[];
		self?: import("./agent-self").SelfContext;
		askedRequest?: string;
		agencyLines: string[];
		media: readonly { line: string }[];
		diagnostics: readonly { line: string }[];
		notice: readonly string[];
		texts: readonly string[];
		attachments: Pick<ChatMessage, "attachments" | "sourceMessageId">;
		trace?: { nowMs: number; noticeId?: string; origins?: InputOrigin[] };
	},
) {
	const { agencyLines, diagnostics, media, trace } = input;
	const stateLines = [...input.stateLines];
	if (input.askedRequest)
		stateLines.push(
			`- 直前の質問が確認している依頼 ${dataText(input.askedRequest)}`,
		);
	const { sourceMessageId, attachments } = input.attachments;
	const historyImages = prefix.imageReferencesByMessage;
	if (sourceMessageId && attachments?.length) {
		stateLines.push(
			imageReferenceText(
				[
					{
						messageId: sourceMessageId,
						attachmentIds: attachments.map(({ id }) => id),
					},
				],
				"今回の実画像（添付順）",
			),
		);
	} else if (input.texts.length && historyImages?.size) {
		stateLines.push("今回の実画像: なし");
		const previousReply = prefix.recent.findLast((u) => u.speaker === "agent");
		const references = previousReply?.messageId
			? historyImages.get(previousReply.messageId)
			: undefined;
		if (references)
			stateLines.push(
				imageReferenceText(
					references.map(({ messageId, attachmentIds }) => ({
						messageId,
						attachmentIds,
					})),
					"直前の返答に対応する添付画像",
				),
			);
	}
	const mediaLines = media.length
		? ["受領した生成画像:", ...media.map(({ line }) => line)]
		: [];
	const diagnosticLines = diagnostics.map(({ line }) => line);
	const assembled = [
		...stateLines,
		...agencyLines,
		...mediaLines,
		...diagnosticLines,
	];
	if (input.self) {
		const own = input.self;
		const admitted = new Set<string>();
		for (const line of own.lines) {
			if (estimateTextTokens(stateText([...assembled, line])) <= 1800) {
				assembled.push(line);
				admitted.add(line);
			}
		}
		if (own.facts) {
			const facts = own.facts;
			facts.facts = facts.facts.filter((f) =>
				admitted.has(own.byRef.get(f.ref)!),
			);
			if (own.imageLine && !admitted.has(own.imageLine)) own.labels = {};
		}
	}
	const state = stateText(assembled);
	const notice = section(INPUT_HEADINGS.notice, input.notice);
	const words = input.texts.map(dataText);
	const user = section(INPUT_HEADINGS.user, words);
	const sections = [state, notice, user];
	const messages = withLastMessage(prefix, sections, input.attachments);
	if (trace) {
		const last = messages.at(-1)!;
		let from = last.content.length - joinSections(sections).length;
		if (state) {
			markInput(
				last,
				{ kind: "state", at: new Date(trace.nowMs).toISOString() },
				from,
				from + state.length,
			);
			if (agencyLines.length) {
				const start =
					from +
					INPUT_HEADINGS.state.length +
					1 +
					stateLines.reduce((n, line) => n + line.length + 1, 0);
				markInput(
					last,
					{ kind: "agency" },
					start,
					start + agencyLines.join("\n").length,
				);
			}
			from += state.length + 2;
		}
		if (notice) {
			markInput(
				last,
				{ kind: "notice", id: trace.noticeId },
				from,
				from + notice.length,
			);
			from += notice.length + 2;
		}
		if (user) {
			from += INPUT_HEADINGS.user.length + 1;
			for (const [index, word] of words.entries()) {
				markInput(
					last,
					trace.origins?.[index] ?? { kind: "user" },
					from,
					from + word.length,
				);
				from += word.length + 1;
			}
		}
	}
	log.debug("dialogue.context_measured", {
		kind: "estimated_tokens",
		count: estimateMessageTokens(messages),
	});
	return messages;
}
