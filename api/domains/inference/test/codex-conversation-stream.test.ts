import { afterEach, expect, test } from "bun:test";
import { runRespond } from "eumenes-agency";
import { z } from "zod";
import {
	configureLogging,
	getLogger,
	withLogContext,
} from "../../../infrastructure/logger";
import type { ModelInput } from "../../../infrastructure/model-input";
import { waitFor } from "../../../infrastructure/wait-for";
import { assistant, codexCall, fakeCodex, user } from "./codex.fixture";

afterEach(() => configureLogging({ level: "silent" }));

test("the first SDK output is timed once per reply including reuse and final-only messages", async () => {
	const lines: string[] = [];
	configureLogging({
		level: "info",
		destination: { write: (line) => void lines.push(line) },
	});
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		for (const deltas of [2, 0]) {
			await codex.behave({
				text: "回答内容",
				deltas,
				latePrevious: deltas === 0,
			});
			await agents.run(
				codexCall([user("質問内容")], {
					attemptId: "attempt-" + deltas,
					codexDialogue: { stage: "reply", conversationId: "fixture" },
				}),
			);
		}
		const outputs = lines
			.map((line) => JSON.parse(line))
			.filter((r) => r.event === "inference.codex_first_output");
		expect(outputs.map(({ mode, attemptId }) => [mode, attemptId])).toEqual([
			["new", "attempt-2"],
			["reset", "attempt-0"],
		]);
		for (const r of outputs) {
			for (const field of [
				"sdkProcessMs",
				"sdkThreadMs",
				"sdkInputMs",
				"durationMs",
				"sdkAckMs",
				"sdkUserMessageMs",
			])
				expect(r[field]).toBeGreaterThanOrEqual(0);
			expect(r.sdkUserMessageMs).toBeLessThanOrEqual(r.durationMs);
		}
		expect(outputs[0].sdkAgentMessageMs).toBeGreaterThanOrEqual(
			outputs[0].sdkUserMessageMs,
		);
		expect(outputs[0].sdkAgentMessageMs).toBeLessThanOrEqual(
			outputs[0].durationMs,
		);
		expect(outputs[1]).not.toHaveProperty("sdkAgentMessageMs");
		expect(lines.join("")).not.toMatch(/質問内容|回答内容/);
	} finally {
		await codex.cleanup();
	}
});

test("a required reply streams the answer body and rejects a blank provider result", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const deltas: string[] = [];
		const request = codexCall([user("先ほど尋ねた資料は何ですか？")], {
			replyRequired: true,
			onDelta: (part) => deltas.push(part),
		});
		const blank = { answer: { reply: null } };
		await codex.behave({ text: JSON.stringify(blank) });
		await expect(agents.run(request)).rejects.toThrow(
			"cloud_agent_empty_output",
		);
		expect(deltas).toEqual([]);
		const reply = "資料の指定は確認できません。";
		const answer = { answer: { reply } };
		await codex.behave({ text: JSON.stringify(answer), deltas: 5 });
		expect((await agents.run(request)).text).toBe(reply);
		expect(deltas.join("")).toBe(reply);
		const [, sent] = await codex.of("turn/start");
		const format = z.fromJSONSchema(sent!.params.outputSchema);
		expect(format.safeParse(blank).success).toBe(false);
		expect(format.safeParse(answer).success).toBe(true);

		const preamble = "記録を確認します。";
		const tool = { name: "read_history", arguments: "{}" };
		await codex.behave({
			text: JSON.stringify({ answer: { preamble, tool } }),
			deltas: 5,
		});
		deltas.length = 0;
		const result = await agents.run({
			...request,
			tools: [
				{
					type: "function",
					function: {
						name: tool.name,
						description: "Read the conversation record.",
						parameters: {},
					},
				},
			],
		});
		expect(result.toolCalls).toMatchObject([tool]);
		expect(result.text).toBe(preamble);
		expect(deltas.join("")).toBe(preamble);
	} finally {
		await codex.cleanup();
	}
});

