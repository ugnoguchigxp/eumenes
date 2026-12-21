import { afterEach, expect, spyOn, test } from "bun:test";
import {
	appendFileSync,
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	configureLogging,
	createLogWriter,
	getLogger,
	rotatingLogFile,
	withLogContext,
	type LogFields,
} from "./logger";
import { createApp } from "../application/app";
import { appModules } from "../application/app-modules";
import { waitFor } from "./wait-for";

const dirs: string[] = [];
afterEach(() => {
	configureLogging({ level: "silent" });
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});
function temp() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-logs-"));
	dirs.push(dir);
	return dir;
}
function capture(level = "debug") {
	const lines: string[] = [];
	configureLogging({
		level,
		destination: {
			write: (line) => {
				lines.push(line);
			},
		},
	});
	return { lines, entries: () => lines.map((line) => JSON.parse(line)) };
}

test("JSONL records isolate concurrent context and exclude raw payloads and error messages", async () => {
	const output = capture();
	const log = getLogger("fixture");
	await Promise.all(
		["one", "two"].map((requestId) =>
			withLogContext({ requestId }, async () => {
				await Bun.sleep(requestId === "one" ? 2 : 1);
				const error = new Error("Bearer SECRET\n at SECRET");
				log.error(
					"fixture.failed",
					{
						runId: requestId,
						token: "SECRET",
						text: "PRIVATE",
						body: { key: "SECRET" },
					} as LogFields,
					error,
				);
			}),
		),
	);
	const entries = output.entries();
	expect(entries).toHaveLength(2);
	for (const entry of entries) {
		expect(entry.requestId).toBe(entry.runId);
		expect(entry.level).toBe("error");
		expect(entry.schemaVersion).toBe(1);
		expect(entry.time).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+\+09:00$/);
		expect(Math.abs(Date.parse(entry.time) - Date.now())).toBeLessThan(60_000);
		expect(entry.errorFrames.length).toBeGreaterThan(0);
	}
	expect(output.lines.join("")).not.toContain("SECRET");
	expect(output.lines.join("")).not.toContain("PRIVATE");
	log.info("fixture.outside");
	expect(output.entries().at(-1).requestId).toBeUndefined();
	// A rejected operation's repair note (a position and a rule) is kept for finding why it failed.
	log.warn("fixture.rejected", { repairHint: "children/0/title: rule" });
	expect(output.entries().at(-1).repairHint).toBe("children/0/title: rule");
});

test("file output rotates with bounded retention and private permissions", () => {
	const file = join(temp(), "logs/api.jsonl");
	const sink = rotatingLogFile(file, 160, 2);
	const writer = createLogWriter(sink);
	for (let count = 0; count < 8; count++)
		writer.info({ event: "fixture.record", count });
	sink.flush();
	const counts = [2, 1, 0].flatMap((n) =>
		readFileSync(n ? `${file}.${n}` : file, "utf8")
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line).count),
	);
	expect(counts).toEqual([5, 6, 7]);
	expect(statSync(file).mode & 0o777).toBe(0o600);
});

test("unwritable file leaves structured stderr destination working", () => {
	const dir = temp();
	const blocked = join(dir, "blocked");
	writeFileSync(blocked, "not a directory");
	const lines: string[] = [];
	configureLogging({
		file: join(blocked, "api.jsonl"),
		destination: {
			write: (line) => {
				lines.push(line);
			},
		},
	});
	expect(() => getLogger("fixture").info("fixture.continues")).not.toThrow();
	expect(JSON.parse(lines[0]!).event).toBe("fixture.continues");
});

test("a summarized operation changes INFO for its own stages only", async () => {
	const output = capture();
	const stages = getLogger("stages");
	await Promise.all(
		[true, false].map(async (summarized) =>
			withLogContext(
				{
					debugComponents: summarized ? ["stages"] : undefined,
					runId: summarized ? "voice" : "other",
				},
				async () => {
					await Bun.sleep(1);
					stages.info("stage.done");
					stages.warn("stage.slow");
					stages.error("stage.failed");
					getLogger("separate").info("separate.done");
				},
			),
		),
	);
	const levels = (id: string) =>
		output
			.entries()
			.filter((e) => e.runId === id)
			.map((e) => e.level);
	expect(levels("voice")).toEqual(["debug", "warn", "error", "info"]);
	expect(levels("other")).toEqual(["info", "warn", "error", "info"]);
	expect(output.lines.join("")).not.toContain("debugComponents");
});

