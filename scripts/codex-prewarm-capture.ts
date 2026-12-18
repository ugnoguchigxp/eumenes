/**
 * Check the CLI's generate=false requests, which the HTTP wire fixture cannot see.
 * Use a temporary home, synthetic instructions and a loopback WebSocket. No external model.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCodexHost } from "../api/domains/inference";
import { waitFor } from "../api/infrastructure/wait-for";

type Frame = {
	generate?: boolean;
	input: { type: string; role: string; content: { text: string }[] }[];
	tools?: unknown[];
	instructions?: string;
	prompt_cache_key: string;
	reasoning?: { effort?: string };
	text?: { format?: { schema?: unknown } };
};

const warmups: Frame[] = [];
const generations: Frame[] = [];
const prepared = new Set<string>();
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch(req, server) {
		if (server.upgrade(req)) return;
		return new Response("{}", { status: 404 });
	},
	websocket: {
		message(socket, data) {
			const frame = JSON.parse(String(data)) as Frame;
			const warm = frame.generate === false;
			if (warm) {
				warmups.push(frame);
				prepared.add(frame.prompt_cache_key);
			} else {
				generations.push(frame);
				prepared.delete(frame.prompt_cache_key);
			}
			const id = "resp_" + (warmups.length + generations.length);
			socket.send(
				JSON.stringify({ type: "response.created", response: { id } }),
			);
			if (!warm)
				socket.send(
					JSON.stringify({
						type: "response.output_item.done",
						item: {
							type: "message",
							role: "assistant",
							id: "msg_" + id,
							content: [{ type: "output_text", text: "{}" }],
						},
					}),
				);
			socket.send(
				JSON.stringify({
					type: "response.completed",
					response: {
						id,
						usage: {
							input_tokens: 10,
							output_tokens: warm ? 0 : 2,
							total_tokens: warm ? 10 : 12,
						},
					},
				}),
			);
		},
	},
});

const root = await mkdtemp(join(tmpdir(), "codex-prewarm-"));
const host = createCodexHost(
	{ PATH: process.env.PATH, HOME: root },
	{ home: join(root, "codex-home") },
);
try {
	assert(host, "codex is required");
	const login = {
		credential: "sk-capture-test",
		baseUrl: "http://127.0.0.1:" + server.port + "/v1",
	};
	const [model] = await host.models(login, AbortSignal.timeout(30_000));
	assert(model);
	const keys = new Map<string, string>();
	const schema = {
		type: "object",
		properties: {},
		additionalProperties: false,
	};
	for (let n = 0; n < 3; n++) {
		for (const stage of ["intake", "reply"] as const) {
			const instructions = "fixture " + stage + "\n" + "考える。".repeat(600);
			const prompt = "current " + n + " " + stage;
			const before = generations.length;
			await host.run(login, {
				model: model.id,
				requestId: "fixture-" + n,
				connectionId: "fixture",
				dialogue: { stage, conversationId: "fixture" },
				instructions,
				messages: [prompt],
				input: () => ({ prompt, images: [] }),
				reasoningEffort: "high",
				...(stage === "intake" ? { outputSchema: schema } : {}),
				completedReply: (text) => ({ digest: text, awaitsMore: false }),
				signal: AbortSignal.timeout(30_000),
			});
			assert.equal(generations.length, before + 1);
			const body = generations[before]!;
			assert(body.prompt_cache_key);
			if (!keys.has(stage)) keys.set(stage, body.prompt_cache_key);
			assert.equal(body.prompt_cache_key, keys.get(stage));
			assert.equal(body.reasoning?.effort, "high");
			if (stage === "intake")
				assert.deepEqual(body.text?.format?.schema, schema);
			assert.deepEqual(
				body.input.map((m) => [m.type, m.role, m.content.map((c) => c.text)]),
				[
					["message", "developer", [instructions]],
					["message", "user", [prompt]],
				],
			);
		}
		// Let each prepared thread actually send its warmup before the next turn claims it.
		await waitFor(() => [...keys.values()].every((key) => prepared.has(key)));
	}
	assert.equal(new Set(keys.values()).size, 2);
	assert(warmups.length >= generations.length);
	assert(warmups.every((frame) => frame.input.length === 0));
	assert(
		[...generations, ...warmups].every(
			(frame) => !frame.instructions && !frame.tools?.length,
		),
	);
	console.log(
		"passed",
		generations.length,
		"generations and",
		warmups.length,
		"empty warmups",
	);
} finally {
	await host?.close();
	server.stop(true);
	await rm(root, { recursive: true, force: true });
}
