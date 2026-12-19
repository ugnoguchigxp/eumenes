import { createServer } from "node:net";
import { resolve } from "node:path";
import { resolveApiToken } from "../api/infrastructure/auth-config";
import { PROCESS_SHUTDOWN_DEADLINE_MS } from "../api/infrastructure/shutdown";
import { waitForShared } from "../api/infrastructure/wait-for-shared";
import { openDevControl } from "./dev-control";
import { createWebApply } from "./dev-web-apply";
import {
	createTerminalHost,
	TERMINAL_HOST_SOCKET,
} from "../api/domains/terminals";

const root = resolve(import.meta.dir, "..");
// Vite needs no provider credentials (LARM token etc.); pass only this allowlist.
const viteEnvKeys = [
	"PATH",
	"HOME",
	"TMPDIR",
	"LANG",
	"TERM",
	"NODE_ENV",
	"EUMENES_ORIGIN",
	"EUMENES_PROXY_URL",
	"EUMENES_DB",
	"EUMENES_KEY_DIR",
	"EUMENES_VITE_CACHE_DIR",
] as const;
function viteEnv(source: Record<string, string | undefined>, apiToken: string) {
	const picked: Record<string, string> = {};
	for (const key of viteEnvKeys) {
		const value = source[key];
		if (value !== undefined) picked[key] = value;
	}
	return { ...picked, EUMENES_API_TOKEN: apiToken };
}
type Child = ReturnType<typeof Bun.spawn>;
const API_KILL_GRACE_MS = PROCESS_SHUTDOWN_DEADLINE_MS + 1_000;
const WEB_KILL_GRACE_MS = 12_000;
type Managed = { child: Child; graceMs: number; stopping?: boolean };

/** Same rule as config.ts: empty or whitespace-only means unset. */
export function devAddresses(
	webArgs: readonly string[],
	env: Record<string, string | undefined>,
) {
	let webPort = 5173;
	let webHost = "127.0.0.1";
	for (let i = 0; i < webArgs.length; i++) {
		if (webArgs[i] === "--port") webPort = Number(webArgs[++i]);
		else if (webArgs[i]!.startsWith("--port="))
			webPort = Number(webArgs[i]!.slice("--port=".length));
		else if (webArgs[i] === "--host") {
			const selectedHost = webArgs[++i];
			if (!selectedHost || selectedHost.startsWith("-"))
				throw new Error("loopback_host_required");
			webHost = selectedHost;
		} else if (webArgs[i]!.startsWith("--host="))
			webHost = webArgs[i]!.slice("--host=".length);
	}
	if (!["127.0.0.1", "localhost"].includes(webHost))
		throw new Error("loopback_host_required");
	if (!Number.isInteger(webPort) || webPort < 1 || webPort > 65535)
		throw new Error("Vite port must be between 1 and 65535");
	const host = env.EUMENES_HOST?.trim() || "127.0.0.1";
	const port = Number(env.EUMENES_PORT?.trim() || 8787);
	if (!["127.0.0.1", "localhost"].includes(host))
		throw new Error("loopback_host_required");
	if (!Number.isInteger(port) || port < 1 || port > 65535)
		throw new Error("EUMENES_PORT must be between 1 and 65535");
	const webUrl = `http://${webHost}:${webPort}`;
	return { host, port, webUrl, origin: env.EUMENES_ORIGIN?.trim() || webUrl };
}

async function available(host: string, port: number) {
	const probe = createServer();
	await new Promise<void>((resolve, reject) => {
		probe.once("error", reject);
		probe.listen(port, host, () =>
			probe.close((error) => (error ? reject(error) : resolve())),
		);
	});
}