test("throttled warnings fold repeats within a minute and report the folded count", () => {
	const output = capture("warn");
	const now = spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
	try {
		const log = getLogger("fixture-throttle");
		log.warnThrottled("fixture.repeated", { reason: "same_reason" });
		log.warnThrottled("fixture.repeated", { reason: "same_reason" });
		log.warnThrottled("fixture.repeated", { reason: "same_reason" });
		log.warnThrottled("fixture.repeated", { reason: "other_reason" });
		const entries = output.entries();
		expect(entries.map((e) => e.reason)).toEqual([
			"same_reason",
			"other_reason",
		]);
		expect(entries[0].count).toBeUndefined();
		now.mockReturnValue(1_700_000_000_000 + 60_000);
		log.warnThrottled("fixture.repeated", { reason: "same_reason" });
		const after = output.entries();
		expect(after).toHaveLength(3);
		expect(after[2]).toMatchObject({ reason: "same_reason", count: 3 });
	} finally {
		now.mockRestore();
	}
});

test("voice transport successes stay at debug and failures keep their severity", async () => {
	const output = capture();
	const app = createApp({
		token: "fixture",
		origin: "http://fixture",
		modules: [],
	});
	app.post("/api/voice/captures/audio", (c) =>
		c.json({}, c.req.query("bad") ? 400 : 200),
	);
	app.post("/api/voice/turns/:id/played", (c) =>
		c.json({}, c.req.query("bad") ? 500 : 200),
	);
	app.post("/api/other", (c) => c.json({}));
	for (const path of [
		"voice/captures/audio",
		"voice/turns/id/played",
		"voice/captures/audio?bad=1",
		"voice/turns/id/played?bad=1",
		"other",
	])
		await app.request("/api/" + path, {
			method: "POST",
			headers: { Authorization: "Bearer fixture", "content-length": "0" },
		});
	expect(
		output
			.entries()
			.filter((e) => e.event === "http.completed")
			.map((e) => [e.status, e.level]),
	).toEqual([
		[200, "debug"],
		[200, "debug"],
		[400, "warn"],
		[500, "error"],
		[200, "info"],
	]);
});

test("HTTP response IDs correlate auth failures and errors without URL or body secrets", async () => {
	const output = capture();
	const app = createApp({
		token: "SECRET",
		origin: "http://fixture",
		modules: appModules({
			larm: { status: () => ({ state: "unconfigured", capabilities: [] }) },
			conversation: {},
			dialogue: {},
			voice: {},
			queue: {},
			scheduler: {},
		} as unknown as Parameters<typeof appModules>[0]),
	});
	app.post("/api/fixture/:id", () => {
		throw new Error("provider said SECRET PRIVATE");
	});
	const denied = await app.request("/api/fixture/PRIVATE?token=SECRET", {
		method: "POST",
	});
	expect(denied.status).toBe(401);
	const failed = await app.request("/api/fixture/PRIVATE?token=SECRET", {
		method: "POST",
		headers: { Authorization: "Bearer SECRET", Origin: "http://fixture" },
		body: "PRIVATE",
	});
	expect(failed.status).toBe(500);
	expect(await failed.json()).toEqual({ error: "internal_error" });
	expect(failed.headers.get("Access-Control-Expose-Headers")).toBe(
		"X-Request-Id",
	);
	const entries = output.entries();
	for (const response of [denied, failed])
		expect(
			entries.some(
				(entry) =>
					entry.httpRequestId === response.headers.get("X-Request-Id") &&
					entry.event === "http.completed" &&
					entry.status === response.status,
			),
		).toBe(true);
	expect(
		entries.find(
			(entry) => entry.status === 500 && entry.event === "http.completed",
		).route,
	).toBe("/api/fixture/:id");
	expect(output.lines.join("")).not.toContain("SECRET");
	expect(output.lines.join("")).not.toContain("PRIVATE");
});

