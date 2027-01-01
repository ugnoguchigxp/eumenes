import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { existsSync, lstatSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { configureLogging } from "../../../infrastructure/logger";
import { waitFor } from "../../../infrastructure/wait-for";
import type { ModelInput } from "../../../infrastructure/model-input";
import { revokeAgentAttempts } from "../service/agent-revoke";
import {
	assistant,
	codexCall,
	fakeCodex,
	toolResult,
	user,
	type FakeRequest,
} from "./codex.fixture";

afterEach(() => configureLogging({ level: "silent" }));
function capture() {
	const lines: string[] = [];
	configureLogging({
		level: "debug",
		destination: { write: (line) => void lines.push(line) },
	});
	return (event: string) =>
		lines.map((line) => JSON.parse(line)).filter((e) => e.event === event);
}
const records = async (home: string) =>
	(await readdir(join(home, "sessions"), { recursive: true }).catch(() => []))
		.map(String)
		.filter((name) => name.endsWith(".jsonl"));
const sentText = (turn: FakeRequest) => turn.params.input[0].text as string;

test.each([
	["another answer in the same request", "request-1", "revised answer"],
	["the same answer in another request", "request-2", "first answer"],
	["the same answer in an unbound call", undefined, "first answer"],
])("sends the full input for %s", async (_case, requestId, reply) => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const question = user("same initial question");
		await codex.behave({ text: "first answer" });
		await agents.run(codexCall([question], { requestId: "request-1" }));
		const observed: ModelInput[] = [];
		await agents.run(
			codexCall([question, assistant(reply), user("follow-up")], {
				observeInput: (input) => void observed.push(input),
				requestId,
			}),
		);
		const sent = sentText((await codex.of("turn/start"))[1]!);
		expect(sent).toContain(question.content);
		expect(sent).toContain(reply);
		expect(observed[0]?.sdk).toMatchObject({ mode: "reset", carried: 0 });
	} finally {
		await codex.cleanup();
	}
});

test("sends changed tool arguments in full with the same reply text and request", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const options = {
			requestId: "tool-request",
			tools: [
				{
					type: "function" as const,
					function: {
						name: "lookup",
						description: "Look up a record",
						parameters: {},
					},
				},
			],
		};
		const question = user("check the record");
		await codex.behave({
			text: JSON.stringify({
				reply: "Checking.",
				tool: { name: "lookup", arguments: '{"record":"first"}' },
			}),
		});
		const first = await agents.run(codexCall([question], options));
		const call = first.toolCalls![0]!;
		await codex.behave({
			text: JSON.stringify({ reply: "Done.", tool: null }),
		});
		await agents.run(
			codexCall(
				[
					question,
					{
						...assistant(first.text),
						tool_calls: [
							{
								id: call.id,
								type: "function",
								function: { name: call.name, arguments: '{"record":"second"}' },
							},
						],
					},
					toolResult("found", call.id),
				],
				options,
			),
		);
		const turns = await codex.of("turn/start");
		expect(sentText(turns[1]!)).toContain("second");
		expect(turns[1]!.params.threadId).not.toBe(turns[0]!.params.threadId);
	} finally {
		await codex.cleanup();
	}
});

test.each([
	["completion", false],
	["start", true],
] as const)(
	"Codex measures the phase that was cancelled while waiting for %s",
	async (_phase, ignoreStart) => {
		const events = capture();
		const codex = await fakeCodex();
		const controller = new AbortController();
		try {
			const agents = codex.agents(codex.host());
			await codex.behave({ hang: true, ignoreStart });
			const phases = () =>
				events("performance.stage").map(({ phase, outcome, attemptId }) => [
					phase,
					outcome,
					attemptId,
				]);
			const running = agents.run(
				codexCall([user("fixture input")], {
					attemptId: "command-attempt",
					reasoningEffort: "low",
					signal: controller.signal,
				}),
			);
			running.catch(() => {});
			await waitFor(async () => (await codex.of("turn/start")).length === 1);
			expect((await codex.of("turn/start"))[0]!.params.effort).toBe("low");
			if (!ignoreStart)
				await waitFor(() => phases().length === 3, { timeout: 1000 });
			controller.abort(new Error("stopped_by_user"));
			await expect(running).rejects.toThrow("stopped_by_user");
			expect(phases()).toEqual([
				["codex_process_ready", "ok", "command-attempt"],
				["codex_thread_ready", "ok", "command-attempt"],
				...(ignoreStart
					? [["codex_turn_start", "error", "command-attempt"]]
					: [
							["codex_turn_start", "ok", "command-attempt"],
							["codex_turn_completion", "error", "command-attempt"],
						]),
			]);
		} finally {
			controller.abort();
			await codex.cleanup();
		}
	},
);

