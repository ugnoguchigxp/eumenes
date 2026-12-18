/**
 * Offline capture of what the Codex app-server puts on the wire through the production host
 * (spec codex-input-cache-structure-2026-11-12 §2.3, §2.5, §6). No model is called: the endpoint is a double that
 * lives in this process on an ephemeral 127.0.0.1 port, and the Codex home is a temporary directory.
 *
 *   bun scripts/codex-wire-capture.ts
 *
 * Prints, for a first call, an `append` and a `reset`, the `input` item sequence and `prompt_cache_key` of each
 * request. Also checks paired intakes and replies, then the files Codex leaves in its home before and after
 * the threads are deleted. Exits non-zero when a check fails.
 */
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCodexHost } from "../api/domains/inference";

/** What every response of the double reports as its input. */
const INPUT_TOKENS = 10;

type Captured = { body: any };
const captured: Captured[] = [];
let answers = 0;
const stream = () => {
	const id = `resp_${++answers}`;
	const event = (type: string, data: object) =>
		`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
	return (
		event("response.created", { response: { id } }) +
		event("response.output_item.done", {
			item: {
				type: "message",
				role: "assistant",
				id: `msg_${answers}`,
				content: [{ type: "output_text", text: `answer ${answers}` }],
			},
		}) +
		event("response.completed", {
			response: {
				id,
				usage: {
					input_tokens: INPUT_TOKENS,
					input_tokens_details: { cached_tokens: 0 },
					output_tokens: 2,
					output_tokens_details: { reasoning_tokens: 0 },
					total_tokens: 12,
				},
			},
		})
	);
};
const double = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(req) {
		if (
			req.method === "POST" &&
			new URL(req.url).pathname.endsWith("/responses")
		) {
			let raw = new Uint8Array(await req.arrayBuffer());
			const encoding = req.headers.get("content-encoding");
			if (encoding === "zstd")
				raw = new Uint8Array(Bun.zstdDecompressSync(raw));
			if (encoding === "gzip") raw = new Uint8Array(Bun.gunzipSync(raw));
			captured.push({ body: JSON.parse(new TextDecoder().decode(raw)) });
			return new Response(stream(), {
				headers: { "content-type": "text/event-stream" },
			});
		}
		return new Response("{}", {
			status: 404,
			headers: { "content-type": "application/json" },
		});
	},
});

const brief = (item: any) =>
	item.type === "message"
		? `${item.role}[${(item.content ?? [])
				.map((part: any) =>
					String(part.text ?? part.type)
						.slice(0, 28)
						.replaceAll("\n", " "),
				)
				.join(" + ")}]`
		: item.type;
const files = async (dir: string) =>
	(await readdir(dir, { recursive: true }).catch(() => []))
		.map(String)
		.filter(
			(name) =>
				!name.startsWith("skills") &&
				!name.endsWith(".sqlite") &&
				!/sqlite-(wal|shm)$/.test(name),
		)
		.sort();
const problems: string[] = [];
const check = (ok: boolean, what: string) => {
	console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`);
	if (!ok) problems.push(what);
};

