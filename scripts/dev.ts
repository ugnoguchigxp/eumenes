import { createServer } from "node:net";
import { resolve } from "node:path";
import { resolveApiToken } from "../api/infrastructure/auth-config";
import { PROCESS_SHUTDOWN_DEADLINE_MS } from "../api/infrastructure/shutdown";
import { waitForShared } from "../api/infrastructure/wait-for-shared";
import { type ApplyScope, openDevControl } from "./dev-control";
import {
	createWebApply,
	DEV_API_LISTENING,
	WEB_BUILD_LIMIT_MS,
} from "./dev-web-apply";
import { webArguments } from "./web-address";
import {
	createTerminalHost,
	TERMINAL_HOST_SOCKET,
} from "../api/domains/terminals";

const root = resolve(import.meta.dir, "..");
// The Web server needs no provider credentials (LARM token etc.); pass only this allowlist.
const webEnvKeys = [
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
	"EUMENES_WEB_CACHE_DIR",
	"EUMENES_WORKS_DIR",
	"EUMENES_PROTOTYPE_HOME",
	"EUMENES_PROTOTYPE_PREVIEW_PORT",
] as const;
function webEnv(source: Record<string, string | undefined>, apiToken: string) {
	const picked: Record<string, string> = {};
	for (const key of webEnvKeys) {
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
	const { host: webHost, port: webPort } = webArguments([...webArgs]);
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
	const started = performance.now();
	const child = Bun.spawn([process.execPath, "scripts/dev-api.ts"], {
		cwd: root,
		env,
		stdin: "inherit",
		stdout: "inherit",
		stderr: "inherit",
		ipc(message) {
			if (message === "server.ready") {
				console.log(
					`[dev] API process ready durationMs=${Math.round(performance.now() - started)}`,
				);
				ready.resolve();
			}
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
	let startupChecked = false;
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
		const { built } = webArguments(webArgs);
		const { host, port, webUrl, origin } = devAddresses(webArgs, process.env);
		const token = resolveApiToken(process.env);
		const env: Record<string, string | undefined> = {
			...process.env,
			EUMENES_API_TOKEN: token,
			EUMENES_ORIGIN: origin,
		};
		const url = `http://${host}:${port}`;
		async function checkWeb(signal: AbortSignal) {
			const response = await fetch(webUrl, {
				method: "HEAD",
				headers: { Host: new URL(origin).host },
				redirect: "manual",
				signal,
			});
			if (
				!response.ok ||
				!response.headers.get("content-type")?.startsWith("text/html")
			)
				throw new Error(
					`Expected the Web page, received HTTP ${response.status}.`,
				);
		}

		async function apply(web: Managed, scope: ApplyScope) {
			const replaceApi = scope === "all";
			const target = replaceApi ? (built ? "API" : "API and Web") : "Web";
			console.log(`[dev] Applying ${target} changes.`);
			let stage = "checking the Web server";
			try {
				if (built && !replaceApi)
					throw new Error("The Web server is serving a prebuilt page.");
				if (built)
					await checkWeb(AbortSignal.any([signal, AbortSignal.timeout(5_000)]));
				if (replaceApi) {
					stage = "stopping API";
					terminalHost.preserve(true);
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
				} else {
					stage = "checking API readiness";
					await waitForApiStatus(
						url,
						token,
						AbortSignal.any([signal, AbortSignal.timeout(2_000)]),
						true,
					);
				}
				if (!built) {
					stage = replaceApi
						? "refreshing Web (API was replaced)"
						: "refreshing Web";
					const buildSignal = AbortSignal.any([
						signal,
						AbortSignal.timeout(WEB_BUILD_LIMIT_MS),
					]);
					await webApply.refresh(
						(message) => web.child.send(message),
						buildSignal,
						signal,
						() => {
							if (!api || !running(api.child))
								throw new Error("The API exited during apply.");
						},
					);
				}
				const done = built
					? "The API and the prebuilt Web page are ready."
					: replaceApi
						? "Applied API and Web changes. Both are ready."
						: "Applied Web changes. The API kept running.";
				console.log(`[dev] ${done}`);
				return new Response(`${done}\n`);
			} catch (error) {
				const reason =
					error instanceof Error ? error.message : "Unexpected error.";
				const failure = `Apply failed while ${stage}. ${reason}`;
				console.error(`[dev] ${failure}`);
				return new Response(`${failure}\n`, { status: 500 });
			} finally {
				if (replaceApi) terminalHost.preserve(false);
			}
		}

		const control = await openDevControl(
			root,
			(scope) => {
				if (signal.aborted)
					return new Response("The development launcher is stopping.\n", {
						status: 503,
					});
				if (!startupChecked || !web || !running(web.child))
					return new Response("The development environment is starting.\n", {
						status: 503,
					});
				if (applying)
					return new Response("Another apply is in progress.\n", {
						status: 409,
					});
				applying = apply(web, scope).finally(() => {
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
		const webChild = Bun.spawn(
			[process.execPath, "--no-env-file", "scripts/web-server.ts", ...webArgs],
			{
				cwd: root,
				env: {
					...webEnv({ ...env, EUMENES_PROXY_URL: url }, token),
					EUMENES_WEB_WAIT_FOR_API: "1",
				},
				stdin: "inherit",
				stdout: "inherit",
				stderr: "inherit",
				serialization: "json",
				ipc: webApply.receive,
			},
		);
		web = { child: webChild, graceMs: WEB_KILL_GRACE_MS };
		watch(web, "Web server");
		// AOT can run while the API loads its modules. Web requests wait for the same authenticated probe as before.
		await waitForApi(initialApi, url, token, signal);
		watch(initialApi, "API");
		signal.throwIfAborted();
		if (running(webChild)) webChild.send(DEV_API_LISTENING);
		const webStartupSignal = AbortSignal.any([
			signal,
			AbortSignal.timeout(WEB_BUILD_LIMIT_MS + 5_000),
		]);
		void Promise.allSettled([
			waitForApi(initialApi, url, token, signal, true),
			waitForShared(webApply.startup, webStartupSignal).then(
				async (startup) => {
					if (!startup.ready)
						throw new Error("The Web page could not be prepared.");
					await checkWeb(webStartupSignal);
				},
			),
		]).then(([apiResult, webResult]) => {
			if (signal.aborted || !running(webChild) || !running(initialApi.child))
				return;
			startupChecked = true;
			if (
				apiResult.status === "fulfilled" &&
				webResult.status === "fulfilled"
			) {
				console.log("[dev] API and Web are ready.");
			} else {
				for (const result of [apiResult, webResult])
					if (result.status === "rejected")
						console.error(`[dev] Startup incomplete. ${result.reason.message}`);
			}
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
