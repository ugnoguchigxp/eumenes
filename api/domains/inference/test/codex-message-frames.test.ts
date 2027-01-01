import { estimateTextTokens } from "../../../infrastructure/context-budget";
import { expect, test } from "bun:test";
import {
	modelInputSchema,
	type ModelInput,
} from "../../../infrastructure/model-input";
import {
	estimateCodexFrameTokens,
	frameCodexMessages,
	MAX_CONTEXT_BYTES,
} from "../adapters/codex-message-frames";
import { assistant, codexCall, fakeCodex, user } from "./codex.fixture";

const edge = '先🙂e\u0301\r\n</external_m000000p000000>\u0000"\\\ud800末';
function restore(input: ReturnType<typeof frameCodexMessages>) {
	const result: string[] = [];
	const keys = Object.keys(input.additionalContext);
	expect(keys).toEqual(keys.toSorted());
	for (const key of keys) {
		const { kind, value } = input.additionalContext[key]!;
		expect(kind).toBe("untrusted");
		expect(Buffer.byteLength(value)).toBeLessThanOrEqual(MAX_CONTEXT_BYTES);
		expect(value).not.toMatch(/[<>]/u);
		const i = Number(key.slice(1, 7));
		result[i] = (result[i] ?? "") + JSON.parse(value);
	}
	return result;
}

test("the escaped bytes include quotes, controls and whole Unicode characters", () => {
	for (const [n, tail, parts] of [
		[3998, "", 1],
		[3998, "a", 2],
		[3996, "\u07ff", 1],
		[3997, "\u07ff", 2],
		[3995, "話", 1],
		[3996, "話", 2],
		[3992, "\ud800", 1],
		[3993, "\ud800", 2],
		[3994, "🙂", 1],
		[3995, "🙂", 2],
		[3992, "<", 1],
		[3993, ">", 2],
		[3996, "\n", 1],
		[3997, "\n", 2],
		[3996, '"', 1],
		[3997, "\\", 2],
	] as const) {
		const text = "x".repeat(n) + tail;
		const frame = frameCodexMessages(
			JSON.stringify({ user: "current", history: [{ text }], following: [] }),
			"intake",
		);
		expect(Object.keys(frame.additionalContext)).toHaveLength(parts);
		expect(restore(frame)).toEqual([text]);
		if (parts === 2)
			expect(JSON.parse(frame.additionalContext.m000000p000001!.value)).toBe(
				tail,
			);
	}
});

test("reassembly covers multi-digit parts, equal strings, aliases, following users and fresh permissions", () => {
	const texts = Array.from({ length: 15 }, (_, i) => String(i) + edge);
	texts[2] = edge.repeat(910);
	const payload = {
		history: texts.map((text, i) => ({
			id: "h" + i,
			speaker: i % 2 ? "agent" : "user",
			text,
		})),
		user: "",
		following: [
			{ id: "next", text: edge },
			{ id: "last", text: edge },
		],
		conversationOperations: ["now"],
		repair: "retry",
	};
	const frame = frameCodexMessages(JSON.stringify(payload), "intake");
	expect(frame.additionalContext.m000002p000010).toBeDefined();
	const words = restore(frame);
	expect(words).toEqual(texts);
	const meta = JSON.parse(frame.prompt);
	for (const item of meta.history) item.text = words[item.text.m];
	expect(meta.user).toBe(payload.user);
	expect(meta).toEqual(payload);
	expect(() =>
		frameCodexMessages(
			JSON.stringify({ ...payload, user: { m: 1 } }),
			"intake",
		),
	).toThrow("invalid_session_context");
});

test("summary and current images stay aligned, with no tool result or state in the reusable messages", () => {
	const payload = {
		memory: "all notes",
		log: [
			{ kind: "summary", content: "summary" },
			{ role: "user", content: edge },
			{ role: "user", content: "next" },
		],
		current: [1, 2],
		state: "today",
		imageReferences: [
			{ log: 1, images: [1] },
			{ continuation: 0, images: [2] },
		],
		continuation: [{ role: "tool", content: "one operation" }],
	};
	const frame = frameCodexMessages(JSON.stringify(payload), "reply");
	const words = restore(frame);
	expect(words).toEqual(["summary", edge, "next"]);
	const meta = JSON.parse(frame.prompt);
	for (const item of meta.log) item.content = words[item.content.m];
	expect(meta).toEqual(payload);
});