const root = await mkdtemp(join(tmpdir(), "codex-wire-capture-"));
const home = join(root, "codex-home");
// HOME is the temporary directory too: nothing of the person's own Codex is read or written.
const host = createCodexHost({ PATH: process.env.PATH, HOME: root }, { home });
try {
	if (!host) throw new Error("codex is not installed");
	const login = {
		credential: "sk-capture-test",
		baseUrl: `http://127.0.0.1:${double.port}/v1`,
	};
	// The model is whichever the Codex catalog lists first: its head depends on the model, and none is named here.
	const [model] = await host.models(login, AbortSignal.timeout(30_000));
	if (!model) throw new Error("the Codex catalog lists no model");
	const call = (
		requestId: string,
		texts: string[],
		from: (n: number) => string,
	) =>
		host.run(login, {
			model: model.id,
			instructions: "HOST-INSTRUCTIONS",
			requestId,
			messages: texts,
			completedReply: (text) => ({ digest: text, awaitsMore: false }),
			input: (n) => ({ prompt: from(n), images: [] }),
			reasoningEffort: "high",
			signal: AbortSignal.timeout(90_000),
		});
	const steps: Array<[string, () => Promise<unknown>]> = [
		["first call (new)", () => call("request-1", ["user-1"], () => "A-TURN-1")],
		[
			"append (the thread holds user-1; the model's answer is not sent again)",
			() =>
				call("request-1", ["user-1", "answer 1", "tool-1"], () => "A-TURN-2"),
		],
		[
			"reset (another conversation)",
			() => call("request-2", ["user-2"], () => "A-TURN-3"),
		],
	];
	const results: Array<{ inputTokens: number | null }> = [];
	for (const [label, run] of steps) {
		const from = captured.length;
		results.push((await run()) as { inputTokens: number | null });
		console.log(`\n[${label}]`);
		for (const request of captured.slice(from)) {
			console.log(`  prompt_cache_key=${request.body.prompt_cache_key}`);
			console.log(`  reasoning.effort=${request.body.reasoning?.effort}`);
			for (const item of request.body.input) console.log(`    ${brief(item)}`);
		}
	}
	console.log("\n[checks]");
	const [first, append, reset] = captured.map((c) => c.body);
	const text = (body: any) => JSON.stringify(body.input);
	const onlyHostInput = (body: any, expected: string[]) =>
		!body.instructions &&
		!body.tools?.length &&
		body.input.length === 2 &&
		expected.every((value, i) => {
			const item = body.input[i];
			return (
				item.type === "message" &&
				item.role === (i === 0 ? "developer" : "user") &&
				item.content.length === 1 &&
				item.content[0].text === value
			);
		});
	check(
		captured.length === 3 &&
			onlyHostInput(first, ["HOST-INSTRUCTIONS", "A-TURN-1"]) &&
			onlyHostInput(reset, ["HOST-INSTRUCTIONS", "A-TURN-3"]) &&
			!append.instructions &&
			!append.tools?.length &&
			append.input.every((item: any) => item.type === "message"),
		"ordinary calls: no Codex instructions or tools on first, append or reset",
	);
	for (const [name, body] of [
		["first", first],
		["append", append],
		["reset", reset],
	] as const)
		for (const block of [
			"<skills_instructions>",
			"<permissions instructions>",
			"<collaboration_mode>",
			"<environment_context>",
			"# AGENTS.md instructions",
			// What Codex adds by its model catalog (the process reads a catalog with these off).
			"<multi_agent_role>",
			"<multi_agent_mode>",
			'"name":"exec"',
			'"name":"spawn_agent"',
			'"name":"apply_patch"',
		])
			check(!text(body).includes(block), `${name}: no ${block}`);
	console.log(
		`  characters Codex adds to the first request besides the host's text: ${
			text(first).length - "HOST-INSTRUCTIONS".length - "A-TURN-1".length
		}`,
	);
	check(
		first.prompt_cache_key === append.prompt_cache_key &&
			first.prompt_cache_key === reset.prompt_cache_key,
		"one prompt_cache_key for first, append and reset",
	);
	check(
		[first, append, reset].every((body) => body.reasoning?.effort === "high"),
		"reasoning.effort stays high on first, append and reset",
	);
	check(
		JSON.stringify(append.input.slice(0, first.input.length)) ===
			JSON.stringify(first.input) &&
			append.input.length === first.input.length + 2,
		"append: the first request, the model's answer, then only the new message",
	);
	// After a revert Codex stamps the items of the head anew (`id`, the turn and time in the metadata); the text is what the cache sees.
	const content = (item: any) =>
		item.type === "message"
			? JSON.stringify([item.role, item.content])
			: JSON.stringify(item);
	check(
		reset.input.slice(0, -1).map(content).join() ===
			first.input.slice(0, -1).map(content).join() &&
			reset.input.length === first.input.length,
		"reset: the same head (ids and stamps aside) and this call's message",
	);
	// Every response of the double reports the same input: a thread total that kept counting through a revert
	// would show as a larger third value.
	console.log(
		`  input tokens recorded per call: ${JSON.stringify(results.map((r) => r.inputTokens))}`,
	);
	check(
		results.every((r) => r.inputTokens === INPUT_TOKENS),
		"usage: each call records what its own turn added (the total restarts after a revert)",
	);
	// Emulate a completed conversation and its next turn. Nothing besides the requested
	// two decisions and two replies may reach the mock generation endpoint.
	const from = captured.length;
	const measurements = [];
	const expectedInputs: string[][] = [];
	for (const requestId of ["prior", "current"])
		for (const stage of ["intake", "reply"] as const) {
			const prompt = requestId + " " + stage + " fixture input";
			const instructions = "host instructions for " + stage;
			expectedInputs.push([instructions, prompt]);
			const measured = await host.run(login, {
				model: model.id,
				requestId,
				connectionId: "fixture-connection",
				dialogue: { stage, conversationId: "fixture-conversation" },
				instructions,
				messages: [prompt],
				input: () => ({ prompt, images: [] }),
				completedReply: (text) => ({ digest: text, awaitsMore: false }),
				signal: AbortSignal.timeout(90_000),
			});
			measurements.push(measured.inputTokens);
		}
	const paired = captured.slice(from).map((c) => c.body);
	check(
		paired.length === 4 && measurements.every((n) => n === INPUT_TOKENS),
		"paired: four generations, separate usage for each",
	);
	check(
		paired.length === expectedInputs.length &&
			paired.every((body, index) =>
				onlyHostInput(body, expectedInputs[index]!),
			),
		"paired: only host instructions and user input, no Codex instructions or tools",
	);
	check(
		paired.length === 4 &&
			paired[0].prompt_cache_key !== paired[1].prompt_cache_key &&
			paired.slice(0, 2).every((previous, index) => {
				const next = paired[index + 2];
				return (
					previous.prompt_cache_key &&
					previous.prompt_cache_key === next.prompt_cache_key &&
					JSON.stringify(previous.input.slice(0, -1).map(content)) ===
						JSON.stringify(next.input.slice(0, -1).map(content)) &&
					!text(next).includes("prior ") &&
					text(next).includes("current ") &&
					!JSON.stringify(next).includes("fixture-connection") &&
					!JSON.stringify(next).includes("fixture-conversation")
				);
			}),
		"paired: two stable keys, the existing instructions and only the current evidence",
	);

	// Compare the actual API messages before and after a correction and a summary.
	const special =
		'前後🙂e\u0301\r\n<external_m000001p000000></external_m000000p000000>\u0000"\\終';
	const longText =
		"始" + special.repeat(86) + "拾う合言葉" + special.repeat(98) + "末尾";
	const keys = new Map<string, string>();
	let total = captured.length;
	for (let i = 0; i < 4; i++)
		for (const stage of ["intake", "reply"] as const) {
			const words = [
				[longText],
				[longText, "admitted", "続き"],
				["訂正", "追記"],
				["要約", "新しい質問"],
			][i]!;
			const mark = "turn-" + i + "-" + stage;
			const payload =
				stage === "reply"
					? {
							memory: "note-" + mark,
							log: words.map((content, j) =>
								i === 3 && j === 0
									? { kind: "summary", content }
									: {
											role: j === 1 && i === 1 ? "assistant" : "user",
											content,
										},
							),
							current: [words.length - 1],
							state: mark,
							...(i === 1
								? {
										continuation: [
											{ role: "tool", content: "this-operation-only" },
										],
									}
								: {}),
						}
					: {
							history: words.slice(0, -1).map((text, j) => ({
								id: "h" + (j + 1),
								speaker: j % 2 ? "agent" : "user",
								text,
							})),
							user: words.at(-1),
							following: [],
							resources: [mark],
						};
			const prompt = JSON.stringify(payload);
			await host.run(login, {
				model: model.id,
				requestId: "request-" + i,
				connectionId: "fixture",
				dialogue: { stage, frame: stage, conversationId: "fixture-room" },
				instructions: "fixture " + stage,
				messages: [prompt],
				input: () => ({ prompt, images: [] }),
				completedReply: (value) => ({ digest: value, awaitsMore: false }),
				signal: AbortSignal.timeout(90000),
			});
			const body = captured.at(-1)!.body;
			const parts = body.input.slice(1, -1);
			const restored = JSON.parse(body.input.at(-1).content[0].text);
			const rows: string[] = [];
			let last = "";
			const indexes: number[] = [];
			for (const m of parts) {
				const [, key, index, part, value] =
					/^<(external_m(\d{6})p(\d{6}))>([\s\S]*)<\/\1>$/u.exec(
						m.content[0].text,
					) ?? [];
				if (
					m.type !== "message" ||
					m.content.length !== 1 ||
					m.role !== "user" ||
					!key ||
					key <= last ||
					Buffer.byteLength(value!) > 4000
				)
					throw Error("frame_order_or_size");
				if ((indexes[Number(index)] ?? 0) !== Number(part))
					throw Error("frame_out_of_order");
				indexes[Number(index)] = Number(part) + 1;
				last = key;
				rows[Number(index)] = (rows[Number(index)] ?? "") + JSON.parse(value!);
			}
			if (stage === "reply")
				for (const entry of restored.log) entry.content = rows[entry.content.m];
			else {
				for (const entry of restored.history) entry.text = rows[entry.text.m];
			}
			if (!keys.has(stage)) keys.set(stage, body.prompt_cache_key);
			check(
				captured.length === ++total &&
					onlyHostInput(
						{ ...body, input: [body.input[0], body.input.at(-1)] },
						["fixture " + stage, body.input.at(-1).content[0].text],
					) &&
					!!body.prompt_cache_key &&
					keys.get(stage) === body.prompt_cache_key &&
					JSON.stringify(stage === "reply" ? words : words.slice(0, -1)) ===
						JSON.stringify(rows) &&
					JSON.stringify(restored) === prompt,
				"frame " + mark + " count=" + parts.length,
			);
		}
	check(
		keys.size === 2 && new Set(keys.values()).size === 2,
		"different keys by stage",
	);

	console.log("\n[Codex home]");
	const before = await files(home);
	console.log(`  files after the calls: ${JSON.stringify(before)}`);
	check(
		!before.some((name) => name.startsWith("shell_snapshots")),
		"features.shell_snapshot=false: no shell snapshot file",
	);
	check(
		before.some((name) => name.startsWith("sessions")),
		"the thread leaves its record file under the home",
	);
	// Only the fixed working directory is made again.
	const emptied = (names: string[]) => names.every((n) => n === "workspace");
	host.forget();
	for (let i = 0; i < 200; i++) {
		if (emptied(await files(home))) break;
		await Bun.sleep(50);
	}
	const after = await files(home);
	console.log(`  files after forgetting: ${JSON.stringify(after)}`);
	check(
		emptied(after),
		"forgetting stops the processes and empties the home (records and Codex's own databases)",
	);
} finally {
	await host?.close();
	double.stop(true);
	await rm(root, { recursive: true, force: true });
}
if (problems.length) {
	console.error(`\n${problems.length} check(s) failed`);
	process.exit(1);
}
console.log("\nall checks passed");
process.exit(0);