async function waitForApiStatus(
	url: string,
	token: string,
	signal: AbortSignal,
	fullyReady: boolean,
) {
	while (!signal.aborted) {
		try {
			const response = await fetch(`${url}/api/status`, {
				headers: { Authorization: `Bearer ${token}` },
				signal: AbortSignal.any([signal, AbortSignal.timeout(500)]),
			});
			const body = (await response.json()) as {
				service?: string;
				phase?: string;
			};
			if (
				response.ok &&
				body.service === "eumenes" &&
				(!fullyReady || body.phase === "ready")
			)
				return;
		} catch {
			// The API is still starting; its exit is monitored separately.
		}
		await Bun.sleep(100);
	}
	signal.throwIfAborted();
}

function startApi(env: Record<string, string | undefined>) {
	const ready = Promise.withResolvers<void>();
	const child = Bun.spawn([process.execPath, "api/application/server.ts"], {
		cwd: root,
		env,
		stdin: "inherit",
		stdout: "inherit",
		stderr: "inherit",
		ipc(message) {
			if (message === "server.ready") ready.resolve();
		},
	});
	return { child, graceMs: API_KILL_GRACE_MS, ready: ready.promise };
}

async function waitForApi(
	api: ReturnType<typeof startApi>,
	url: string,
	token: string,
	lifetime: AbortSignal,
	fullyReady = false,
) {
	const timeout = AbortSignal.timeout(fullyReady ? 60_000 : 30_000);
	const waiting = new AbortController();
	const signal = AbortSignal.any([timeout, lifetime, waiting.signal]);
	try {
		await Promise.race([
			(async () => {
				if (fullyReady) await waitForShared(api.ready, signal);
				await waitForApiStatus(url, token, signal, fullyReady);
			})(),
			api.child.exited.then((code) => {
				throw new Error(`API stopped during startup (exit ${code})`);
			}),
		]);
	} catch (error) {
		if (timeout.aborted) throw new Error("API startup timed out.");
		throw error;
	} finally {
		waiting.abort();
	}
}

function running(child: Child) {
	return child.exitCode === null && child.signalCode === null;
}

async function stop(managed: Managed | undefined) {
	if (!managed || !running(managed.child)) return;
	const { child, graceMs } = managed;
	managed.stopping = true;
	child.kill("SIGTERM");
	const force = setTimeout(() => {
		if (running(child)) child.kill("SIGKILL");
	}, graceMs);
	try {
		await waitForShared(child.exited, AbortSignal.timeout(graceMs + 5_000));
	} finally {
		clearTimeout(force);
	}
}

