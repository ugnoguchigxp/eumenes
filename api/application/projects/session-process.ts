import { spawnSync } from "node:child_process";
import {
	chmodSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trackedLaunch } from "../../../packages/coding-runner/src/tracked-launch";
import { defaultClaudeEnv } from "../../../packages/coding-runner/src/claude-policy";

export type ProjectSessionTool = {
	request(
		id: string,
		name: string,
		args: Record<string, unknown>,
	): Record<string, unknown> | undefined;
	finished(id: string, success: boolean): void;
	call(name: string, args: Record<string, unknown>): string | null;
};

export type SessionResult<T> = ReturnType<typeof Promise.withResolvers<T>>;
export type ProjectTurn = {
	text: string;
	sessionId: string;
	turnId: string;
};

export type PrivateProjectSession = {
	turn(
		text: string,
		tools: ProjectSessionTool,
		signal: AbortSignal,
		schema?: object,
	): Promise<ProjectTurn>;
	alive(): boolean;
	close(): Promise<boolean>;
};

export type ProcessObserver = (pid: number) => void;
export type SessionOptions = {
	executable: string;
	signal: AbortSignal;
	onProcess?: ProcessObserver;
	observeStorage?(directory: string, active: boolean): void;
};

export function continuationSupported() {
	return (
		process.platform === "darwin" &&
		spawnSync(
			"/usr/bin/sandbox-exec",
			["-p", "(version 1)(allow default)", "/usr/bin/true"],
			{
				timeout: 2000,
				stdio: "ignore",
			},
		).status === 0
	);
}

export function privateSessionDirectory() {
	const directory = mkdtempSync(
		join(realpathSync(tmpdir()), "eumenes-project-session-"),
	);
	const working = join(directory, "work");
	const temporary = join(directory, "tmp");
	mkdirSync(working, { mode: 0o700 });
	mkdirSync(temporary, { mode: 0o700 });
	return {
		directory,
		working,
		temporary,
		dispose() {
			rmSync(directory, { recursive: true, force: true });
		},
	};
}

export function sessionEnvironment() {
	const env = defaultClaudeEnv();
	delete env.SSH_AUTH_SOCK;
	return env;
}

export function startSessionProcess(
	executable: string,
	args: string[],
	cwd: string,
	env: Record<string, string>,
	onProcess?: ProcessObserver,
) {
	let exit: { code: number | null; signal: NodeJS.Signals | null } | undefined;
	let errored = false;
	const opened = trackedLaunch(
		executable,
		args,
		{ detached: true, cwd, env },
		["pipe", "pipe", "pipe"],
		onProcess,
	);
	const { child, tree } = opened;
	child.stdin?.on("error", () => {});
	child.on("error", () => {
		errored = true;
	});
	child.on("exit", (code, signal) => {
		exit = { code, signal };
	});
	if (!opened.launched || !tree) {
		child.kill("SIGKILL");
		throw new Error("project_session_launch_failed");
	}
	const timer = setInterval(() => tree.observe(), 200);
	timer.unref();
	let closing: Promise<boolean> | undefined;
	let closingStarted = false;
	return {
		child,
		alive: () => !exit && !errored && !closingStarted,
		close(graceful = true) {
			closingStarted = true;
			closing ??= (async () => {
				child.stdin?.end();
				const attempts = graceful ? 20 : 0;
				for (let i = 0; i < attempts && !tree.confirmed(); i++)
					await Bun.sleep(50);
				if (!tree.confirmed()) tree.kill("SIGTERM");
				for (let i = 0; i < 12 && !tree.confirmed(); i++) await Bun.sleep(50);
				if (!tree.confirmed()) tree.kill("SIGKILL");
				for (let i = 0; i < 12 && !tree.confirmed(); i++) await Bun.sleep(50);
				clearInterval(timer);
				return tree.confirmed();
			})();
			return closing;
		},
	};
}

export function protectLogDirectory(path: string) {
	mkdirSync(path, { mode: 0o500 });
	return () => {
		const stat = lstatSync(path, { throwIfNoEntry: false });
		if (stat?.isDirectory() && !stat.isSymbolicLink()) chmodSync(path, 0o700);
	};
}

export async function abortable<T>(work: Promise<T>, signal: AbortSignal) {
	signal.throwIfAborted();
	let abort!: () => void;
	const cancelled = new Promise<never>((_, reject) => {
		abort = () => reject(signal.reason);
		signal.addEventListener("abort", abort, { once: true });
	});
	try {
		return await Promise.race([work, cancelled]);
	} finally {
		signal.removeEventListener("abort", abort);
	}
}
