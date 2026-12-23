import { resolve } from "node:path";
import {
	checkoutBuildRevision,
	type BuildRevision,
} from "../infrastructure/build-revision";
import { configureLogging, getLogger } from "../infrastructure/logger";
import { resolveApiToken } from "../infrastructure/auth-config";
import { loadProcessConfig } from "../infrastructure/config";
import { createApp, createStartingFetch } from "./app";
import { appModules } from "./app-modules";
import {
	createLifecycleRunner,
	createProcessGuard,
	createTerminator,
} from "./lifecycle";
import { appServices } from "./server-app-services";
import { createLifecycles } from "./server-lifecycles";
import { buildServices } from "./server-services";
import type { prototypeModule } from "./prototype/wiring";
import {
	PROCESS_SHUTDOWN_DEADLINE_MS,
	SHUTDOWN_DEADLINE_MS,
	createStartupGate,
} from "../infrastructure/shutdown";

const log = getLogger("server");

type DevelopmentStartup = {
	buildRevision: Promise<BuildRevision | undefined>;
	moduleLoadMs: number;
};

// Resources that `buildServices` created before it threw are not registered
// with the runner, so they cannot be closed here; the process exit releases the
// flock and the files.
async function main(development?: DevelopmentStartup) {
	const startupStarted = performance.now();
	let phaseStarted = startupStarted;
	function measured(phase: string) {
		const now = performance.now();
		log.info("server.startup_step", {
			phase,
			durationMs: Math.round(now - phaseStarted),
		});
		phaseStarted = now;
	}
	const config = loadProcessConfig();
	configureLogging({
		file: config.logFile,
		level: config.logLevel,
		build: development
			? await development.buildRevision
			: checkoutBuildRevision(resolve(import.meta.dir, "../..")),
	});
	// Resolved lazily: the guard is armed before the terminator exists.
	let terminate: (cause: string) => void = () => process.exit(1);
	const guard = createProcessGuard({
		log,
		terminate: () => terminate("process_guard"),
	});
	process.on("unhandledRejection", guard.onRejection);
	process.on("uncaughtException", guard.onException);
	let runner: ReturnType<typeof createLifecycleRunner> | undefined;
	let server: ReturnType<typeof Bun.serve> | undefined;
	let works: ReturnType<typeof prototypeModule>;
	// Resolves to true when every step succeeded. A failing step never skips the later ones.
	let stopping: Promise<boolean> | null = null;
	const gate = createStartupGate();
	const shutdown = () =>
		(stopping ??= (async () => {
			log.info("server.shutdown_started");
			// Let the startup step in flight finish before anything closes.
			await gate.settled();
			// Before the services are built the listening socket is the only resource.
			const ok = runner
				? await runner.closeAll(SHUTDOWN_DEADLINE_MS)
				: await (server?.stop(true) ?? Promise.resolve()).then(
						() => true,
						() => false,
					);
			log.info("server.shutdown_completed", { reason: ok ? "ok" : "failed" });
			return ok;
		})());
	// The process-level deadline backs up the runner's own, which normally fires first.
	terminate = createTerminator({
		shutdown,
		exit: (code) => process.exit(code),
		log,
		deadlineMs: PROCESS_SHUTDOWN_DEADLINE_MS,
	});
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
		process.on(signal, () => terminate(signal));
	log.info("server.starting");
	if (development) {
		log.info("server.startup_step", {
			phase: "load_modules",
			durationMs: development.moduleLoadMs,
		});
	}
	measured("configure");
	try {
		if (config.host !== "127.0.0.1" && config.host !== "localhost")
			throw new Error("loopback_host_required");
		const token = resolveApiToken({
			EUMENES_API_TOKEN: config.apiToken,
			EUMENES_DB: config.dbPath,
			EUMENES_KEY_DIR: config.env.EUMENES_KEY_DIR,
		});
		// The server listens first (spec server-listen-first-startup 2026-11-07): until recovery and start are done it
		// only says it is starting, so no request sees state that is not recovered yet.
		try {
			server = Bun.serve({
				hostname: config.host,
				port: config.port,
				idleTimeout: 60,
				fetch: createStartingFetch(token, config.origin),
			});
		} catch (error) {
			if ((error as { code?: unknown } | null)?.code === "EADDRINUSE")
				throw new Error("port_in_use");
			throw error;
		}
		const listening = server;
		log.info("server.listening", { port: listening.port });
		measured("listen");
		const services = await gate.step(async () => {
			const built = await buildServices(config);
			const lifecycles = createLifecycles(built, {
				name: "http",
				close: () => listening.stop(true),
			});
			works = built.works;
			runner = createLifecycleRunner(
				works ? [...lifecycles, works.lifecycle] : lifecycles,
				{
					onStartupStep(phase, name, durationMs) {
						log.info("server.lifecycle_startup_step", {
							phase,
							source: name,
							durationMs,
						});
					},
				},
			);
			return built;
		});
		if (stopping) return;
		measured("assemble");
		const active = runner as ReturnType<typeof createLifecycleRunner>;
		log.info("server.recovery_started");
		await gate.step(() => active.recoverAll());
		if (stopping) return;
		log.info("server.recovery_completed");
		measured("recover");
		await gate.step(() => active.startAll());
		if (stopping) return;
		measured("start_services");
		const app = createApp({
			token,
			origin: config.origin,
			modules: [
				...appModules(appServices(services)),
				...(works ? [works.module] : []),
			],
		});
		measured("create_routes");
		await gate.step(() => {
			listening.reload({
				fetch(request, server) {
					const path = new URL(request.url).pathname;
					if (
						request.method === "POST" &&
						(path === "/api/runs" ||
							/^\/api\/projects\/[^/]+\/requests\/[^/]+\/plan$/.test(path))
					)
						server.timeout(request, 130);
					return app.fetch(request);
				},
			});
		});
		if (stopping) return;
		measured("activate_routes");
		log.info("server.ready", {
			durationMs: Math.round(performance.now() - startupStarted),
		});
		if (process.connected) process.send?.("server.ready", () => {});
		// LARM connections begin only once the server is ready; startup never waits behind them.
		// Probe once so the UI reports a real result before the first message.
		void services.inference.connect().then(
			() =>
				log.info("larm.probe_completed", {
					status: services.inference.status().state,
				}),
			(error) =>
				log.warn(
					"larm.probe_failed",
					{ status: services.inference.status().state },
					error,
				),
		);
	} catch (error) {
		// A failure caused by an in-progress shutdown is left to the terminator.
		if (stopping) return;
		await shutdown();
		throw error;
	}
}