test("voice summaries are readable in one line and unchanged in JSON and timing tools", () => {
	const file = join(temp(), "api.jsonl");
	const row = {
		time: "2026-12-15T01:00:00.000Z",
		level: "info",
		component: "voice-dialogue",
		event: "voice.turn_summary",
		status: "played",
		runId: crypto.randomUUID(),
		utteranceId: crypto.randomUUID(),
		audioMs: 4800,
		asrMs: 16,
		llmMs: 820,
		ttsMs: 340,
		playbackMs: 5200,
		count: 4,
	};
	writeFileSync(file, JSON.stringify(row) + "\n");
	const run = (script: string, ...args: string[]) => {
		const result = Bun.spawnSync(
			[process.execPath, script, "--file", file, ...args],
			{ cwd: resolve(import.meta.dir, "../..") },
		);
		expect(result.exitCode).toBe(0);
		return result.stdout.toString().trim();
	};
	const pretty = run("scripts/logs.ts", "--id", row.runId);
	expect(pretty.split("\n")).toHaveLength(1);
	expect(pretty).toContain(
		"音声対話完了 ｜ 録音 4.8秒 ｜ ASR 16ms ｜ LLM 820ms ｜ TTS 340ms ｜ 再生 5.2秒 ｜ 4句",
	);
	expect(pretty).toContain(row.runId);
	expect(JSON.parse(run("scripts/logs.ts", "--json"))).toEqual(row);
	expect(run("scripts/voice-latency.ts")).toContain(
		row.utteranceId.slice(0, 8),
	);
});

test("log reader searches backups, matches exact IDs and skips malformed and partial records", () => {
	const file = join(temp(), "api.jsonl");
	const row = (id: string, level: string) =>
		JSON.stringify({
			time: "2026-10-08T01:00:00.000Z",
			level,
			event: "fixture.done",
			runId: id,
		});
	writeFileSync(
		`${file}.1`,
		`${row("one", "warn")}\n${row("one-more", "error")}\n`,
	);
	writeFileSync(
		file,
		`not-json\n${row("one", "error")}\n${row("one", "info")}\n{"partial":`,
	);
	const result = Bun.spawnSync(
		[
			process.execPath,
			"scripts/logs.ts",
			"--file",
			file,
			"--level",
			"warn",
			"--id",
			"one",
			"--json",
		],
		{ cwd: resolve(import.meta.dir, "../..") },
	);
	expect(result.exitCode).toBe(0);
	expect(
		result.stdout
			.toString()
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line).level),
	).toEqual(["warn", "error"]);
	expect(result.stderr.toString()).toContain("Skipped 1");
});

test("the logs script shows UTC and JST records in JST and filters --since by instant", () => {
	const file = join(temp(), "api.jsonl");
	const row = (time: string, n: number) =>
		JSON.stringify({ time, level: "info", component: "t", event: "t.e", n });
	writeFileSync(
		`${file}.1`,
		`${row("2026-10-17T13:00:00.000Z", 1)}\n${row("2026-10-17T20:00:00Z", 2)}\n`,
	);
	writeFileSync(file, `${row("2026-10-18T06:00:00.250+09:00", 3)}\n`);
	const run = (...extra: string[]) =>
		Bun.spawnSync(
			[process.execPath, "scripts/logs.ts", "--file", file, ...extra],
			{ cwd: resolve(import.meta.dir, "../..") },
		)
			.stdout.toString()
			.trim()
			.split("\n");
	expect(run().map((text) => text.split(" ")[0])).toEqual([
		"2026-10-17T22:00:00.000+09:00",
		"2026-10-18T05:00:00.000+09:00",
		"2026-10-18T06:00:00.250+09:00",
	]);
	// A --since without a zone is JST; 05:30 JST (= 20:30Z) keeps only the last record.
	expect(run("--since", "2026-10-18T05:30")).toHaveLength(1);
	expect(run("--since", "2026-10-17T20:30:00Z")).toHaveLength(1);
	expect(run("--json")[0]).toContain('"time":"2026-10-17T13:00:00.000Z"');
});