test("a call starts a new thread, appends to one it continues, or reverts one to its head; the mode is logged", async () => {
	const events = capture();
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const observed: ModelInput[] = [];
		const observeInput = (input: ModelInput) => {
			observed.push(input);
		};
		const requestId = "request-1";
		const first = await agents.run(
			codexCall([user("question one")], {
				requestId,
				attemptId: "attempt-1",
				observeInput,
			}),
		);
		await agents.run(
			codexCall(
				[user("question one"), assistant(first.text), user("more please")],
				{ observeInput, requestId },
			),
		);
		await agents.run(codexCall([user("question two")], { observeInput }));
		expect(
			events("inference.codex_thread").map((e) => [e.mode, e.count]),
		).toEqual([
			["new", 1],
			["append", 1],
			["reset", 1],
		]);
		expect(events("inference.codex_thread")[0]!.attemptId).toBe("attempt-1");
		const leases = events("inference.codex_thread");
		expect(leases[0].sdkThreadSlot).toBeGreaterThan(0);
		expect(new Set(leases.map((e) => e.sdkThreadSlot)).size).toBe(1);
		expect(leases[0]).not.toHaveProperty("sdkThreadIdleMs");
		for (const lease of leases.slice(1))
			expect(lease.sdkThreadIdleMs).toBeGreaterThanOrEqual(0);
		const turns = await codex.of("turn/start");
		expect(JSON.stringify(leases)).not.toContain(turns[0]!.params.threadId);
		expect(observed.map(({ sdk }) => sdk?.prompt)).toEqual(turns.map(sentText));
		expect(observed.map(({ sdk }) => sdk?.mode)).toEqual([
			"new",
			"append",
			"reset",
		]);
		expect(observed[1]?.sdk?.carried).toBe(2);
		expect(observed[1]?.messages.map(({ content }) => content)).toContain(
			"question one",
		);
		// One thread throughout; durable, so that it can be reverted.
		expect(new Set(turns.map((t) => t.params.threadId)).size).toBe(1);
		expect(await codex.of("thread/start")).toHaveLength(1);
		const reverts = await codex.of("thread/revert");
		expect(reverts).toHaveLength(1);
		// The head is the whole thread: revert before the first turn of the thread, not of the last call.
		expect(reverts[0]!.params.beforeTurnId).toBe("turn-2");
		// The full format for the first call and after the revert; only what grew, as a turn of a session, for the append.
		expect(sentText(turns[0]!)).toBe("question one");
		expect(sentText(turns[2]!)).toBe("question two");
		expect(sentText(turns[1]!)).toContain("The context of this turn");
		expect(sentText(turns[1]!)).toContain("more please");
		expect(sentText(turns[1]!)).not.toContain("question one");
		expect(sentText(turns[1]!)).not.toContain(first.text);
	} finally {
		await codex.cleanup();
	}
});

