import { runRespond } from "eumenes-agency";
import { MEMORY_REQUEST_TOOL, NOTE_TOOL } from "../../domains/dialogue";
import type { ConversationOperation } from "../../domains/dialogue/contracts";

type Reply = Awaited<ReturnType<typeof runRespond>>;

const replies = {
	record_goal: [
		"目標の記録を受け付けました。",
		"目標の記録を受け付けられませんでした。",
	],
	goal_register: ["目標を登録しました。", "目標を登録できませんでした。"],
	note_read: ["", "メモを読み取れませんでした。"],
	note_show: ["", "メモを表示できませんでした。"],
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

function noteOperation(operation: ConversationOperation) {
	return operation.action === "note_read" || operation.action === "note_show"
		? {
				id: operation.id,
				action: operation.action === "note_read" ? "read" : "show",
			}
		: null;
}

function applied(action: ConversationOperation["action"], content: string) {
	switch (action) {
		case "note_read":
			return content.startsWith("<メモ ");
		case "note_show":
			return content.startsWith("shown:");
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

/** Use the same ports as a model-issued tool call, before asking for any prose. */
export async function respondToOperation(
	input: Parameters<typeof runRespond>[0],
	operation: ConversationOperation,
): Promise<Reply & { operationApplied: boolean }> {
	const note = noteOperation(operation);
	const name = note ? NOTE_TOOL : MEMORY_REQUEST_TOOL.name;
	if (!input.tools.tools.some((tool) => tool.name === name))
		return unavailableOperation(operation);
	const args = JSON.stringify(note ?? operation);
	const id = crypto.randomUUID();
	input.signal.throwIfAborted();
	const { content } = await input.tools.call(
		{ id, name, arguments: args },
		input.signal,
	);
	input.signal.throwIfAborted();
	const calls = [{ name, arguments: args, content }];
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
					{ id, type: "function", function: { name, arguments: args } },
				],
			},
			{ role: "tool", tool_call_id: id, content },
		],
	});
	return { ...answer, calls, operationApplied: true };
}
