import { runRespond } from "eumenes-agency";
import { SET_QUIET } from "eumenes-agency/agenda";
import { MEMORY_REQUEST_TOOL, NOTE_TOOL } from "../../domains/dialogue";
import type { ConversationOperation } from "../../domains/dialogue/contracts";
import { developmentTool } from "./development-records";

type Reply = Awaited<ReturnType<typeof runRespond>>;

const replies = {
	record_goal: [
		"目標の記録を受け付けました。",
		"目標の記録を受け付けられませんでした。",
	],
	goal_register: ["目標を登録しました。", "目標を登録できませんでした。"],
	note_read: ["", "メモを読み取れませんでした。"],
	note_show: ["", "メモを表示できませんでした。"],
	development_update: ["", "この開発記録への依頼を受け付けられませんでした。"],
	quiet_speech: [
		"しばらく、こちらからの話しかけを控えます。",
		"話しかけを控える設定ができませんでした。",
	],
} as const;

export function unavailableOperation(
	operation: ConversationOperation,
): Pick<Reply, "text" | "ended" | "calls"> & { operationApplied: false } {
	return {
		text: replies[operation.action][1],
		ended: false,
		calls: [],
		operationApplied: false,
	};
}

function operationCall(operation: ConversationOperation, userText?: string) {
	switch (operation.action) {
		case "development_update":
			return {
				name: developmentTool.name,
				args: {
					id: operation.id,
					action: operation.change,
					...(operation.assignee ? { assignee: operation.assignee } : {}),
					...(operation.change === "revise" || operation.change === "continue"
						? { request: userText }
						: {}),
				},
			};
		case "quiet_speech":
			return { name: SET_QUIET, args: { scope: "speech", kind: "asked" } };
		case "note_read":
		case "note_show":
			return {
				name: NOTE_TOOL,
				args: {
					id: operation.id,
					action: operation.action === "note_read" ? "read" : "show",
				},
			};
		default:
			return { name: MEMORY_REQUEST_TOOL.name, args: operation };
	}
}

function applied(action: ConversationOperation["action"], content: string) {
	switch (action) {
		case "note_read":
			return content.startsWith("<メモ ");
		case "note_show":
			return content.startsWith("shown:");
		case "quiet_speech":
			return content.startsWith("done:");
		case "development_update":
			return content.startsWith("accepted:") || content.startsWith("recorded:");
		default: {
			try {
				const result: { accepted?: boolean; status?: string } =
					JSON.parse(content);
				return action === "record_goal"
					? result?.accepted === true
					: result?.status === "registered";
			} catch {
				return false;
			}
		}
	}
}

function developmentReply(
	change: Extract<
		ConversationOperation,
		{ action: "development_update" }
	>["change"],
	content: string,
) {
	if (content === "refused: development_preview_changed")
		return "プレビューの版が変わっています。現在の作品を開いて確認してください。";
	if (content.startsWith("accepted:"))
		return change === "revise"
			? "確認への回答を記録し、同じ作品の修正依頼を受け付けました。"
			: "前回の開発記録を引き継いで、同じ作品の作業を受け付けました。";
	if (content === "recorded: held") return "確認を保留として記録しました。";
	if (content === "recorded: confirmed")
		return "この版の確認結果を記録しました。";
	return replies.development_update[1];
}

/** Use the same ports as a model-issued tool call, before asking for any prose. */
export async function respondToOperation(
	input: Parameters<typeof runRespond>[0],
	operation: ConversationOperation,
	userText?: string,
): Promise<Reply & { operationApplied: boolean }> {
	const { name, args } = operationCall(operation, userText);
	if (!input.tools.tools.some((tool) => tool.name === name))
		return unavailableOperation(operation);
	const argumentsJson = JSON.stringify(args);
	const id = crypto.randomUUID();
	input.signal.throwIfAborted();
	const { content } = await input.tools.call(
		{ id, name, arguments: argumentsJson },
		input.signal,
	);
	input.signal.throwIfAborted();
	const calls = [{ name, arguments: argumentsJson, content }];
	if (operation.action === "development_update") {
		const operationApplied = applied(operation.action, content);
		return {
			text: developmentReply(operation.change, content),
			ended: false,
			calls,
			operationApplied,
		};
	}
	if (!applied(operation.action, content))
		return { ...unavailableOperation(operation), calls };
	if (operation.action !== "note_read")
		return {
			text: replies[operation.action][0],
			ended: false,
			calls,
			operationApplied: true,
		};
	const answer = await runRespond({
		...input,
		maxToolCalls: 0,
		messages: [
			...input.messages,
			{
				role: "assistant",
				content: "",
				tool_calls: [
					{
						id,
						type: "function",
						function: { name, arguments: argumentsJson },
					},
				],
			},
			{ role: "tool", tool_call_id: id, content },
		],
	});
	return { ...answer, calls, operationApplied: true };
}