test("a call continues a thread only when it begins with what the thread holds, then the model's own message, then more", async () => {
	const events = capture();
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const requestId = "request-1";
		const prime = () =>
			agents.run(codexCall([user("question")], { requestId }));
		const modes = () => events("inference.codex_thread").map((e) => e.mode);
		await prime();
		// A different front.
		await agents.run(
			codexCall([user("another"), assistant("answer"), user("more")], {
				requestId,
			}),
		);
		await prime();
		// The next message is not the model's.
		await agents.run(
			codexCall([user("question"), user("answer"), user("more")], {
				requestId,
			}),
		);
		await prime();
		// Nothing after the model's message: it is the thread's own output, never sent.
		await agents.run(
			codexCall([user("question"), assistant("answer")], { requestId }),
		);
		await prime();
		// A different head (the instructions) is a thread of its own.
		await agents.run({
			...codexCall([], { requestId }),
			messages: [
				{ role: "system", content: "OTHER" },
				user("question"),
				assistant("answer"),
				user("more"),
			],
		});
		expect(modes()).toEqual([
			"new",
			"reset",
			"reset",
			"reset",
			"reset",
			"reset",
			"reset",
			"new",
		]);
		expect(await codex.of("thread/start")).toHaveLength(2);
		expect(
			new Set(events("inference.codex_thread").map((e) => e.sdkThreadSlot))
				.size,
		).toBe(2);
	} finally {
		await codex.cleanup();
	}
});

test("calls that overlap use threads of their own, one turn at a time each", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const first = new AbortController();
		await codex.behave({ hang: true });
		const running = agents.run(
			codexCall([user("question")], { signal: first.signal }),
		);
		running.catch(() => {});
		await waitFor(async () => (await codex.of("turn/start")).length === 1);
		await codex.behave({});
		await agents.run(codexCall([user("question")]));
		const turns = await codex.of("turn/start");
		expect(turns).toHaveLength(2);
		expect(turns[0]!.params.threadId).not.toBe(turns[1]!.params.threadId);
		expect(await codex.of("thread/start")).toHaveLength(2);
		expect(await codex.of("thread/revert")).toHaveLength(0);
		first.abort();
		await expect(running).rejects.toBeDefined();
	} finally {
		await codex.cleanup();
	}
});

test("a cancelled call interrupts its turn, keeps the thread and has it reverted before the next use", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const controller = new AbortController();
		await codex.behave({ hang: true });
		const running = agents.run(
			codexCall([user("question")], { signal: controller.signal }),
		);
		running.catch(() => {});
		await waitFor(async () => (await codex.of("turn/start")).length === 1);
		controller.abort(new Error("stopped_by_user"));
		await expect(running).rejects.toThrow("stopped_by_user");
		const [interrupt] = await codex.of("turn/interrupt");
		expect(interrupt!.params).toEqual({
			threadId: (await codex.of("turn/start"))[0]!.params.threadId,
			turnId: "turn-2",
		});
		expect(await codex.of("thread/delete")).toHaveLength(0);
		await codex.behave({});
		// What the interrupted turn left in the thread is not part of any later call.
		await agents.run(
			codexCall([user("question"), assistant("reply"), toolResult("more")]),
		);
		const turns = await codex.of("turn/start");
		expect(turns[1]!.params.threadId).toBe(turns[0]!.params.threadId);
		const [revert] = await codex.of("thread/revert");
		expect(revert!.params).toEqual({
			threadId: turns[0]!.params.threadId,
			beforeTurnId: "turn-2",
		});
		expect(sentText(turns[1]!)).toBe(
			"The conversation so far, oldest first, as JSON. Write only the next assistant turn.\n" +
				JSON.stringify([
					{ role: "user", content: "question" },
					{ role: "assistant", content: "reply" },
					{ role: "tool", content: "more", tool_call_id: "call_1" },
				]),
		);
		expect(await codex.of("thread/start")).toHaveLength(1);
	} finally {
		await codex.cleanup();
	}
});

test("an interrupt that does not finish in 2 seconds, or a failed turn, gives the thread up", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const controller = new AbortController();
		await codex.behave({ hang: true, stuck: true });
		const running = agents.run(
			codexCall([user("question")], { signal: controller.signal }),
		);
		running.catch(() => {});
		await waitFor(async () => (await codex.of("turn/start")).length === 1);
		const aborted = performance.now();
		controller.abort(new Error("stopped_by_user"));
		await expect(running).rejects.toThrow("stopped_by_user");
		expect(performance.now() - aborted).toBeGreaterThanOrEqual(1900);
		await waitFor(async () => (await codex.of("thread/delete")).length === 1);
		await waitFor(async () => (await records(codex.home)).length === 0);
		await codex.behave({ status: "failed" });
		await expect(agents.run(codexCall([user("question")]))).rejects.toThrow(
			"cloud_agent_codex_turn_failed",
		);
		await waitFor(async () => (await codex.of("thread/delete")).length === 2);
		await codex.behave({});
		await agents.run(codexCall([user("question")]));
		// Both given up: the next call starts a thread again rather than reverting one.
		expect(await codex.of("thread/start")).toHaveLength(3);
		expect(await codex.of("thread/revert")).toHaveLength(0);
		expect(await records(codex.home)).toHaveLength(1);
	} finally {
		await codex.cleanup();
	}
});

