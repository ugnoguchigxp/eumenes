import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { resolveApiToken } from "../api/infrastructure/auth-config";
import {
	worksFrameSource,
	worksPreviewPort,
} from "../api/infrastructure/works-preview";
import { answerWebApply } from "./dev-web-apply";
import { webArguments } from "./web-address";
import { webHandler } from "./web-handler";

const root = resolve(import.meta.dir, "..");

/**
 * Builds the screen into a folder of its own each time. The one before stays, since a page that is open asks later
 * for the parts it was built with; what is older goes.
 */
export function createBuilds(base: string, entry?: string) {
	const folders: string[] = [];
	let running: ReturnType<typeof Bun.spawn> | undefined;
	let failure = "The screen is not built yet";
	rmSync(base, { recursive: true, force: true });
	mkdirSync(base, { recursive: true });
	return {
		folders() {
			if (!folders.length) throw new Error(failure);
			return folders;
		},
		async build() {
			// The later build sees the later source, so one that still runs, and that nobody waits for any more, gives way.
			while (running) {
				const before = running;
				before.kill();
				await before.exited;
				if (running === before) running = undefined;
			}
			const outDir = join(base, String(Bun.nanoseconds()));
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
			const [code, output] = await Promise.all([
				child.exited,
				new Response(child.stderr).text(),
			]);
			if (running === child) running = undefined;
			if (code !== 0) {
				rmSync(outDir, { recursive: true, force: true });
				failure = output.trim() || `The build stopped (exit ${code})`;
				throw new Error(failure);
			}
			folders.unshift(outDir);
			for (const old of folders.splice(2))
				rmSync(old, { recursive: true, force: true });
		},
		close() {
			running?.kill();
			rmSync(base, { recursive: true, force: true });
		},
	};
}

function main() {
	const { env } = process;
	const { host, port, ...values } = webArguments(process.argv.slice(2));
	const built = values.built && [resolve(values.built)];
	let builds: ReturnType<typeof createBuilds> | undefined;
	let first: Promise<void> | undefined;
	const server = Bun.serve({
		hostname: host,
		port,
		// An answer that streams may stay quiet for longer than any limit here.
		idleTimeout: 0,
		fetch: webHandler({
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
		}),
		error: (error) =>
			new Response(error.message, {
				status: 500,
				headers: { "Content-Type": "text/plain; charset=utf-8" },
			}),
	});
	const stop = () => {
		builds?.close();
		void server.stop(true).then(() => process.exit(0));
	};
	process.on("SIGINT", stop);
	process.on("SIGTERM", stop);
	const say = () => console.log(`[web] ${server.url.origin}`);
	if (built) return say();
	// Only now that the port is this process's own: the folder is named after it.
	const own = createBuilds(
		join(
			env.EUMENES_WEB_CACHE_DIR ??
				join(root, "node_modules/.cache/eumenes-web"),
			String(port),
		),
		values.entry && resolve(values.entry),
	);
	builds = own;
	// A screen that does not build is no reason to stop: the page says what is wrong until an apply mends it.
	first = own.build().catch((error: Error) => {
		console.error(`[web] The screen could not be built.\n${error.message}`);
	});
	void first.then(() => {
		say();
		answerWebApply(own.build);
	});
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