test("the logs script keeps records up to and including --until, alone or with --since", () => {
	const file = join(temp(), "api.jsonl");
	const row = (time: string, n: number) =>
		JSON.stringify({ time, level: "info", component: "t", event: "t.e", n });
	writeFileSync(
		`${file}.1`,
		`${row("2026-10-17T13:00:00.000Z", 1)}\n${row("2026-10-17T20:00:00Z", 2)}\n`,
	);
	writeFileSync(file, `${row("2026-10-18T06:00:00.250+09:00", 3)}\n`);
	const spawn = (...extra: string[]) =>
		Bun.spawnSync(
			[process.execPath, "scripts/logs.ts", "--file", file, "--json", ...extra],
			{ cwd: resolve(import.meta.dir, "../..") },
		);
	const run = (...extra: string[]) => {
		const result = spawn(...extra);
		expect(result.exitCode).toBe(0);
		const text = result.stdout.toString().trim();
		return text ? text.split("\n").map((line) => JSON.parse(line).n) : [];
	};
	// The end is inclusive: 05:00 JST is exactly the second record's instant (20:00Z).
	expect(run("--until", "2026-10-18T05:00")).toEqual([1, 2]);
	expect(run("--until", "2026-10-18T04:59:59.999")).toEqual([1]);
	expect(run("--until", "2026-10-17T20:00:00Z")).toEqual([1, 2]);
	expect(run("--until", "2026-10-18T06:00:00.250+09:00")).toEqual([1, 2, 3]);
	// A date without a time is 00:00 JST (= 2026-10-17T15:00Z).
	expect(run("--until", "2026-10-18")).toEqual([1]);
	expect(run("--until", "2026-10-17T21:59:59.999")).toEqual([]);
	// Combined with --since, both ends are inclusive, and an equal start and end is one instant.
	expect(
		run("--since", "2026-10-17T22:00", "--until", "2026-10-18T05:00"),
	).toEqual([1, 2]);
	expect(
		run("--since", "2026-10-17T22:00:00.001", "--until", "2026-10-18T06:00"),
	).toEqual([2]);
	expect(
		run("--since", "2026-10-17T20:00:00Z", "--until", "2026-10-18T05:00"),
	).toEqual([2]);
	for (const extra of [
		["--until", "yesterday"],
		["--until", "2026-13-40"],
		["--until"],
		["--since", "2026-10-18T06:00", "--until", "2026-10-18T05:59:59.999"],
		["--since", "2026-10-18T05:00:00Z", "--until", "2026-10-18T05:00"],
	]) {
		const result = spawn(...extra);
		expect(result.exitCode).toBe(2);
		expect(result.stdout.toString()).toBe("");
	}
});

test("the logs script treats the epoch and earlier as real --since and --until bounds", () => {
	const file = join(temp(), "api.jsonl");
	const row = (time: string, n: number) =>
		JSON.stringify({ time, level: "info", component: "t", event: "t.e", n });
	writeFileSync(
		file,
		`${row("1969-12-31T23:59:59Z", 1)}\n${row("1970-01-01T00:00:00Z", 2)}\n${row("1970-01-01T00:00:01Z", 3)}\n`,
	);
	const run = (...extra: string[]) => {
		const result = Bun.spawnSync(
			[process.execPath, "scripts/logs.ts", "--file", file, "--json", ...extra],
			{ cwd: resolve(import.meta.dir, "../..") },
		);
		expect(result.exitCode).toBe(0);
		const text = result.stdout.toString().trim();
		return text ? text.split("\n").map((line) => JSON.parse(line).n) : [];
	};
	// A pre-epoch --until alone has no start to conflict with.
	expect(run("--until", "1969-12-31T23:59:59Z")).toEqual([1]);
	// An epoch --since is a start bound, so the earlier record is left out.
	expect(
		run("--since", "1970-01-01T00:00:00Z", "--until", "1970-01-01T00:00:00Z"),
	).toEqual([2]);
	expect(run("--since", "1970-01-01T00:00:00Z")).toEqual([2, 3]);
});

test("following logs survives rotation without duplicates and retries an incomplete final line", async () => {
	const file = join(temp(), "api.jsonl");
	const sink = rotatingLogFile(file, 200, 4);
	const row = (count: number) =>
		JSON.stringify({
			time: "2026-10-08T01:00:00.000Z",
			level: "info",
			event: "fixture.record",
			count,
		});
	sink.write(row(1) + "\n");
	sink.flush();
	const child = Bun.spawn(
		[process.execPath, "scripts/logs.ts", "--file", file, "--follow", "--json"],
		{ cwd: resolve(import.meta.dir, "../.."), stdout: "pipe", stderr: "pipe" },
	);
	let output = "";
	const read = (async () => {
		const reader = child.stdout.getReader();
		const decoder = new TextDecoder();
		for (;;) {
			const chunk = await reader.read();
			if (chunk.done) break;
			output += decoder.decode(chunk.value, { stream: true });
		}
	})();
	const errors = new Response(child.stderr).text();
	async function until(count: number) {
		await waitFor(() => output.includes(`"count":${count}`));
		expect(output).toContain(`"count":${count}`);
	}
	try {
		await until(1);
		sink.write(row(2) + "\n");
		sink.write(row(3) + "\n");
		sink.flush();
		await until(3);
		const partial = row(4);
		appendFileSync(file, partial.slice(0, 20));
		await Bun.sleep(1100);
		expect(output).not.toContain('"count":4');
		appendFileSync(file, partial.slice(20) + "\n");
		await until(4);
		child.kill("SIGTERM");
		expect(await child.exited).toBe(0);
		await read;
		expect(
			output
				.trim()
				.split("\n")
				.map((line) => JSON.parse(line).count),
		).toEqual([1, 2, 3, 4]);
		expect(await errors).toBe("");
	} finally {
		if (child.exitCode === null) child.kill("SIGKILL");
		await child.exited;
		await read;
	}
}, 15000);