test("a thread idle for the limit is deleted and its record file removed", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host({ idleMs: 40 }));
		await agents.run(codexCall([user("question")]));
		expect(await records(codex.home)).toHaveLength(1);
		// The fixture logs the request before it removes the record.
		await waitFor(
			async () =>
				(await codex.of("thread/delete")).length === 1 &&
				(await records(codex.home)).length === 0,
		);
		expect(await codex.of("thread/delete")).toHaveLength(1);
		expect(await records(codex.home)).toEqual([]);
		await agents.run(codexCall([user("question")]));
		expect(await codex.of("thread/start")).toHaveLength(2);
	} finally {
		await codex.cleanup();
	}
});

test("more than 2 idle threads of one head retire the oldest", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const controllers = [0, 1, 2].map(() => new AbortController());
		await codex.behave({ hang: true });
		const running = controllers.map((c) =>
			agents.run(codexCall([user("question")], { signal: c.signal })),
		);
		for (const r of running) r.catch(() => {});
		await waitFor(async () => (await codex.of("turn/start")).length === 3);
		// Interrupted threads stay (idle); the one that goes idle first is the oldest.
		for (const [i, c] of controllers.entries()) {
			c.abort(new Error("stopped_by_user"));
			await Promise.allSettled([running[i]!]);
		}
		const interrupts = await codex.of("turn/interrupt");
		await waitFor(async () => (await codex.of("thread/delete")).length === 1);
		expect((await codex.of("thread/delete"))[0]!.params.threadId).toBe(
			interrupts[0]!.params.threadId,
		);
		expect(await records(codex.home)).toHaveLength(2);
	} finally {
		await codex.cleanup();
	}
});

test("a 33rd thread retires the oldest idle one", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		for (let i = 0; i < 33; i++)
			await agents.run({
				...codexCall([user("question")]),
				messages: [{ role: "system", content: `HEAD ${i}` }, user("question")],
			});
		await waitFor(async () => (await codex.of("thread/delete")).length === 1);
		const first = (await codex.of("turn/start"))[0]!.params.threadId;
		expect((await codex.of("thread/delete"))[0]!.params.threadId).toBe(first);
		expect(await records(codex.home)).toHaveLength(32);
	} finally {
		await codex.cleanup();
	}
});

test("a thread whose process refuses to delete it loses its record file anyway", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host({ idleMs: 40 }));
		await codex.behave({ deleteFails: true });
		await agents.run(codexCall([user("question")]));
		await waitFor(async () => (await codex.of("thread/delete")).length === 1);
		await waitFor(async () => (await records(codex.home)).length === 0);
	} finally {
		await codex.cleanup();
	}
});

test("usage is what the turn added to the thread total; a reverted thread counts from zero", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const usage = (r: {
			inputTokens?: number | null;
			cacheReadTokens?: number | null;
			outputTokens?: number | null;
		}) => [r.inputTokens, r.cacheReadTokens, r.outputTokens];
		const requestId = "request-1";
		await codex.behave({ input: 1000, cached: 0, output: 10 });
		const first = await agents.run(
			codexCall([user("question")], { requestId }),
		);
		expect(usage(first)).toEqual([1000, 0, 10]);
		await codex.behave({ input: 1100, cached: 900, output: 20 });
		const observed: Array<number | null> = [];
		expect(
			usage(
				await agents.run(
					codexCall([user("question"), assistant(first.text), user("more")], {
						requestId,
						onUsage: (u) => observed.push(u.inputTokens),
					}),
				),
			),
		).toEqual([1100, 900, 20]);
		expect(observed).toEqual([1100]);
		await codex.behave({ input: 70, cached: 0, output: 5 });
		expect(usage(await agents.run(codexCall([user("elsewhere")])))).toEqual([
			70, 0, 5,
		]);
		expect((await codex.of("thread/revert")).length).toBe(1);
	} finally {
		await codex.cleanup();
	}
});

