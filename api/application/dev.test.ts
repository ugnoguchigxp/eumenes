import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createClient } from "../../client";
import { readSse } from "../../client/sse";
import { devAddresses } from "../../scripts/dev";
import { createWebApply } from "../../scripts/dev-web-apply";
import { waitFor } from "../infrastructure/wait-for";

const root = resolve(import.meta.dir, "../..");
const devDirectory = () => realpathSync(mkdtempSync("/tmp/eumenes-dev-"));
async function port() {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response(),
	});
	const selected = server.port!;
	await server.stop(true);
	return selected;
}
function launch(
	apiPort: number,
	webPort: number,
	webHost = "127.0.0.1",
	webArgs?: string[],
	dir = devDirectory(),
) {
	const child = spawn(
		process.execPath,
		[
			"run",
			"dev",
			"--",
			...(webArgs ??
				(webHost === "127.0.0.1"
					? ["--port", String(webPort)]
					: [`--port=${webPort}`, "--host=localhost"])),
		],
		{
			cwd: root,
			detached: true,
			stdio: ["ignore", "pipe", "pipe"],
			env: {
				PATH: `${join(dir, "bin")}:${process.env.PATH ?? ""}`,
				EUMENES_TEST_DEV_CONTROL_ROOT: dir,
				EUMENES_VITE_CACHE_DIR: join(dir, "vite"),
				EUMENES_API_TOKEN: "fixture-api-token-long-enough",
				EUMENES_DB: join(dir, "db.sqlite3"),
				EUMENES_CLAUDE_WORK_RUNNER_AUTOSTART: "0",
				EUMENES_KEY_DIR: join(dir, "keys"),
				EUMENES_PORT: String(apiPort),
				EUMENES_HOST: "127.0.0.1",
				// Combined dev must use the API it launches, not a stale proxy target.
				EUMENES_PROXY_URL: "http://127.0.0.1:1",
				EUMENES_SECRET_KEY: "",
				LARM_API_TOKEN: "",
				LARM_CONTROL_TOKEN: "",
				LARM_PROFILE: "test-profile",
				LARM_AUDIENCE: "saaa-desktop",
				EUMENES_TTS_VOICE: "",
			},
		},
	);
	let output = "";
	child.stdout.on("data", (bytes) => {
		output += String(bytes);
	});
	child.stderr.on("data", (bytes) => {
		output += String(bytes);
	});
	const exited = new Promise<number | null>((resolve, reject) => {
		child.once("error", reject);
		child.once("close", (code) => resolve(code));
	});
	function signal(value: "SIGINT" | "SIGTERM" | "SIGKILL") {
		try {
			process.kill(-child.pid!, value);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
	}
	return {
		exited,
		signal,
		output: () => output,
		async close() {
			signal("SIGTERM");
			const timeout = setTimeout(() => signal("SIGKILL"), 5000);
			try {
				await exited;
			} finally {
				clearTimeout(timeout);
				rmSync(dir, { recursive: true, force: true });
			}
		},
	};
}
async function get(url: string) {
	// Stand in for the SPA: the dev proxy only authorizes same-origin browser requests.
	return fetch(url, {
		headers: { "sec-fetch-site": "same-origin" },
		signal: AbortSignal.timeout(500),
	}).catch(() => null);
}

test.each(["127.0.0.1", "localhost"])(
	"bun run dev serves browser requests on %s and Ctrl+C releases both ports",
	async (webHost) => {
		const apiPort = await port(),
			webPort = await port();
		const dev = launch(apiPort, webPort, webHost);
		try {
			const url = `http://${webHost}:${webPort}/api/status`;
			let latest: Response | null = null;
			// A server that never answers fails the assertion below, with its output. It listens first and
			// says "starting" until recovery and start are done.
			await waitFor(
				async () => {
					latest = await get(url);
					return (
						!!latest?.ok &&
						((await latest.clone().json()) as { phase?: string }).phase ===
							"ready"
					);
				},
				{ timeout: 10000, interval: 50 },
			).catch(() => {});
			const response = latest as Response | null;
			expect(response?.status, dev.output()).toBe(200);
			expect(await response!.json()).toMatchObject({
				service: "eumenes",
				phase: "ready",
				larm: { state: "unconfigured", capabilities: [] },
			});
			const browserResponse = await fetch(url, {
				headers: { Origin: `http://${webHost}:${webPort}` },
				signal: AbortSignal.timeout(1000),
			});
			expect(browserResponse.status, await browserResponse.text()).toBe(200);
			const foreignResponse = await fetch(url, {
				headers: { Origin: "http://foreign.invalid" },
				signal: AbortSignal.timeout(1000),
			});
			expect(foreignResponse.status).toBe(403);
			expect(dev.output()).not.toContain("ECONNREFUSED");
			dev.signal("SIGINT");
			await dev.exited;
			expect(await get(`http://127.0.0.1:${apiPort}/api/status`)).toBeNull();
			expect(await get(url)).toBeNull();
		} finally {
			await dev.close();
		}
	},
	15000,
);

for (const args of [["--host"], ["--host", "0.0.0.0"]]) {
	test(`dev refuses ${args.join(" ")} before exposing the authenticated proxy`, async () => {
		const apiPort = await port(),
			webPort = await port();
		const dev = launch(apiPort, webPort, "127.0.0.1", [
			"--port",
			String(webPort),
			...args,
		]);
		try {
			expect(await dev.exited).toBe(1);
			expect(dev.output()).toContain("loopback_host_required");
			expect(await get(`http://127.0.0.1:${apiPort}/api/status`)).toBeNull();
			expect(await get(`http://127.0.0.1:${webPort}/`)).toBeNull();
		} finally {
			await dev.close();
		}
	}, 10000);
}

test("occupied API port is reported without starting Web or stopping its owner", async () => {
	const owner = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response("existing API"),
	});
	const webPort = await port();
	const dev = launch(owner.port!, webPort);
	try {
		expect(await dev.exited).toBe(1);
		expect(dev.output()).toContain("already in use");
		expect(await get(`http://127.0.0.1:${webPort}/`)).toBeNull();
		expect(await (await get(`http://127.0.0.1:${owner.port}/`))!.text()).toBe(
			"existing API",
		);
	} finally {
		await dev.close();
		await owner.stop(true);
	}
}, 10000);