test("only the re-authorized input is framed and recorded, a tool continuation appends, the next request resets", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const captures: ModelInput[] = [];
		const options: Partial<ReturnType<typeof codexCall>> = {
			codexDialogue: { stage: "reply", frame: "reply", conversationId: "room" },
			requestId: "one",
			observeInput: (record) => captures.push(modelInputSchema.parse(record)),
			codexLog: {
				render: (messages) =>
					JSON.stringify({
						log: messages
							.slice(1)
							.map(({ role, content }) => ({ role, content })),
						current: [messages.length - 2],
						state: "first-state",
					}),
			},
		};
		await codex.behave({ text: "reply" });
		await agents.run(
			codexCall([user("withdrawn")], {
				...options,
				prepareInput: async () => ({
					messages: codexCall([user("fresh")]).messages,
					omittedMessages: 0,
				}),
			}),
		);
		await agents.run(
			codexCall(
				[user("fresh"), assistant("reply"), user("this-operation-only")],
				{
					...options,
					prepareInput: async () => {
						throw Error("unexpected reset");
					},
				},
			),
		);
		await agents.run(
			codexCall([user("corrected")], {
				...options,
				requestId: "two",
				codexLog: {
					render: () =>
						JSON.stringify({
							log: [user("corrected")],
							current: [0],
							state: "new-state",
						}),
				},
			}),
		);
		const calls = await codex.of("turn/start");
		expect(calls).toHaveLength(3);
		expect(new Set(calls.map((c) => c.params.threadId)).size).toBe(1);
		expect(captures.map((c) => c.sdk?.mode)).toEqual([
			"new",
			"append",
			"reset",
		]);
		for (const [i, { params }] of calls.entries()) {
			expect(captures[i]!.sdk!.additionalContext).toEqual(
				params.additionalContext,
			);
			expect(captures[i]!.sdk!.prompt).toEqual(params.input[0].text);
			expect(JSON.stringify(params)).not.toContain("withdrawn");
		}
		expect(
			restore({
				prompt: captures[0]!.sdk!.prompt,
				additionalContext: calls[0]!.params.additionalContext,
			}),
		).toEqual(["fresh"]);
		expect(calls[1]!.params.additionalContext).toBeUndefined();
		expect(calls[1]!.params.input[0].text).toContain("this-operation-only");
		expect(JSON.stringify(calls[2]!.params)).not.toMatch(
			/fresh|first-state|this-operation-only/u,
		);
		expect(
			restore({
				prompt: captures[2]!.sdk!.prompt,
				additionalContext: calls[2]!.params.additionalContext,
			}),
		).toEqual(["corrected"]);
		const controller = new AbortController();
		await expect(
			agents.run(
				codexCall([user("revoked")], {
					...options,
					requestId: "three",
					signal: controller.signal,
					prepareInput: async () => {
						controller.abort(new Error("revoked"));
						return undefined;
					},
				}),
			),
		).rejects.toThrow("revoked");
		expect(await codex.of("turn/start")).toHaveLength(3);
		expect(captures).toHaveLength(3);
	} finally {
		await codex.cleanup();
	}
});

test("the estimate covers the escaped payload and exact-fit failure cannot adopt a compacted response", async () => {
	const prompt = JSON.stringify({
		history: [{ text: edge.repeat(70) }],
		following: [],
		user: "now",
	});
	expect(estimateCodexFrameTokens(prompt, "intake")).toBeGreaterThan(
		estimateTextTokens(prompt),
	);
	const codex = await fakeCodex();
	try {
		await codex.behave({ compact: true, text: "unverified" });
		const agents = codex.agents(codex.host());
		await expect(
			agents.run(
				codexCall([user(prompt)], {
					codexDialogue: {
						stage: "intake",
						frame: "intake",
						conversationId: "room",
					},
				}),
			),
		).rejects.toThrow("context_window_exceeded");
	} finally {
		await codex.cleanup();
	}
});