test("a reset on a different Codex thread sends and records the prepared input and appends to that prefix", async () => {
	const codex = await fakeCodex();
	const busy = new AbortController();
	try {
		const agents = codex.agents(codex.host());
		await agents.run(codexCall([user("prior session verbatim")]));
		await codex.behave({ hang: true });
		const running = agents.run(
			codexCall([user("occupy thread A")], { signal: busy.signal }),
		);
		void running.catch(() => {});
		await waitFor(async () => (await codex.of("turn/start")).length === 2);
		await codex.behave({ text: "reply" });
		await agents.run(codexCall([user("seed thread B")]));
		const [first, , second] = await codex.of("turn/start");
		const threadB = second!.params.threadId;
		expect(threadB).not.toBe(first!.params.threadId);

		const current = user("new session question");
		const summary = user("## Summary\nEarlier pickup conditions");
		const captures: ModelInput[] = [];
		await agents.run(
			codexCall([user("prior session verbatim"), current], {
				requestId: "request-new-session",
				prepareInput: async (threadId) => {
					expect(threadId).toBe(threadB);
					return {
						messages: codexCall([summary, current]).messages,
						omittedMessages: 0,
					};
				},
				observeInput: (capture) => captures.push(capture),
			}),
		);
		await agents.run(
			codexCall([summary, current, assistant("reply"), user("next piece")], {
				requestId: "request-new-session",
				prepareInput: async () => {
					throw new Error("appended input must already match the thread");
				},
				observeInput: (capture) => captures.push(capture),
			}),
		);
		const [, , , reset, append] = await codex.of("turn/start");
		expect(reset!.params.threadId).toBe(threadB);
		expect(reset!.params.input[0].text).toContain("Earlier pickup conditions");
		expect(reset!.params.input[0].text).not.toContain("prior session verbatim");
		expect(append!.params.threadId).toBe(threadB);
		expect(append!.params.input[0].text).toContain("next piece");
		expect(append!.params.input[0].text).not.toContain(
			"Earlier pickup conditions",
		);
		expect(captures.map((capture) => capture.sdk?.mode)).toEqual([
			"reset",
			"append",
		]);
		expect(captures[0]!.messages.map((message) => message.content)).toEqual([
			"SYSTEM",
			summary.content,
			current.content,
		]);
		busy.abort(new Error("finished fixture"));
		await expect(running).rejects.toThrow("finished fixture");
	} finally {
		busy.abort();
		await codex.cleanup();
	}
});

test("cancelling a Codex input preparation starts no turn", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const controller = new AbortController();
		await expect(
			agents.run(
				codexCall([user("question")], {
					signal: controller.signal,
					prepareInput: async () => {
						controller.abort(new Error("cancelled in preparation"));
						return undefined;
					},
				}),
			),
		).rejects.toThrow("cancelled in preparation");
		expect(await codex.of("thread/start")).toHaveLength(1);
		expect(await codex.of("turn/start")).toHaveLength(0);
	} finally {
		await codex.cleanup();
	}
});

test("revocation at the send boundary starts no turn and releases the unused thread", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const controller = new AbortController();
		await expect(
			agents.run(
				codexCall([user("cancel")], {
					signal: controller.signal,
					onInput: () => controller.abort(new Error("revoked")),
				}),
			),
		).rejects.toThrow("revoked");
		expect(await codex.of("turn/start")).toHaveLength(0);
		await agents.run(codexCall([user("next")]));
		expect(await codex.of("thread/start")).toHaveLength(1);
		expect(await codex.of("turn/start")).toHaveLength(1);
	} finally {
		await codex.cleanup();
	}
});

test("a previous turn cannot stream or complete a reused thread before the new acknowledgement", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		await agents.run(codexCall([user("first")]));
		const deltas: string[] = [];
		await codex.behave({
			latePrevious: true,
			pieces: ["new", " reply"],
			text: "new reply",
		});
		const result = await agents.run(
			codexCall([user("next")], {
				onDelta: (text) => deltas.push(text),
			}),
		);
		expect(result.text).toBe("new reply");
		expect(deltas).toEqual(["new", " reply"]);
		expect(await codex.of("thread/start")).toHaveLength(1);
	} finally {
		await codex.cleanup();
	}
});