test("forgetting deletes idle threads at once, lets a running turn end, then stops the processes and empties the home", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		await agents.run(codexCall([user("one")]));
		const controller = new AbortController();
		await codex.behave({ hang: true });
		const running = agents.run({
			...codexCall([user("two")], { signal: controller.signal }),
			messages: [{ role: "system", content: "OTHER" }, user("two")],
		});
		running.catch(() => {});
		await waitFor(async () => (await codex.of("turn/start")).length === 2);
		// Something Codex itself keeps beside the thread records.
		await writeFile(join(codex.home, "kept-by-codex.sqlite"), "text");
		agents.forget!();
		// The idle thread goes; the running turn is not failed and not left without its notifications.
		await waitFor(async () => (await codex.of("thread/delete")).length === 1);
		let settled = false;
		void running.then(
			() => (settled = true),
			() => (settled = true),
		);
		// A call made meanwhile waits for the home to be emptied.
		const waiting = agents.run(codexCall([user("three")]));
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(settled).toBe(false);
		expect(await codex.of("turn/start")).toHaveLength(2);
		await codex.behave({});
		const aborted = performance.now();
		controller.abort(new Error("stopped_by_user"));
		await expect(running).rejects.toThrow("stopped_by_user");
		// The turn still heard its end: it did not wait out the interrupt limit.
		expect(performance.now() - aborted).toBeLessThan(1500);
		await waiting;
		const spawns = await codex.of("spawn");
		expect(spawns).toHaveLength(2);
		// The waiting call ran in the new process, in a home that holds its thread only.
		const turns = await codex.of("turn/start");
		expect(turns[2]!.pid).toBe(spawns[1]!.pid);
		expect(existsSync(join(codex.home, "kept-by-codex.sqlite"))).toBe(false);
		expect(await records(codex.home)).toHaveLength(1);
	} finally {
		await codex.cleanup();
	}
});

test("a thread waiting for a function result is held for its matching continuation", async () => {
	const events = capture();
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const tools = [
			{
				type: "function" as const,
				function: { name: "look", description: "", parameters: {} },
			},
		];
		const modes = () => events("inference.codex_thread").map((e) => e.mode);
		await codex.behave({
			text: JSON.stringify({
				reply: null,
				tool: { name: "look", arguments: "{}" },
			}),
		});
		const requestId = "request-1";
		const first = await agents.run(
			codexCall([user("one")], { tools, requestId }),
		);
		const [call] = first.toolCalls!;
		// Another conversation does not take the thread that waits for its function result.
		await agents.run(
			codexCall([user("other")], { tools, requestId: "request-2" }),
		);
		await codex.behave({ text: JSON.stringify({ reply: "done", tool: null }) });
		await agents.run(
			codexCall(
				[
					user("one"),
					{
						...assistant(first.text),
						tool_calls: [
							{
								id: call!.id,
								type: "function",
								function: { name: call!.name, arguments: call!.arguments },
							},
						],
					},
					toolResult("found", call!.id),
				],
				{ tools, requestId },
			),
		);
		expect(modes()).toEqual(["new", "new", "append"]);
		// The first thread's answer asked for nothing more: the next call reverts that one, not the one still waiting.
		await agents.run(codexCall([user("third")], { tools }));
		expect(modes()).toEqual(["new", "new", "append", "reset"]);
		const turns = await codex.of("turn/start");
		expect(turns[3]!.params.threadId).toBe(turns[0]!.params.threadId);
	} finally {
		await codex.cleanup();
	}
});

test("a thread older than the limit is deleted when its turn ends", async () => {
	const events = capture();
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host({ maxAgeMs: 0 }));
		await agents.run(codexCall([user("question")]));
		await waitFor(async () => (await codex.of("thread/delete")).length === 1);
		await agents.run(codexCall([user("question")]));
		expect(events("inference.codex_thread").map((e) => e.mode)).toEqual([
			"new",
			"new",
		]);
	} finally {
		await codex.cleanup();
	}
});

