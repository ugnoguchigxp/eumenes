import { expect, test } from "bun:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configureLogging } from "../../../infrastructure/logger";
import { waitFor } from "../../../infrastructure/wait-for";
import { createCodexHost } from "../adapters/codex-host";
import { codexUsage } from "../adapters/codex-usage";
import { codexCall, fakeCodex, user } from "./codex.fixture";
import { cloudRequest, type CloudEnv } from "../service/cloud";
import type { RequestRow } from "../repository";
import type { Connection, Resource } from "../../settings";

test("a turn's usage is the thread total less the total at its start; last and duplicates are not added", async () => {
	const dir = await mkdtemp(join(tmpdir(), "usage-codex-"));
	const command = join(dir, "fixture");
	await writeFile(
		command,
		`#!${process.execPath}
import { createInterface } from "node:readline";
const out = (m) => process.stdout.write(JSON.stringify(m)+"\\n");
let turns = 0;
createInterface({input:process.stdin}).on("line",line=>{
const m=JSON.parse(line);
if(m.method==="initialize")out({id:m.id,result:{}});
if(m.method==="thread/start")out({id:m.id,result:{thread:{id:"t"}}});
if(m.method==="turn/start"){
const base = turns++ * 1000;
out({id:m.id,result:{turn:{id:"u"+turns}}});
const turnId = "u"+turns;
for(const [threadId,id,n] of [["other",turnId,9999],["t","other",9999],["t",turnId,base+100],["t",turnId,base+250],["t",turnId,base+250],["t",turnId,base+100]]){
const part={inputTokens:n,outputTokens:n/10,cachedInputTokens:n/2,cacheWriteInputTokens:0,reasoningOutputTokens:n/25};
out({method:"thread/tokenUsage/updated",params:{threadId,turnId:id,tokenUsage:{total:part,last:{inputTokens:7,outputTokens:1,cachedInputTokens:3},modelContextWindow:4096}}});
}
if(turns===1)out({method:"model/rerouted",params:{threadId:"t",turnId,fromModel:"fixture-a",toModel:"fixture-b"}});
out({method:"item/completed",params:{threadId:"t",turnId,item:{type:"agentMessage",text:"ok"}}});
out({method:"turn/completed",params:{threadId:"t",turn:{id:turnId,status:"completed"}}});
}});
`,
		{ mode: 0o700 },
	);
	const host = createCodexHost(
		{ PATH: "" },
		{ executable: command, home: join(dir, "home") },
	)!;
	const lines: string[] = [];
	configureLogging({
		level: "debug",
		destination: { write: (line) => void lines.push(line) },
	});
	try {
		const run = async (messages: string[]) => {
			const observations: unknown[] = [];
			const result = await host.run(
				{ credential: null, baseUrl: "https://example.test" },
				{
					attemptId: `attempt-${messages.length}`,
					model: "fixture-a",
					instructions: "",
					messages,
					requestId: "usage-request",
					completedReply: (text) => ({ digest: text, awaitsMore: false }),
					input: () => ({ prompt: "p", images: [] }),
					reasoningEffort: "high",
					signal: AbortSignal.timeout(5000),
					onUsage: (u) => observations.push(u),
				},
			);
			return { result, observations };
		};
		const first = await run(["a"]);
		expect(first.result).toMatchObject({
			text: "ok",
			inputTokens: 250,
			outputTokens: 25,
			cacheReadTokens: 125,
			reasoningTokens: 10,
			usageModel: null,
		});
		expect(first.observations).not.toHaveLength(0);
		expect(first.result.contextWindow).toBeUndefined();
		const updates = () =>
			lines
				.map((line) => JSON.parse(line))
				.filter((entry) => entry.event === "inference.codex_usage_updated");
		expect(updates()).toMatchObject([
			{
				attemptId: "attempt-1",
				mode: "new",
				promptTokens: 100,
				cachedTokens: 50,
				providerPromptTokens: 7,
				providerCachedTokens: 3,
				providerOutputTokens: 1,
				modelContextWindow: 4096,
			},
			{ attemptId: "attempt-1", mode: "new", promptTokens: 250 },
		]);
		// The same thread continued: the total began this turn at 250 / 25 / 125 / 10 and the turn added the rest.
		const second = await run(["a", first.result.text, "c"]);
		expect(second.result).toMatchObject({
			inputTokens: 1250 - 250,
			outputTokens: 125 - 25,
			cacheReadTokens: 625 - 125,
			reasoningTokens: 50 - 10,
			usageModel: "fixture-a",
			contextWindow: 4096,
		});
		expect(updates().slice(2)).toMatchObject([
			{ attemptId: "attempt-3", mode: "append", promptTokens: 850 },
			{ attemptId: "attempt-3", mode: "append", promptTokens: 1000 },
		]);
		expect(
			codexUsage(
				{ total: { inputTokens: 100, outputTokens: -1 } },
				"fixture-a",
			),
		).toBeNull();
		// A total below the start of the turn is not a usage.
		expect(
			codexUsage(
				{ total: { inputTokens: 100, outputTokens: 10 } },
				"fixture-a",
				{ input: 200, output: 0, cached: 0, cacheWrite: 0, reasoning: 0 },
			),
		).toBeNull();
	} finally {
		await host.close();
		await rm(dir, { recursive: true, force: true });
		configureLogging({ level: "silent" });
	}
});