test("Vite port failure stops the API instead of silently moving Web to another port", async () => {
	const owner = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response("existing Web"),
	});
	const apiPort = await port();
	const dev = launch(apiPort, owner.port!);
	try {
		expect(await dev.exited, dev.output()).toBe(1);
		expect(dev.output()).toContain("already in use");
		expect(await get(`http://127.0.0.1:${apiPort}/api/status`)).toBeNull();
		expect(await (await get(`http://127.0.0.1:${owner.port}/`))!.text()).toBe(
			"existing Web",
		);
	} finally {
		await dev.close();
		await owner.stop(true);
	}
}, 15000);

test("empty EUMENES_HOST, EUMENES_PORT and EUMENES_ORIGIN are treated as unset", () => {
	expect(
		devAddresses(["--port", "55173"], {
			EUMENES_HOST: "",
			EUMENES_PORT: "  ",
			EUMENES_ORIGIN: "",
		}),
	).toEqual({
		host: "127.0.0.1",
		port: 8787,
		webUrl: "http://127.0.0.1:55173",
		origin: "http://127.0.0.1:55173",
	});
});

test("dev.ts gives the API a kill grace longer than its own shutdown deadline", async () => {
	const source = await Bun.file(join(root, "scripts/dev.ts")).text();
	expect(source).toContain("PROCESS_SHUTDOWN_DEADLINE_MS + 1_000");
	expect(source).toContain("graceMs: API_KILL_GRACE_MS");
});

async function devApply(dir: string, args: string[] = []) {
	const child = Bun.spawn([process.execPath, "run", "dev:apply", ...args], {
		cwd: root,
		env: { PATH: process.env.PATH, EUMENES_TEST_DEV_CONTROL_ROOT: dir },
		stdout: "pipe",
		stderr: "pipe",
	});
	const [code, stdout, stderr] = await Promise.all([
		child.exited,
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
	]);
	return { code, stdout, stderr };
}