test("following logs with --until shows records at the end instant and skips newer appended ones", async () => {
	const file = join(temp(), "api.jsonl");
	const row = (time: string, n: number) =>
		JSON.stringify({ time, level: "info", component: "t", event: "t.e", n });
	// --until 2026-10-18T05:00 (JST) is exactly 2026-10-17T20:00:00Z.
	writeFileSync(file, `${row("2026-10-17T20:00:00Z", 1)}\n`);
	const child = Bun.spawn(
		[
			process.execPath,
			"scripts/logs.ts",
			"--file",
			file,
			"--follow",
			"--json",
			"--until",
			"2026-10-18T05:00",
		],
		{ cwd: resolve(import.meta.dir, "../.."), stdout: "pipe", stderr: "pipe" },
	);
	let output = "";
	const read = (async () => {
		const reader = child.stdout.getReader();
		const decoder = new TextDecoder();
		for (;;) {
			const chunk = await reader.read();
			if (chunk.done) break;
			output += decoder.decode(chunk.value, { stream: true });
		}
	})();
	const errors = new Response(child.stderr).text();
	const numbers = () =>
		output
			.trim()
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line).n);
	try {
		await waitFor(() => output.includes('"n":1'));
		// One append: a record 1 ms past the end, then one exactly at the end.
		// Waiting for the later record proves the newer one was read and dropped.
		appendFileSync(
			file,
			`${row("2026-10-17T20:00:00.001Z", 2)}\n${row("2026-10-18T05:00:00+09:00", 3)}\n`,
		);
		await waitFor(() => output.includes('"n":3'));
		expect(numbers()).toEqual([1, 3]);
		child.kill("SIGTERM");
		expect(await child.exited).toBe(0);
		await read;
		expect(numbers()).toEqual([1, 3]);
		expect(await errors).toBe("");
	} finally {
		if (child.exitCode === null) child.kill("SIGKILL");
		await child.exited;
		await read;
	}
}, 15000);

test("file output resumes after a transient failure with one notice per outage", () => {
	const dir = temp();
	const file = join(dir, "logs/api.jsonl");
	writeFileSync(join(dir, "logs"), "blocker");
	let clock = 0;
	const events: string[] = [];
	const original = process.stderr.write;
	process.stderr.write = ((chunk: string | Uint8Array) => {
		events.push(JSON.parse(String(chunk)).event);
		return true;
	}) as typeof process.stderr.write;
	try {
		const sink = rotatingLogFile(file, 1024, 2, { now: () => clock });
		sink.write('{"n":1}\n');
		sink.flush();
		clock = 500;
		sink.write('{"n":2}\n');
		sink.flush();
		expect(events).toEqual(["logging.file_unavailable"]);
		rmSync(join(dir, "logs"));
		sink.write('{"n":3}\n');
		sink.flush();
		expect(() => readFileSync(file, "utf8")).toThrow();
		clock = 1_000;
		sink.write('{"n":4}\n');
		sink.flush();
		expect(readFileSync(file, "utf8")).toBe('{"n":4}\n');
		expect(events).toEqual([
			"logging.file_unavailable",
			"logging.file_recovered",
		]);
		rmSync(join(dir, "logs"), { recursive: true, force: true });
		writeFileSync(join(dir, "logs"), "blocker");
		sink.write('{"n":5}\n');
		sink.flush();
		expect(events.at(-1)).toBe("logging.file_unavailable");
		expect(events).toHaveLength(3);
	} finally {
		process.stderr.write = original;
	}
});