test("usage updates are recorded even when the SDK turn fails after reporting cumulative usage", async () => {
	const saved: Array<{
		inputTokens: number | null;
		outputTokens: number | null;
		cacheReadTokens: number | null;
		cacheCreationTokens: number | null;
	}> = [];
	const env: CloudEnv = {
		store: {} as CloudEnv["store"],
		ledger: {
			updateAttemptUsage: (
				_attemptId: string,
				usage: {
					inputTokens: number | null;
					outputTokens: number | null;
					cacheReadTokens: number | null;
					cacheCreationTokens: number | null;
				},
			) => {
				saved.push(usage);
			},
		} as unknown as NonNullable<CloudEnv["ledger"]>,
		settings: { credential: () => null },
		agents: {
			async run(call) {
				expect(call.requestId).toBe("request");
				call.onUsage?.({
					inputTokens: 1000,
					outputTokens: 100,
					cacheReadTokens: 400,
					cacheCreationTokens: 0,
					reasoningTokens: 20,
					usageModel: call.model,
				});
				throw new Error("fixture_failed");
			},
		},
	};
	const connection: Connection = {
		id: "c",
		name: "SDK",
		kind: "codex-sdk",
		enabled: true,
		epoch: 0,
		envRef: null,
		baseUrl: "https://example.test",
	};
	const resource: Resource = {
		id: "r",
		connectionId: "c",
		purpose: "llm",
		model: "fixture-a",
		contextWindow: 10000,
		voice: null,
	};
	await expect(
		cloudRequest(
			env,
			{ id: "request", purpose: "llm", contextPolicy: "exact" } as RequestRow,
			[{ role: "user", content: "go" }],
			connection,
			resource,
			AbortSignal.timeout(1000),
			"attempt",
		),
	).rejects.toThrow("fixture_failed");
	expect(saved).toHaveLength(1);
	expect([
		saved[0]!.inputTokens,
		saved[0]!.outputTokens,
		saved[0]!.cacheReadTokens,
		saved[0]!.cacheCreationTokens,
	]).toEqual([1000, 100, 400, 0]);
});

test.each(["deleting", "exited"] as const)(
	"native Web search is isolated and requires a completed search in the current turn (previous process %s)",
	async (phase) => {
		const codex = await fakeCodex();
		const processes: string[] = [];
		configureLogging({
			level: "info",
			destination: {
				write(line) {
					const entry = JSON.parse(line);
					if (entry.event === "inference.codex_process")
						processes.push(entry.outcome);
				},
			},
		});
		try {
			const agents = codex.agents(codex.host());
			const run = (nativeWebSearch?: true) =>
				agents.run(codexCall([user("public lookup")], { nativeWebSearch }));
			expect((await run()).text).toBe("answer");
			const deleting = phase === "deleting";
			await codex.behave({ search: "other", deferDeleteReply: deleting });
			await expect(run(true)).rejects.toThrow("cloud_agent_web_search_missing");
			// A failed turn retires its thread asynchronously. Fix the order of
			// deletion and the next call instead of racing the process sweep.
			await waitFor(async () => (await codex.of("thread/delete")).length === 1);
			if (!deleting) await waitFor(() => processes.includes("exited"));
			await codex.behave({ search: "this" });
			expect((await run(true)).text).toBe("answer");
			const spawns = await codex.of("spawn");
			expect(spawns).toHaveLength(deleting ? 2 : 3);
			expect(spawns[0]!.params.argv).toContain('web_search="disabled"');
			for (const spawn of spawns.slice(1))
				expect(spawn.params.argv).toContain('web_search="live"');
			const turns = await codex.of("turn/start");
			expect(turns.map((t) => t.pid)).toEqual([
				spawns[0]!.pid,
				spawns[1]!.pid,
				spawns.at(-1)!.pid,
			]);
			const failed = turns[1]!.params.threadId;
			expect((await codex.of("thread/delete"))[0]!.params.threadId).toBe(
				failed,
			);
			expect(turns[2]!.params.threadId).not.toBe(failed);
		} finally {
			await codex.cleanup();
			configureLogging({ level: "silent" });
		}
	},
);