test("dev:apply requires a managed launcher and accepts no arguments", async () => {
	const dir = devDirectory();
	try {
		const absent = await devApply(dir);
		expect(absent.code).toBe(1);
		expect(absent.stderr).toContain("No managed development launcher");
		const args = await devApply(dir, ["api"]);
		expect(args.code).toBe(1);
		expect(args.stderr).toContain("Usage: bun run dev:apply");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("Web apply waits for the matching reply and ignores a timed-out request's reply", async () => {
	const web = createWebApply();
	const first = new AbortController();
	let staleId = "";
	const timedOut = web.refresh(({ id }) => {
		staleId = id;
	}, first.signal);
	first.abort();
	await expect(timedOut).rejects.toThrow();
	const second = new AbortController();
	let nextId = "";
	const failed = web.refresh(({ id }) => {
		nextId = id;
	}, second.signal);
	web.receive({ id: staleId, ok: true });
	web.receive({ id: nextId, ok: false });
	await expect(failed).rejects.toThrow("Vite could not refresh");
});

function prepareApplyWeb(dir: string) {
	const web = join(dir, "web");
	mkdirSync(web);
	symlinkSync(join(root, "node_modules"), join(web, "node_modules"));
	writeFileSync(
		join(web, "index.html"),
		'<script type="module" src="/version.ts"></script>\n',
	);
	const module = join(web, "version.ts");
	writeFileSync(module, 'export const version = "before-apply";\n');
	const config = join(dir, "vite.config.mts");
	writeFileSync(
		config,
		`
import base from ${JSON.stringify(join(root, "vite.config.ts"))};
export default (env) => {
  const config = base(env);
  return {
    ...config,
    root: ${JSON.stringify(web)},
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { ...config.server, fs: { ...config.server.fs, allow: [${JSON.stringify(web)}] } },
    plugins: [
      ...config.plugins.filter(plugin => plugin.name !== "eumenes-excalidraw-assets"),
      { name: "fixture-web-pid", configureServer(server) {
        server.middlewares.use((_request, response, next) => {
          response.setHeader("x-fixture-web-pid", String(process.pid));
          next();
        });
      } },
    ],
  };
};
`,
	);
	return { config, module };
}

function apiStartPids(output: string) {
	return output
		.split("\n")
		.filter((line) => line.includes('"event":"server.starting"'))
		.map((line) => (JSON.parse(line) as { pid: number }).pid);
}

test("dev:apply replaces the API and keeps the same Claude Code terminal and Web server", async () => {
	const apiPort = await port(),
		webPort = await port();
	const dir = devDirectory();
	const live = process.env.EUMENES_LIVE_TERMINAL_APPLY === "1";
	const claude = live ? Bun.which("claude") : undefined;
	if (live && !claude)
		throw new Error("Claude Code is required for the live terminal check");
	mkdirSync(join(dir, "bin"));
	const program = claude
		? `exec '${claude.replaceAll("'", "'\\''")}' "$@"\n`
		: 'while IFS= read -r line; do\n  printf "received-by=%s:%s\\n" "$$" "$line"\ndone\n';
	writeFileSync(
		join(dir, "bin", "claude"),
		`#!/bin/sh\nprintf "terminal-pid=%s\\n" "$$"\n${program}`,
		{ mode: 0o700 },
	);
	const { config, module } = prepareApplyWeb(dir);
	const dev = launch(
		apiPort,
		webPort,
		"127.0.0.1",
		["--port", String(webPort), "--config", config],
		dir,
	);
	try {
		await waitFor(() => dev.output().includes("[dev] API and Web are ready."), {
			timeout: 20000,
			interval: 50,
		}).catch(() => {});
		expect(dev.output()).toContain("[dev] API and Web are ready.");
		const base = `http://127.0.0.1:${webPort}`;
		const before = await get(`${base}/version.ts`);
		expect(before?.status, dev.output()).toBe(200);
		const webPid = before?.headers.get("x-fixture-web-pid");
		expect(webPid).toMatch(/^\d+$/);
		expect(await before!.text()).toContain("before-apply");
		const initialApi = apiStartPids(dev.output());
		expect(initialApi).toHaveLength(1);
		const client = createClient(
			`http://127.0.0.1:${apiPort}`,
			"fixture-api-token-long-enough",
		);
		const terminal = await client.startTerminal({ cols: 90, rows: 30 });
		async function readTerminal(until: RegExp) {
			let text = "";
			const result = await readSse(
				(signal) => client.terminalOutput(terminal.id, signal),
				{
					signal: AbortSignal.timeout(5000),
					idleMs: 4000,
					onEvent(frame) {
						if (frame.event === "output" && frame.data)
							text += Buffer.from(frame.data, "base64").toString();
						return until.test(text);
					},
				},
			);
			expect(result, text).toBe("stopped");
			return text;
		}
		const oldTerminal = await readTerminal(
			live ? /Claude Code[^\r\n]*v\d/ : /terminal-pid=\d+/,
		);
		const pid = /terminal-pid=(\d+)/.exec(oldTerminal)?.[1];
		expect(pid).toMatch(/^\d+$/);

		writeFileSync(module, 'export const version = "after-apply";\n');
		expect(await (await get(`${base}/version.ts`))!.text()).toContain(
			"before-apply",
		);
		expect(apiStartPids(dev.output())).toEqual(initialApi);
		const applied = await devApply(dir);
		expect(applied.code, `${applied.stderr}\n${dev.output()}`).toBe(0);
		expect(applied.stdout).toContain("Both are ready.");

		const after = await get(`${base}/version.ts`);
		expect(after?.headers.get("x-fixture-web-pid")).toBe(webPid);
		expect(await after!.text()).toContain("after-apply");
		expect(await (await get(`${base}/api/status`))!.json()).toMatchObject({
			phase: "ready",
		});
		const started = apiStartPids(dev.output());
		expect(started).toHaveLength(2);
		expect(started[1]).not.toBe(initialApi[0]);
		expect((await client.terminals()).sessions).toEqual([terminal]);
		await client.terminalInput(
			terminal.id,
			live ? "terminal-continuity-check" : "same-terminal\r",
		);
		const resumed = await readTerminal(
			live ? /terminal-continuity-check/ : /received-by=\d+:same-terminal/,
		);
		expect(resumed).toContain(`terminal-pid=${pid}`);
		if (!live) expect(resumed).toContain(`received-by=${pid}:same-terminal`);
	} finally {
		await dev.close();
	}
}, 60000);