/**
 * Startup failure messages that are stable codes and carry no secret. Anything
 * else (OS errors, paths, provider text) collapses to `startup_failed`.
 */
const SAFE_STARTUP_CODES = [
	/^config_invalid:[A-Z0-9_]+$/,
	/^migration_[a-z_]+:[A-Za-z0-9/._-]{1,120}$/,
	/^migration_[a-z_]+$/,
	/^(database_writer_owned|database_integrity_check_failed|world_cursor_secret_invalid|api_token_file_invalid|loopback_host_required|port_in_use)$/,
	/^secret_key_[a-z_]+$/,
];

/** The stable, non-sensitive reason code of a startup failure. */
export function startupFailureReason(error: unknown): string {
	const message = error instanceof Error ? error.message : undefined;
	if (message === "EUMENES_API_TOKEN must be at least 24 characters")
		return "api_token_too_short";
	if (
		message &&
		!message.includes("..") &&
		SAFE_STARTUP_CODES.some((p) => p.test(message))
	)
		return message;
	return "startup_failed";
}

export async function startApiServer(development?: DevelopmentStartup) {
	await main(development).catch((error) => {
		const reason = startupFailureReason(error);
		log.error("server.startup_failed", { reason }, error);
		process.stderr.write(`[eumenes] startup failed: ${reason}\n`);
		process.exit(1);
	});
}

// The development launcher calls the same entry point after loading the modules.
if (import.meta.main) await startApiServer();
