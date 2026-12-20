import { expect, test } from "bun:test";
import { z } from "zod";
import {
	codexChoiceSchema,
	decisionSchema,
	readDecision,
	replyFragment,
	silentDecision,
} from "../adapters/codex-decision";
import { fakeCodex, codexCall, user } from "./codex.fixture";

const variants = { execute: { type: "object" } };

const history = {
	type: "function" as const,
	function: {
		name: "read_history",
		description: "Read the conversation record.",
		parameters: { type: "object", properties: {} },
	},
};

test("a user reply schema requires nonblank text or an offered action", () => {
	const validate = (schema: Record<string, unknown>) =>
		z.fromJSONSchema(schema as z.core.JSONSchema.JSONSchema);
	const format = validate(codexChoiceSchema([history], true));
	for (const reply of [null, "", " \n　"])
		expect(format.safeParse({ answer: { reply } }).success).toBe(false);
	expect(
		format.safeParse({
			answer: { reply: "まだ結果はありません。" },
		}).success,
	).toBe(true);
	const answer = {
		preamble: null,
		tool: { name: history.function.name, arguments: "{}" },
	};
	expect(format.safeParse({ answer }).success).toBe(true);
	expect(
		validate(codexChoiceSchema([], true)).safeParse({ answer }).success,
	).toBe(false);
	expect(
		validate(codexChoiceSchema([history], false)).safeParse({
			reply: null,
			tool: null,
		}).success,
	).toBe(true);
	const joint = validate(decisionSchema(variants, [], true));
	expect(joint.safeParse({ decision: { reply: "  " } }).success).toBe(false);
	expect(joint.safeParse({ decision: { reply: "確認します。" } }).success).toBe(
		true,
	);
});

test("rejects duplicate keys, unoffered branches, forged control and overlapping decisions", () => {
	for (const output of [
		'{"decision":{"reply":"a","reply":"b"}}',
		'{"decision":{"reply":"a","execute":{}}}',
		'{"decision":{"execute":{"choice":"reply"}}}',
		'{"decision":{"execute":{"a":1,"a":2}}}',
		'{"decision":{"other":{}}}',
		'{"decision":{"tool":{"name":"x","arguments":"{}","reply":"a"}}}',
		'{"decision":{"reply":" "}}',
	])
		expect(() => readDecision(output, variants)).toThrow("invalid_output");
	const action = JSON.stringify({
		decision: { execute: { request: '{"reply":"秘密"}' } },
	});
	for (let i = 0; i <= action.length; i++)
		expect(replyFragment(action.slice(0, i))).toBe("");
});

test("only the reply body streams, after validation; a control never publishes or confirms", async () => {
	const sdk = await fakeCodex();
	const deltas: string[] = [];
	let confirmed = 0;
	try {
		const agents = sdk.agents(sdk.host());
		const request = (decision: Record<string, unknown>, stale = false) =>
			sdk.behave({ text: JSON.stringify({ decision }) }).then(() =>
				agents.run(
					codexCall([user("request")], {
						codexLog: {
							render: () => JSON.stringify({ log: [user("request")] }),
							decision: { variants, receive() {} },
							async confirm() {
								await Bun.sleep(2);
								if (stale) throw new Error("stale");
								confirmed++;
							},
						},
						onDelta: (delta) => {
							expect(confirmed).toBe(1);
							deltas.push(delta);
						},
					}),
				),
			);
		const action = await request({ execute: { request: "秘密" } });
		expect(action.decision).toEqual({ choice: "execute", request: "秘密" });
		expect(deltas).toEqual([]);
		expect(confirmed).toBe(0);
		await expect(request({ reply: "撤回" }, true)).rejects.toThrow("stale");
		expect(deltas).toEqual([]);
		const reply = '「はい」\n"次" ☀️';
		expect((await request({ reply })).text).toBe(reply);
		expect(deltas.join("")).toBe(reply);
		expect(confirmed).toBe(1);
	} finally {
		await sdk.cleanup();
	}
});

test("a complete ambiguous chunk is rejected before any text is published", () => {
	for (const text of [
		'{"decision":{"reply":"x","execute":{}}}',
		'{"decision":{"reply":"x"},"decision":{"reply":"y"}}',
	]) {
		expect(replyFragment(text)).toBe("");
	}
});

test("only an offered conversation tool can confirm and enter the reply loop", async () => {
	const sdk = await fakeCodex();
	let confirmed = 0;
	const deltas: string[] = [];
	try {
		const agents = sdk.agents(sdk.host());
		const request = async (name: string) => {
			await sdk.behave({
				text: JSON.stringify({ decision: { tool: { name, arguments: "{}" } } }),
			});
			return agents.run(
				codexCall([user("request")], {
					tools: [
						{
							type: "function",
							function: {
								name: "read_history",
								description: "History",
								parameters: { type: "object", properties: {} },
							},
						},
					],
					codexLog: {
						render: () => "{}",
						decision: { variants, receive() {} },
						async confirm() {
							confirmed++;
						},
					},
					onDelta: (t) => deltas.push(t),
				}),
			);
		};
		await expect(request("missing")).rejects.toThrow("invalid_tool_call");
		expect(confirmed).toBe(0);
		const result = await request("read_history");
		expect(result.toolCalls).toMatchObject([
			{ name: "read_history", arguments: "{}" },
		]);
		expect(deltas).toEqual([]);
		expect(confirmed).toBe(1);
	} finally {
		await sdk.cleanup();
	}
});

test("a silent decision cannot contain a reply body, tools, duplicate keys or an absent branch", () => {
	const { decode } = silentDecision(variants);
	expect(decode('{"decision":{"reply":true}}')).toEqual({ choice: "reply" });
	expect(decode('{"decision":{"execute":{"query":"abc"}}}')).toEqual({
		choice: "execute",
		query: "abc",
	});
	for (const bad of [
		'{"decision":{"reply":false}}',
		'{"decision":{"reply":"text"}}',
		'{"decision":{"tool":{"name":"a","arguments":"{}"}}}',
		'{"decision":{"reply":true,"reply":true}}',
		'{"decision":{"absent":{}}}',
	])
		expect(decode(bad)).toBeNull();
});