test("revoking attempts that stood on a forgotten reference makes the agents forget their threads", () => {
	const db = new Database(":memory:");
	const { createInferenceMemoryLedger } =
		require("../service/memory-ledger") as typeof import("../service/memory-ledger");
	const ledger = createInferenceMemoryLedger(
		{
			read: (fn) => fn(db),
			readSnapshot: (fn) => fn(db),
			write: async (fn) => fn(db),
			onCommit: () => () => {},
			close: async () => {},
		},
		{ activeIds: () => new Set(), onCommitted: () => {} },
	);
	let forgotten = 0;
	revokeAgentAttempts(
		db,
		ledger,
		{ messageIds: [], itemIds: [] },
		() => forgotten++,
	);
	expect(forgotten).toBe(0);
	revokeAgentAttempts(
		db,
		ledger,
		{ messageIds: ["m"], itemIds: [] },
		() => forgotten++,
	);
	expect(forgotten).toBe(1);
});

test("a process that exits is replaced by the next call, which starts a new thread", async () => {
	const events = capture();
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		await agents.run(codexCall([user("question")]));
		await codex.behave({ exit: true });
		await expect(agents.run(codexCall([user("again")]))).rejects.toThrow(
			"cloud_agent_incomplete_turn",
		);
		await codex.behave({});
		await agents.run(codexCall([user("question")]));
		const spawns = await codex.of("spawn");
		expect(spawns).toHaveLength(2);
		expect(spawns[0]!.pid).not.toBe(spawns[1]!.pid);
		expect(await codex.of("thread/start")).toHaveLength(2);
		// The one revert was in the process that is gone; the new process starts clean.
		expect((await codex.of("thread/revert")).map((r) => r.pid)).toEqual([
			spawns[0]!.pid,
		]);
		const process = events("inference.codex_process");
		expect(process.map((e) => e.outcome)).toEqual([
			"started",
			"exited",
			"started",
		]);
		expect(process[1]!.exitCode).toBe(3);
		// Nothing is left of the threads of the process that is gone.
		expect(await records(codex.home)).toHaveLength(1);
	} finally {
		await codex.cleanup();
	}
});

test("the output limit is a turn's, not the process's", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		// 12 streamed pieces and the message: below 4 MiB for one turn, but two turns are over it in all.
		await codex.behave({ deltas: 12, bytes: 250_000 });
		for (let i = 0; i < 3; i++)
			expect(
				(await agents.run(codexCall([user(`question ${i}`)]))).text,
			).toHaveLength(250_000);
		// Keep a second thread on this process. Losing the last thread legitimately stops the process.
		await codex.behave({});
		await agents.run(
			codexCall([], {
				messages: [
					{ role: "system", content: "OTHER" },
					user("other conversation"),
				],
			}),
		);
		await codex.behave({ deltas: 20, bytes: 250_000 });
		await expect(agents.run(codexCall([user("question")]))).rejects.toThrow(
			"cloud_agent_output_limit",
		);
		await codex.behave({});
		expect((await agents.run(codexCall([user("question")]))).text).toBe(
			"answer",
		);
		// One process throughout.
		expect(await codex.of("spawn")).toHaveLength(1);
		const turns = await codex.of("turn/start");
		expect(
			(await codex.of("thread/delete")).map((r) => r.params.threadId),
		).toEqual([turns[4]!.params.threadId]);
	} finally {
		await codex.cleanup();
	}
});