test("the first piece can race the acknowledgement and nothing streams past completion", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const deltas: string[] = [];
		await codex.behave({
			earlyPiece: "first",
			pieces: [" second"],
			latePiece: " late",
			text: "first second",
		});
		const result = await agents.run(
			codexCall([user("question")], {
				onDelta: (text) => deltas.push(text),
			}),
		);
		expect(result.text).toBe("first second");
		expect(deltas).toEqual(["first", " second"]);
	} finally {
		await codex.cleanup();
	}
});

test("reused Codex notifications retain the current caller's correlation, including usage and streamed text", async () => {
	const lines: string[] = [];
	configureLogging({
		level: "info",
		destination: { write: (line) => void lines.push(line) },
	});
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		await codex.behave({ deltas: 1 });
		for (const id of ["first", "second", "third"]) {
			await withLogContext({ runId: id, attemptId: `attempt-${id}` }, () =>
				agents.run(
					codexCall([user(id)], {
						onDelta: () => getLogger("test").info("test.delta"),
						onUsage: () => getLogger("test").info("test.usage"),
					}),
				),
			);
		}
		const events = lines.map((line) => JSON.parse(line));
		for (const event of ["test.delta", "test.usage"]) {
			expect(
				events
					.filter((entry) => entry.event === event)
					.map((entry) => [entry.runId, entry.attemptId]),
			).toEqual(
				["first", "second", "third"].map((id) => [id, `attempt-${id}`]),
			);
		}
	} finally {
		await codex.cleanup();
	}
});

test("a Codex tool preamble reaches the user before the tool and remains in the final conversation exactly once", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const preamble = "記録を確認します。";
		const answer = "記録では未完了です。";
		const events: string[] = [];
		await codex.behave({
			text: JSON.stringify({
				reply: preamble,
				tool: { name: "read_records", arguments: "{}" },
			}),
		});
		const reply = await runRespond({
			messages: [
				{ role: "system", content: "Use the provided records." },
				user("進み具合を確認して。"),
			],
			chat: {
				async complete(request, onDelta, signal) {
					const result = await agents.run({
						...codexCall([], { signal, onDelta, requestId: "reply-request" }),
						messages: request.messages.map((message) => ({
							...message,
							tool_calls: message.tool_calls?.map((call) => ({ ...call })),
						})),
						tools: request.tools.map((tool) => ({
							type: "function" as const,
							function: tool,
						})),
					});
					return { text: result.text, toolCalls: result.toolCalls ?? [] };
				},
			},
			tools: {
				tools: [
					{
						name: "read_records",
						description: "Read records",
						parameters: { type: "object", properties: {} },
					},
				],
				async call() {
					events.push("tool");
					await codex.behave({
						text: JSON.stringify({ reply: answer, tool: null }),
					});
					return { content: "pending" };
				},
			},
			emotion: false,
			maxToolCalls: 2,
			signal: new AbortController().signal,
			onDelta: (text) => events.push(text),
		});
		expect(events).toEqual([preamble, "tool", answer]);
		expect(reply.text).toBe(preamble + answer);
		expect(reply.calls).toHaveLength(1);
		const turns = await codex.of("turn/start");
		expect(turns).toHaveLength(2);
		expect(turns[1]!.params.threadId).toBe(turns[0]!.params.threadId);
		expect(turns[1]!.params.input[0].text).toContain("pending");
		expect(turns[1]!.params.input[0].text).not.toContain(preamble);
	} finally {
		await codex.cleanup();
	}
});