test("records are buffered and written in a batch on flush, interval, error level and exit", async () => {
	const file = join(temp(), "logs/api.jsonl");
	const sink = rotatingLogFile(file, 1024 * 1024, 2);
	const info = (n: number) => `{"level":"info","n":${n}}\n`;
	sink.write(info(1));
	sink.write(info(2));
	expect(readFileSync(file, "utf8")).toBe("");
	sink.flush();
	expect(readFileSync(file, "utf8")).toBe(info(1) + info(2));
	sink.write(info(3));
	await Bun.sleep(250);
	expect(readFileSync(file, "utf8")).toBe(info(1) + info(2) + info(3));
	sink.write(info(4));
	sink.write('{"level":"error","n":5}\n');
	expect(readFileSync(file, "utf8")).toContain('"n":5');
	expect(readFileSync(file, "utf8")).toContain('"n":4');
	sink.close();
});

test("buffered records survive process exit and a rotation keeps their order", async () => {
	const dir = temp();
	const file = join(dir, "api.jsonl");
	const script = join(dir, "child.ts");
	writeFileSync(
		script,
		`import { rotatingLogFile } from ${JSON.stringify(resolve(import.meta.dir, "logger.ts"))};
const sink = rotatingLogFile(${JSON.stringify(file)}, 120, 3);
for (let n = 1; n <= 6; n++) sink.write(JSON.stringify({ level: "info", n }) + "\\n");
process.exit(0);`,
	);
	const result = Bun.spawnSync([process.execPath, script]);
	expect(result.exitCode).toBe(0);
	const numbers = [3, 2, 1, 0].flatMap((n) => {
		const path = n ? `${file}.${n}` : file;
		return existsSync(path)
			? readFileSync(path, "utf8")
					.trim()
					.split("\n")
					.map((line) => JSON.parse(line).n)
			: [];
	});
	expect(numbers).toEqual([1, 2, 3, 4, 5, 6]);
});

test("sections keeps whole sections within 4096 characters and marks how many were left out", () => {
	const output = capture();
	const log = getLogger("inference");
	const section = (n: number) => `user:text:${n}:${"a".repeat(12)}`;
	const short = [section(1), section(2)].join("|");
	log.info("inference.input_sections", {
		sections: short,
		conversationId: "c1",
	});
	const parts = Array.from({ length: 400 }, (_, i) => section(i));
	log.info("inference.input_sections", { sections: parts.join("|") });
	log.info("inference.attempt_started", { reason: "x".repeat(257) });
	const [a, b, c] = output.entries();
	expect(a.sections).toBe(short);
	expect(a.conversationId).toBe("c1");
	const kept = (b.sections as string).split("|");
	const marker = kept.pop()!;
	expect((b.sections as string).length).toBeLessThanOrEqual(4096);
	expect(kept.every((part, i) => part === parts[i])).toBe(true);
	expect(marker).toBe(`…+${parts.length - kept.length}`);
	// One more section would not have fit.
	expect(
		[...kept, parts[kept.length]!, `…+${parts.length - kept.length - 1}`].join(
			"|",
		).length,
	).toBeGreaterThan(4096);
	// Other strings keep their 256-character limit.
	expect(c.reason).toBeUndefined();
});

test("MCP diagnostics keep numeric counts and local tool kinds but no remote names or payloads", () => {
	const output = capture();
	const log = getLogger("kakudo");
	log.info("kakudo.ready", { count: 16, enabledCount: 12 });
	log.warn("kakudo.optional_tool_mismatch", { kind: "fixture_tool" });
	log.warn("kakudo.connection_failed", {
		toolCount: 8,
		duplicateTools: "PRIVATE",
		missingTools: "PRIVATE",
	} as LogFields);
	log.warn("kakudo.connection_failed", {
		toolCount: "PRIVATE",
		enabledCount: -1,
	} as unknown as LogFields);
	const entries = output.entries();
	expect(entries[0]).toMatchObject({ count: 16, enabledCount: 12 });
	expect(entries[1].kind).toBe("fixture_tool");
	expect(entries[2].toolCount).toBe(8);
	expect(entries[3].toolCount).toBeUndefined();
	expect(entries[3].enabledCount).toBeUndefined();
	expect(output.lines.join("")).not.toContain("PRIVATE");
});