test("calls share a process by login and Web search; model discovery shares it too", async () => {
	const codex = await fakeCodex();
	try {
		const host = codex.host();
		const agents = codex.agents(host);
		await codex.behave({ search: "this" });
		await agents.run(codexCall([user("a")]));
		await host.models(
			{ credential: null, baseUrl: "https://example.test/v1" },
			AbortSignal.timeout(5000),
		);
		await agents.run(codexCall([user("b")], { nativeWebSearch: true }));
		await agents.run(
			codexCall([user("c")], {
				credential: "key-1",
				baseUrl: "https://host.test/v1",
			}),
		);
		await agents.run(
			codexCall([user("d")], {
				credential: "key-1",
				baseUrl: "https://host.test/v1",
			}),
		);
		const spawns = await codex.of("spawn");
		expect(spawns.map((s) => s.params.key)).toEqual([null, null, "key-1"]);
		expect(spawns[2]!.params.argv).toContain(
			'openai_base_url="https://host.test/v1"',
		);
		expect(spawns[0]!.params.argv.join(" ")).not.toContain("openai_base_url");
		expect(await codex.of("model/list")).toHaveLength(1);
	} finally {
		await codex.cleanup();
	}
});

test("the Codex home is emptied before the first process, and a CLI login is linked, not copied", async () => {
	const codex = await fakeCodex();
	try {
		const personal = join(codex.dir, "personal");
		await mkdir(personal);
		await writeFile(join(personal, "auth.json"), '{"login":true}');
		await mkdir(codex.home, { recursive: true });
		await writeFile(join(codex.home, "stale.txt"), "left by an earlier run");
		const agents = codex.agents(
			codex.host({ environment: { PATH: "", CODEX_HOME: personal } }),
		);
		expect(existsSync(join(codex.home, "stale.txt"))).toBe(true);
		await agents.run(codexCall([user("question")]));
		expect(existsSync(join(codex.home, "stale.txt"))).toBe(false);
		expect(lstatSync(join(codex.home, "auth.json")).isSymbolicLink()).toBe(
			true,
		);
		const [spawn] = await codex.of("spawn");
		expect(spawn!.params.home).toBe(codex.home);
	} finally {
		await codex.cleanup();
	}
});

test("cross-turn reset picks the idle thread with the longest matching message prefix", async () => {
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		const tools = [
			{
				type: "function" as const,
				function: { name: "look", description: "", parameters: {} },
			},
		];
		await codex.behave({
			text: JSON.stringify({
				reply: null,
				tool: { name: "look", arguments: "{}" },
			}),
		});
		const a1 = await agents.run(
			codexCall([user("conv-a-1")], { tools, requestId: "r-a1" }),
		);
		const [call] = a1.toolCalls!;
		await codex.behave({ text: JSON.stringify({ reply: "b1", tool: null }) });
		await agents.run(
			codexCall([user("conv-b-1")], { tools, requestId: "r-b1" }),
		);
		await codex.behave({ text: JSON.stringify({ reply: "a1", tool: null }) });
		const aTool = {
			...assistant(a1.text),
			tool_calls: [
				{
					id: call!.id,
					type: "function" as const,
					function: { name: call!.name, arguments: call!.arguments },
				},
			],
		};
		await agents.run(
			codexCall([user("conv-a-1"), aTool, toolResult("ok", call!.id)], {
				tools,
				requestId: "r-a1",
			}),
		);
		// Thread A is now more recently idle than Thread B, yet Conversation B's next turn picks Thread B.
		await agents.run(
			codexCall([user("conv-b-1"), assistant("b1"), user("conv-b-2")], {
				tools,
				requestId: "r-b2",
			}),
		);
		// Thread B is now more recently idle than Thread A, yet Conversation A's next turn picks Thread A.
		await agents.run(
			codexCall(
				[
					user("conv-a-1"),
					aTool,
					toolResult("ok", call!.id),
					assistant("a1"),
					user("conv-a-2"),
				],
				{ tools, requestId: "r-a2" },
			),
		);
		const turns = await codex.of("turn/start");
		const [threadA, threadB] = [
			turns[0]!.params.threadId,
			turns[1]!.params.threadId,
		];
		expect(threadA).not.toBe(threadB);
		expect(turns[3]!.params.threadId).toBe(threadB);
		expect(turns[4]!.params.threadId).toBe(threadA);
	} finally {
		await codex.cleanup();
	}
});

