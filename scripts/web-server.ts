import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { resolveApiToken } from "../api/infrastructure/auth-config";
import {
	worksFrameSource,
	worksPreviewPort,
} from "../api/infrastructure/works-preview";
import {
	DEV_API_LISTENING,
	type PreparedWebBuild,
	serveWebApply,
	WEB_BUILD_LIMIT_MS,
} from "./dev-web-apply";
import { webArguments } from "./web-address";
import {
	pruneWebBuildCache,
	readWebBuildCache,
	readWebBuildInputs,
	saveWebBuildCache,
	webBuildRevision,
} from "./web-build-cache";
import { checkBuild } from "./web-build-files";
import { webHandler } from "./web-handler";

const root = resolve(import.meta.dir, "..");

/**
 * Builds the screen into a folder of its own each time. The one before stays, since a page that is open asks later
 * for the parts it was built with; what is older goes.
 */
export function createBuilds(
	base: string,
	entry?: string,
	readRevision:
		| ((inputs: readonly string[], startedAt?: number) => string | undefined)
		| undefined = entry
		? undefined
		: (inputs, startedAt) => webBuildRevision(root, inputs, startedAt),
) {
	const folders: string[] = [];
	const cached = readRevision && readWebBuildCache(base);
	let running: ReturnType<typeof Bun.spawn> | undefined;
	let generation = 0;
	let failure = "The screen is not built yet";
	if (cached) pruneWebBuildCache(base, cached.folders);
	else rmSync(base, { recursive: true, force: true });
	mkdirSync(base, { recursive: true });
	async function prepare(
		signal: AbortSignal,
		reuse = false,
	): Promise<PreparedWebBuild> {
		const requested = ++generation;
		function checkCurrent() {
			signal.throwIfAborted();
			if (requested !== generation) throw new Error("The build gave way.");
		}
		try {
			// The later build sees the later source, so one that still runs, and that nobody waits for any more, gives way.
			const before = running;
			if (before) {
				before.kill("SIGKILL");
				await before.exited;
			}
			checkCurrent();
			const checking = performance.now();
			if (
				reuse &&
				cached?.revision &&
				cached.revision === readRevision?.(cached.inputs)
			) {
				const latest = cached.folders[0]!;
				try {
					if (!(await hasPage(latest)))
						throw new Error("index.html is missing or empty.");
					await checkBuild(latest);
					checkCurrent();
					return {
						publish() {
							folders.push(...cached.folders);
							console.log(
								`[web] AOT build reused id=${basename(latest)} durationMs=${Math.round(performance.now() - checking)}`,
							);
						},
						discard() {},
					};
				} catch {
					checkCurrent();
					console.warn("[web] The cached build failed validation.");
				}
			}
			const id = crypto.randomUUID();
			const outDir = join(base, id);
			const manifest = join(outDir, ".build-inputs.json");
			console.log(
				`[web] AOT build started id=${id} at=${new Date().toISOString()}`,
			);
			const started = performance.now();
			const startedAt = Date.now();
			let code: number | undefined;
			let inputs: readonly string[] | undefined = entry ? [] : undefined;
			const discard = () => rmSync(outDir, { recursive: true, force: true });
			try {
				// Apart from this process, which goes on answering, and with no more of its settings than it needs.
				const child = Bun.spawn(
					[
						process.execPath,
						"--no-env-file",
						"scripts/web-build.ts",
						"--development",
						"--out",
						outDir,
						...(entry ? ["--entry", entry] : []),
						...(readRevision && !entry ? ["--input-manifest", manifest] : []),
					],
					{
						cwd: root,
						env: {
							PATH: process.env.PATH,
							HOME: process.env.HOME,
							TMPDIR: process.env.TMPDIR,
						},
						stdout: "ignore",
						stderr: "pipe",
					},
				);
				running = child;
				const abort = () => child.kill("SIGKILL");
				signal.addEventListener("abort", abort, { once: true });
				let output: string;
				try {
					[code, output] = await Promise.all([
						child.exited,
						new Response(child.stderr).text(),
					]);
				} finally {
					signal.removeEventListener("abort", abort);
					if (running === child) running = undefined;
				}
				checkCurrent();
				if (code !== 0)
					throw new Error(output.trim() || `The build stopped (exit ${code})`);
				if ((!entry || entry.endsWith(".html")) && !(await hasPage(outDir)))
					throw new Error("The build did not produce index.html.");
				if (readRevision && !entry) {
					try {
						inputs = readWebBuildInputs(
							JSON.parse(readFileSync(manifest, "utf8")),
						);
					} catch {
						// Without a manifest this generation cannot be reused on another launch.
					}
					rmSync(manifest, { force: true });
				}
				checkCurrent();
			} catch (error) {
				discard();
				throw error;
			} finally {
				const durationMs = Math.round(performance.now() - started);
				console.log(
					`[web] AOT build finished id=${id} at=${new Date().toISOString()} durationMs=${durationMs} exitCode=${code ?? "unknown"}`,
				);
			}
			let revision: string | undefined;
			try {
				revision = inputs && readRevision?.(inputs, startedAt);
				checkCurrent();
			} catch (error) {
				discard();
				throw error;
			}
			return {
				publish() {
					if (!folders.length && cached) folders.push(...cached.folders);
					folders.unshift(outDir);
					const older = folders.splice(2);
					try {
						if (readRevision)
							saveWebBuildCache(base, folders, revision ?? null, inputs ?? []);
						for (const old of older)
							rmSync(old, { recursive: true, force: true });
					} catch {
						console.warn(
							"[web] The completed builds could not be saved or pruned.",
						);
					}
				},
				discard,
			};
		} catch (error) {
			if (requested === generation)
				failure = error instanceof Error ? error.message : String(error);
			throw error;
		}
	}
	return {
		folders() {
			if (!folders.length) throw new Error(failure);
			return folders;
		},
		prepare,
		async build(reuse = false, signal = new AbortController().signal) {
			const build = await prepare(signal, reuse);
			if (signal.aborted) {
				build.discard();
				signal.throwIfAborted();
			}
			build.publish();
		},
		close() {
			generation++;
			running?.kill("SIGKILL");
			if (!readRevision) rmSync(base, { recursive: true, force: true });
		},
	};
}