async function main() {
	let api: Managed | undefined;
	let web: Managed | undefined;
	let closeControl: (() => Promise<void>) | undefined;
	let applying: Promise<Response> | undefined;
	let started = false;
	const lifetime = new AbortController();
	const { signal } = lifetime;
	const webApply = createWebApply();
	const terminalHost = createTerminalHost({ cwd: root });
	const unexpectedExit = Promise.withResolvers<{
		name: string;
		code: number;
	}>();
	function watch(managed: Managed, name: string) {
		void managed.child.exited.then((code) => {
			if (!managed.stopping) unexpectedExit.resolve({ name, code });
		});
	}
	const cancel = () => lifetime.abort();
	process.on("SIGINT", cancel);
	process.on("SIGTERM", cancel);
	const cancelled = new Promise<void>((resolve) =>
		signal.addEventListener("abort", () => resolve(), { once: true }),
	);
	try {
		const webArgs = process.argv.slice(2).filter((arg) => arg !== "--");
		const { host, port, webUrl, origin } = devAddresses(webArgs, process.env);
		const token = resolveApiToken(process.env);
		const env: Record<string, string | undefined> = {
			...process.env,
			EUMENES_API_TOKEN: token,
			EUMENES_ORIGIN: origin,
		};
		const url = `http://${host}:${port}`;

		async function apply(web: Managed) {
			console.log("[dev] Applying API and Web changes.");
			let stage = "stopping API";
			terminalHost.preserve(true);
			try {
				await stop(api);
				signal.throwIfAborted();
				stage = "starting API";
				const replacement = startApi(env);
				api = replacement;
				try {
					await waitForApi(replacement, url, token, signal, true);
					terminalHost.checkpointRestored();
				} catch (error) {
					await stop(replacement);
					throw error;
				}
				watch(replacement, "API");
				stage = "refreshing Web (API was replaced)";
				const webSignal = AbortSignal.any([
					signal,
					AbortSignal.timeout(10_000),
				]);
				await webApply.refresh((message) => web.child.send(message), webSignal);
				const response = await fetch(webUrl, {
					method: "HEAD",
					redirect: "manual",
					signal: webSignal,
				});
				if (response.status >= 400)
					throw new Error(`Vite returned HTTP ${response.status}.`);
				signal.throwIfAborted();
				if (!running(replacement.child))
					throw new Error("The new API exited before apply completed.");
				const done = "Applied API and Web changes. Both are ready.";
				console.log(`[dev] ${done}`);
				return new Response(`${done}\n`);
			} catch (error) {
				const reason =
					error instanceof Error ? error.message : "Unexpected error.";
				const failure = `Apply failed while ${stage}. ${reason}`;
				console.error(`[dev] ${failure}`);
				return new Response(`${failure}\n`, { status: 500 });
			} finally {
				terminalHost.preserve(false);
			}
		}

		const control = await openDevControl(
			root,
			() => {
				if (signal.aborted)
					return new Response("The development launcher is stopping.\n", {
						status: 503,
					});
				if (!started || !web || !running(web.child))
					return new Response("The development environment is starting.\n", {
						status: 503,
					});
				if (applying)
					return new Response("Another apply is in progress.\n", {
						status: 409,
					});
				applying = apply(web).finally(() => {
					applying = undefined;
				});
				return applying;
			},
			terminalHost.fetch,
		);
		closeControl = control.close;
		env[TERMINAL_HOST_SOCKET] = control.socket;
		signal.throwIfAborted();
		try {
			await available(host, port);
		} catch {
			throw new Error(
				`API port ${port} is already in use. Stop the existing server before running bun run dev.`,
			);
		}
		signal.throwIfAborted();
		const initialApi = startApi(env);
		api = initialApi;
		await waitForApi(initialApi, url, token, signal);
		watch(initialApi, "API");
		signal.throwIfAborted();
		const node = Bun.which("node");
		if (!node) throw new Error("Node.js is required to start Vite");
		const webChild = Bun.spawn(
			[
				node,
				"node_modules/vite/bin/vite.js",
				"--host",
				"127.0.0.1",
				"--strictPort",
				...webArgs,
			],
			{
				cwd: root,
				env: viteEnv({ ...env, EUMENES_PROXY_URL: url }, token),
				stdin: "inherit",
				stdout: "inherit",
				stderr: "inherit",
				serialization: "json",
				ipc: webApply.receive,
			},
		);
		web = { child: webChild, graceMs: WEB_KILL_GRACE_MS };
		watch(web, "Vite");
		void Promise.all([initialApi.ready, webApply.listening]).then(() => {
			if (signal.aborted) return;
			started = true;
			console.log("[dev] API and Web are ready.");
		});
		const exited = await Promise.race([
			cancelled.then(() => null),
			unexpectedExit.promise,
		]);
		if (signal.aborted || !exited) return 0;
		console.error(`[dev] ${exited.name} stopped (exit ${exited.code}).`);
		return exited.code || 1;
	} catch (error) {
		if (signal.aborted) return 0;
		console.error(
			`[dev] ${error instanceof Error ? error.message : "Startup failed"}`,
		);
		return 1;
	} finally {
		lifetime.abort();
		try {
			await applying;
			const stopped = await Promise.allSettled([stop(api), stop(web)]);
			if (stopped.some((result) => result.status === "rejected"))
				console.error(
					"[dev] Could not confirm that all development children stopped.",
				);
		} finally {
			try {
				await terminalHost.close();
			} finally {
				await closeControl?.();
			}
			process.off("SIGINT", cancel);
			process.off("SIGTERM", cancel);
		}
	}
}

if (import.meta.main) process.exitCode = await main();
