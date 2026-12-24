import { expect, test } from "bun:test";
import { firstReply } from "../service/first-reply";
import { MEMORY_REQUEST_TOOL } from "../service/memory-tool";
import { noteToolDefinition } from "../service/note-tool";

const tool = (name: string, args: object) => ({
	id: "one",
	name,
	arguments: JSON.stringify(args),
});

function fixture(emotion = false) {
	const output: string[] = [];
	const selected = firstReply(() => {}, emotion);
	const request = () =>
		selected.request(
			[{ role: "system", content: "test" }],
			[
				MEMORY_REQUEST_TOOL,
				noteToolDefinition(true),
				{ name: "delegate", description: "", parameters: {} },
			],
		);
	const first = request();
	async function complete(calls: ReturnType<typeof tool>[]) {
		return first.complete(
			async (delta) => {
				delta("未確定");
				return {
					receipt: {
						requestId: "r",
						attemptId: "a",
						value: "未確定",
						toolCalls: calls,
					},
					messages: [],
				};
			},
			(text) => output.push(text),
			false,
			async () => {
				output.push("accepted");
			},
		);
	}
	return { complete, first, request, output, selected };
}

test("the initial read can only list goals and drops any accompanying speech", async () => {
	const f = fixture();
	expect(f.first.tools.map((t) => t.name)).toEqual([
		"memory",
		"note",
		"request_intake",
	]);
	await f.complete([tool("memory", { action: "goal_list" })]);
	expect(f.output).toEqual(["accepted"]);
	expect(f.selected.completed()).toBeFalse();
	expect(f.request().tools.map((t) => t.name)).toEqual(["memory", "note"]);
});

test("a buffered provider publishes only its validated final reply, never earlier provisional text", async () => {
	const f = fixture();
	await f.first.complete(
		async (emit) => {
			emit("破棄された途中出力");
			return {
				receipt: { requestId: "r", attemptId: "a", value: "確定した回答" },
				messages: [],
			};
		},
		(text) => f.output.push(text),
		false,
		async () => {
			f.output.push("accepted");
		},
	);
	expect(f.output).toEqual(["accepted", "確定した回答"]);
});

test.each([true, false])(
	"a stripped emoji cannot admit an empty reply, exclusive=%s",
	async (exclusive) => {
		const f = fixture(true);
		const mark = "🤔";
		const result = f.first.complete(
			async (emit) => {
				emit(mark.slice(0, 1));
				emit(mark.slice(1));
				return {
					receipt: { requestId: "r", attemptId: "a", value: mark },
					messages: [],
				};
			},
			(text) => f.output.push(text),
			exclusive,
			async () => {
				f.output.push("accepted");
			},
		);
		await expect(result).rejects.toThrow("chat_output_empty");
		expect(f.output).toEqual([]);
	},
);

test("the first spoken character admits a streamed reply once, without waiting for the end", async () => {
	const f = fixture(true);
	const mark = "💡";
	await f.first.complete(
		async (emit) => {
			emit(mark);
			await Promise.resolve();
			expect(f.output).toEqual([]);
			emit("青");
			await Promise.resolve();
			expect(f.output).toEqual(["accepted", mark + "青"]);
			return {
				receipt: { requestId: "r", attemptId: "a", value: mark + "青" },
				messages: [],
			};
		},
		(text) => f.output.push(text),
		true,
		async () => {
			f.output.push("accepted");
		},
	);
	expect(f.output).toEqual(["accepted", mark + "青"]);
});

test("neither a forged action nor mixed output authorizes work or changes the visible screen", async () => {
	for (const calls of [
		[tool("memory", { action: "goal_register" })],
		[tool("memory", { action: "goal_list", quote: "付加情報" })],
		[tool("note", { action: "show", id: "1" })],
		[tool("note", { action: "search", query: "未提供の検索" })],
		[tool("delegate", {})],
		[{ ...tool("request_intake", {}), arguments: "{broken" }],
		[tool("request_intake", { action: "edit" })],
		[tool("request_intake", {}), tool("note", { action: "read", id: "1" })],
	]) {
		const f = fixture();
		await expect(f.complete(calls)).rejects.toThrow("invalid_output");
		expect(f.output).toEqual([]);
		expect(f.selected.completed()).toBeFalse();
	}
});

test("an inference failure before the acceptance commit cannot release a buffered fragment later", async () => {
	const f = fixture();
	const gate = Promise.withResolvers<void>();
	const entered = Promise.withResolvers<void>();
	const completed = f.first.complete(
		async (delta) => {
			delta("未確定");
			throw Error("failed");
		},
		(text) => f.output.push(text),
		true,
		async () => {
			entered.resolve();
			await gate.promise;
		},
	);
	await entered.promise;
	gate.resolve();
	await expect(completed).rejects.toThrow("failed");
	expect(f.output).toEqual([]);
});