test("a confirmed intake can prepare only the paired reply, without another model turn, even on cancellation", async () => {
	const events = capture();
	const codex = await fakeCodex();
	const cancel = new AbortController();
	try {
		const agents = codex.agents(codex.host());
		const call = (
			stage: "intake" | "reply",
			requestId: string,
			signal?: AbortSignal,
		) =>
			agents.run({
				...codexCall([user("current " + requestId)], {
					requestId,
					connectionId: "test",
					codexDialogue: { stage, conversationId: "never-transmit-this" },
					...(signal ? { signal } : {}),
				}),
				messages: [
					{ role: "system" as const, content: "instructions " + stage },
					user("current " + requestId),
				],
			});
		await call("intake", "one");
		await call("reply", "one");
		const starts = await codex.of("thread/start");
		expect(starts).toHaveLength(2);
		for (const [i, stage] of ["intake", "reply"].entries()) {
			expect(starts[i]!.params).toMatchObject({
				baseInstructions: "",
				developerInstructions: "instructions " + stage,
			});
		}
		await codex.behave({ hang: true });
		const pending = call("intake", "two", cancel.signal);
		pending.catch(() => {});
		await waitFor(async () => (await codex.of("turn/start")).length === 3);
		const turns = await codex.of("turn/start");
		expect(turns).toHaveLength(3);
		expect(
			(await codex.of("thread/revert")).map((x) => x.params.threadId),
		).toEqual(turns.slice(0, 2).map((x) => x.params.threadId));
		expect(events("inference.codex_reply_preparation")).toHaveLength(1);
		cancel.abort(new Error("stopped_by_user"));
		await expect(pending).rejects.toThrow("stopped_by_user");
		await codex.behave({});
		await call("intake", "three");
		await call("reply", "three");
		const sent = await codex.of("turn/start");
		expect(sent).toHaveLength(5);
		expect(sent.at(-1)!.params.threadId).toBe(turns[1]!.params.threadId);
		expect(sentText(sent.at(-1)!)).toBe("current three");
		// The final reply also starts preparing its successor. The fixture may
		// log that request before or after the awaited reply is returned.
		const replySteps = async () =>
			(await codex.requests()).filter(
				(r) =>
					r.params.threadId === turns[1]!.params.threadId &&
					(r.method === "thread/revert" || r.method === "turn/start"),
			);
		await waitFor(async () => (await replySteps()).length >= 4);
		const steps = await replySteps();
		expect(steps.map((r) => r.method)).toEqual([
			"turn/start",
			"thread/revert",
			"turn/start",
			"thread/revert",
		]);
		const reverted = steps.filter((r) => r.method === "thread/revert");
		expect(reverted[0]!.params.beforeTurnId).toBeTruthy();
		expect(reverted[1]!.params.beforeTurnId).toBeTruthy();
		expect(reverted[0]!.params.beforeTurnId).not.toBe(
			reverted[1]!.params.beforeTurnId,
		);
		expect(JSON.stringify(await codex.requests())).not.toContain(
			"never-transmit-this",
		);
		expect(events("inference.codex_thread").at(-1)).toMatchObject({
			mode: "reset",
			outcome: "prepared",
		});
	} finally {
		cancel.abort();
		await codex.cleanup();
	}
});

test("an adopted intake prepares both threads for the next turn across separate receipts", async () => {
	const events = capture();
	const codex = await fakeCodex();
	try {
		const agents = codex.agents(codex.host());
		for (const stage of ["intake", "reply"] as const) {
			await agents.run({
				...codexCall([user(stage)], {
					connectionId: "test",
					requestId: stage + "-receipt",
					codexDialogue: {
						stage,
						conversationId: "main",
						...(stage === "reply" && { intakeRequestId: "intake-receipt" }),
					},
				}),
				messages: [{ role: "system", content: stage }, user(stage)],
			});
		}
		await waitFor(
			() => events("inference.codex_reply_preparation").length === 1,
		);
		expect(events("inference.codex_intake_preparation")).toHaveLength(1);
		await waitFor(async () => (await codex.of("thread/revert")).length === 2);
		const turns = await codex.of("turn/start");
		expect(turns).toHaveLength(2);
		expect(
			(await codex.of("thread/revert")).map((r) => r.params.threadId),
		).toEqual(turns.map((r) => r.params.threadId));
	} finally {
		await codex.cleanup();
	}
});