async function hasPage(folder: string) {
	const page = Bun.file(join(folder, "index.html"));
	return (await page.exists()) && page.size > 0;
}

function main() {
	const { env } = process;
	const { host, port, ...values } = webArguments(process.argv.slice(2));
	const built = values.built && [resolve(values.built)];
	let builds: ReturnType<typeof createBuilds> | undefined;
	let first: Promise<boolean>;
	const apiListening =
		process.connected && env.EUMENES_WEB_WAIT_FOR_API === "1"
			? Promise.withResolvers<void>()
			: undefined;
	let canServe = !apiListening;
	const handle = webHandler({
		async folders() {
			await first;
			return built || builds!.folders();
		},
		origin: env.EUMENES_ORIGIN ?? "http://127.0.0.1:5173",
		api: env.EUMENES_PROXY_URL ?? "http://127.0.0.1:8787",
		token: resolveApiToken(env),
		worksFrame:
			env.EUMENES_WORKS_DIR && env.EUMENES_PROTOTYPE_HOME
				? worksFrameSource(worksPreviewPort(env))
				: undefined,
	});
	const server = Bun.serve({
		hostname: host,
		port,
		// An answer that streams may stay quiet for longer than any limit here.
		idleTimeout: 0,
		fetch: (request) =>
			canServe ? handle(request) : new Response(null, { status: 503 }),
		error: (error) =>
			new Response(error.message, {
				status: 500,
				headers: { "Content-Type": "text/plain; charset=utf-8" },
			}),
	});
	const stop = () => {
		apply.discard();
		builds?.close();
		void server.stop(true).then(() => process.exit(0));
	};
	process.on("SIGINT", stop);
	process.on("SIGTERM", stop);
	if (!built) {
		// Only now that the port is this process's own: the folder is named after it.
		builds = createBuilds(
			join(
				env.EUMENES_WEB_CACHE_DIR ??
					join(root, "node_modules/.cache/eumenes-web"),
				String(port),
			),
			values.entry && resolve(values.entry),
		);
	}
	const own = builds;
	first = (async () => {
		try {
			if (built) {
				if (!(await hasPage(built[0]!)))
					throw new Error("index.html is missing.");
			} else {
				await own!.build(true, AbortSignal.timeout(WEB_BUILD_LIMIT_MS));
			}
			return true;
		} catch (error) {
			// Remain available so the error is visible and a later apply can repair the page.
			console.error(
				`[web] The screen is unavailable.\n${(error as Error).message}`,
			);
			return false;
		}
	})();
	const startup = apiListening ? apiListening.promise.then(() => first) : first;
	void startup.then((ready) => {
		if (ready) console.log(`[web] ${server.url.origin}`);
	});
	const apply = serveWebApply(startup, own?.prepare);
	if (process.connected) {
		process.on("message", (message) => {
			if (message === DEV_API_LISTENING) {
				canServe = true;
				apiListening?.resolve();
			} else apply.receive(message);
		});
		process.once("disconnect", apply.discard);
	}
}

if (import.meta.main) {
	try {
		main();
	} catch (error) {
		const { code, message } = error as NodeJS.ErrnoException;
		console.error(
			`[web] ${code === "EADDRINUSE" ? "The port is already in use." : message}`,
		);
		process.exit(1);
	}
}