test("a Codex call whose arguments are not a JSON object reaches the host's tool, and the repaired call continues the same thread", async () => {
	const lines: string[] = [];
	configureLogging({
		level: "warn",
		destination: { write: (line) => void lines.push(line) },
	});
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const answer = "調べた結果です。";
		const seen: string[] = [];
		await codex.behave({
			text: JSON.stringify({
				reply: null,
				// The model put the query itself where the JSON object belongs.
				tool: { name: "lookup", arguments: "2005年の記録" },
			}),
		});
		const reply = await runRespond({
			messages: [
				{ role: "system", content: "Use the lookup." },
				user("調べて。"),
			],
			chat: {
				async complete(request, onDelta, signal) {
					const result = await agents.run({
						...codexCall([], { signal, onDelta, requestId: "repair-request" }),
						messages: request.messages.map((message) => ({
							...message,
							tool_calls: message.tool_calls?.map((call) => ({ ...call })),
						})),
						tools: request.tools.map((tool) => ({
							type: "function" as const,
							function: tool,
						})),
					});
					return { text: result.text, toolCalls: result.toolCalls ?? [] };
				},
			},
			tools: {
				tools: [
					{
						name: "lookup",
						description: "Look up",
						parameters: {
							type: "object",
							additionalProperties: false,
							required: ["query"],
							properties: { query: { type: "string" } },
						},
					},
				],
				async call(call) {
					seen.push(call.arguments);
					let valid = false;
					try {
						valid = typeof JSON.parse(call.arguments).query === "string";
					} catch {
						// The host refuses what it cannot read.
					}
					await codex.behave({
						text: JSON.stringify(
							valid
								? { reply: answer, tool: null }
								: {
										reply: null,
										tool: {
											name: "lookup",
											arguments: '{ "query": "2005年の記録" }',
										},
									},
						),
					});
					return { content: valid ? "found" : "refused: invalid_tool_call" };
				},
			},
			emotion: false,
			// The refused call counts: the answer after the repaired one still offers the tool.
			maxToolCalls: 3,
			signal: new AbortController().signal,
			onDelta: () => {},
		});
		expect(seen).toEqual(["2005年の記録", '{"query":"2005年の記録"}']);
		expect(reply.text).toBe(answer);
		const turns = await codex.of("turn/start");
		expect(turns).toHaveLength(3);
		expect(new Set(turns.map((turn) => turn.params.threadId)).size).toBe(1);
		expect(turns[1]!.params.input[0].text).toContain("invalid_tool_call");
		const warned = lines
			.map((line) => JSON.parse(line))
			.filter(
				(entry) => entry.event === "inference.codex_tool_arguments_invalid",
			);
		expect(warned.map((entry) => entry.kind)).toEqual(["lookup"]);
		expect(lines.join("")).not.toContain("2005");
	} finally {
		await codex.cleanup();
	}
});

test("a Codex tool call being written reports progress, and one cut off is logged by kind and length, never its text", async () => {
	const lines: string[] = [];
	configureLogging({
		level: "info",
		destination: { write: (line) => void lines.push(line) },
	});
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const partial =
			'{"reply":null,"tool":{"name":"delegate","arguments":"{\\"task\\":\\"秘密の依頼';
		await codex.behave({ hang: true, partial });
		const abort = new AbortController();
		let progress = 0;
		const deltas: string[] = [];
		const run = agents.run(
			codexCall([user("進めてください")], {
				attemptId: "attempt-cut",
				signal: abort.signal,
				tools: [
					{
						type: "function",
						function: {
							name: "delegate",
							description: "Delegate",
							parameters: { type: "object", properties: {} },
						},
					},
				],
				onDelta: (text) => void deltas.push(text),
				onProgress: () => {
					progress++;
					abort.abort(new Error("cancelled"));
				},
			}),
		);
		await expect(run).rejects.toThrow();
		expect(progress).toBe(1);
		expect(deltas).toEqual([]);
		const cut = lines
			.map((line) => JSON.parse(line))
			.filter((entry) => entry.event === "inference.codex_output_unfinished");
		expect(cut).toHaveLength(1);
		expect(cut[0]).toMatchObject({
			attemptId: "attempt-cut",
			kind: "tool:delegate",
			count: partial.length,
		});
		expect(lines.join("\n")).not.toContain("秘密の依頼");
	} finally {
		await codex.cleanup();
	}
});
