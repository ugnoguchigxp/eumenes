import { expect, test } from "bun:test";
import { z } from "zod";
import { waitFor } from "../../../infrastructure/wait-for";
import {
	codexChoiceSchema,
	decisionSchema,
	readDecision,
	replyFragment,
	silentDecision,
} from "../adapters/codex-decision";
import { fakeCodex, codexCall, user } from "./codex.fixture";
import { codexReplyPrefix } from "../adapters/cloud-agent-codex";

const variants = { execute: { type: "object" } };

test("a confirmed direct reply prepares its own reset once, without an intake or another turn", async () => {
	const sdk = await fakeCodex();
	try {
		const agents = sdk.agents(sdk.host());
		async function run(
			id: string,
			decision: Record<string, unknown>,
			stale = false,
		) {
			await sdk.behave({ text: JSON.stringify({ decision }) });
			return agents.run(
				codexCall([user(id)], {
					connectionId: "test",
					requestId: id,
					codexDialogue: { stage: "reply", conversationId: "one" },
					codexLog: {
						render: () => JSON.stringify({ log: [user(id)] }),
						decision: { variants, receive() {} },
						async confirm() {
							if (stale) throw Error("stale");
						},
					},
				}),
			);
		}
		expect((await run("first", { reply: "first answer" })).text).toBe(
			"first answer",
		);
		await waitFor(async () => (await sdk.of("thread/revert")).length === 1, {
			timeout: 1500,
		});
		expect(await sdk.of("turn/start")).toHaveLength(1);
		await run("second", { execute: { request: "work" } });
		const calls = await sdk.of("turn/start");
		expect(calls).toHaveLength(2);
		expect(calls[1]!.params.threadId).toBe(calls[0]!.params.threadId);
		expect(JSON.stringify(calls[1]!.params.input)).not.toContain(
			"first answer",
		);
		expect(await sdk.of("thread/revert")).toHaveLength(1);
		await expect(run("stale", { reply: "revoked" }, true)).rejects.toThrow(
			"stale",
		);
		expect(await sdk.of("thread/revert")).toHaveLength(2);
		expect(await sdk.of("turn/start")).toHaveLength(3);
	} finally {
		await sdk.cleanup();
	}
});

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

test("the first reply requires a body beyond any stripped emotion marker, unless it calls a tool", () => {
	const schema = decisionSchema({}, [history], true, ["🙂", "😄"]);
	const format = z.fromJSONSchema(schema as z.core.JSONSchema.JSONSchema);
	for (const reply of ["", "　", "🙂", "　😄️　"])
		expect(format.safeParse({ decision: { reply } }).success).toBeFalse();
	for (const reply of ["🙂赤", "😄️ 1", "赤", "0", "OK"])
		expect(format.safeParse({ decision: { reply } }).success).toBeTrue();
	expect(
		format.safeParse({
			decision: { tool: { name: history.function.name, arguments: "{}" } },
		}).success,
	).toBeTrue();
	const plain = z.fromJSONSchema(
		decisionSchema({}, [], true) as z.core.JSONSchema.JSONSchema,
	);
	expect(plain.safeParse({ decision: { reply: "🙂" } }).success).toBeTrue();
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

test("each chunk boundary preserves escapes and checks the rest of a joint reply before publication", () => {
	const text = String.raw`{ "decision": { "reply": "文\n\t\uD83D\uDE00\"次\\末🙂" } }`;
	const cursor = { units: 0, text: "" };
	for (let i = 1; i <= text.length; i++) {
		const piece = text.slice(0, i);
		const visible = codexReplyPrefix(
			replyFragment(piece, cursor.units),
			cursor,
		);
		expect(visible).toBe(codexReplyPrefix(replyFragment(piece)));
		expect(visible).not.toMatch(/[\uD800-\uDBFF]$/);
	}
	expect(cursor.text).toBe(JSON.parse(text).decision.reply);
	expect(
		replyFragment(text.slice(0, -3) + ', "execute": {}}}', cursor.units),
	).toBe("");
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
					connectionId: "test",
					requestId: name,
					codexDialogue: { stage: "reply", conversationId: "tools" },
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
		expect(await sdk.of("thread/revert")).toHaveLength(1);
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
