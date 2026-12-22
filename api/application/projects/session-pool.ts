import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveClaudeExecutable } from "../../../packages/coding-runner/src/claude-policy";
import type { ProjectPlan } from "../../domains/projects";
import { sha256Hex } from "../../infrastructure/digest";
import { openClaudeProjectSession } from "./session-claude";
import { nativeCodex, openCodexProjectSession } from "./session-codex";
import {
	continuationSupported,
	type PrivateProjectSession,
	type SessionOptions,
	type ProjectSessionTool,
} from "./session-process";
import { verifiedProjectRunner } from "./runner-verification";

const files = [
	"session-process",
	"session-claude",
	"session-codex",
	"session-pool",
	"session-files",
	"preparation",
	"preparation-evaluation",
	"preparation-source",
	"prepared-planner",
	"continuation-runtime",
	"execution",
].map((name) => new URL("./" + name + ".ts", import.meta.url));

export const projectSessionProfile = () =>
	sha256Hex(
		JSON.stringify([
			process.platform,
			process.arch,
			process.versions.bun,
			...files.map((file) => sha256Hex(readFileSync(file))),
		]),
	);

type Assignee = ProjectPlan["tasks"][number]["assignee"];
type Entry = {
	ref: string;
	assignee: Assignee;
	workspace: string;
	basis: string;
	session: PrivateProjectSession;
	bound: boolean;
	expiresAt: number;
	closing?: Promise<boolean>;
};
export function projectSessionPool(options: {
	dataRoot: string;
	codexExecutable(): string | undefined;
	current(ref: string): boolean;
	retired(ref: string): Promise<void>;
	closed(ref: string): boolean;
	reserve(ref: string, execution: string, input: string): Promise<boolean>;
	/** A fixture admits its freshly created workspace explicitly. */
	admit?: (assignee: Assignee, workspace: string) => number | undefined;
	observeStorage?: SessionOptions["observeStorage"];
}) {
	const sessions = new Map<string, Entry>();
	const verified = verifiedProjectRunner(
		join(options.dataRoot, "project-runner-verification.json"),
		projectSessionProfile,
	);
	const supported = continuationSupported();
	function executable(kind: Assignee) {
		try {
			const codex = options.codexExecutable();
			return kind === "claude-code"
				? (resolveClaudeExecutable() ?? undefined)
				: codex && nativeCodex(codex);
		} catch {
			return undefined;
		}
	}

	async function close(ref: string) {
		const entry = sessions.get(ref);
		if (!entry) return options.closed(ref);
		entry.closing ??= entry.session.close().then(async (stopped) => {
			if (stopped && sessions.get(ref) === entry) {
				await options.retired(ref);
				sessions.delete(ref);
			}
			return stopped;
		});
		return entry.closing;
	}
	function sweep() {
		for (const entry of sessions.values()) {
			if (
				!entry.session.alive() ||
				(entry.bound && !options.current(entry.ref))
			)
				void close(entry.ref).catch(() => {});
		}
	}
	const timer = setInterval(sweep, 1000);
	timer.unref();
	return {
		read(ref: string) {
			return sessions.get(ref);
		},
		available(ref: string) {
			const e = sessions.get(ref);
			return (
				!!e &&
				e.session.alive() &&
				!e.closing &&
				(!e.bound || options.current(ref))
			);
		},
		bind(ref: string) {
			const e = sessions.get(ref);
			if (e) e.bound = true;
		},
		async open(
			ref: string,
			assignee: Assignee,
			workspace: string,
			basis: string,
			signal: AbortSignal,
		) {
			const bin = executable(assignee);
			const wait = options.admit
				? options.admit(assignee, workspace)
				: verified.approvalWait(
						assignee === "claude-code"
							? "claude-code-session"
							: "codex-cli-session",
						bin,
						workspace,
					);
			if (!supported || !bin || !wait || sessions.has(ref))
				throw new Error("project_session_unverified");
			const open =
				assignee === "claude-code"
					? openClaudeProjectSession
					: openCodexProjectSession;
			const session = await open({
				executable: bin,
				signal,
				observeStorage: options.observeStorage,
			});
			const entry = {
				ref,
				assignee,
				workspace,
				basis,
				session,
				bound: false,
				expiresAt: Date.now() + wait,
			};
			sessions.set(ref, entry);
			return {
				session,
				expiresAt: () => (entry.expiresAt = Date.now() + wait),
			};
		},
		async turn(
			ref: string,
			instruction: string,
			tools: ProjectSessionTool,
			signal: AbortSignal,
		) {
			const entry = sessions.get(ref);
			if (
				!entry?.session.alive() ||
				entry.closing ||
				(entry.bound && !options.current(ref))
			)
				throw new Error("project_session_unavailable");
			return entry.session.turn(instruction, tools, signal);
		},
		reserve: options.reserve,
		close,
		sweep,
		async dispose() {
			clearInterval(timer);
			await Promise.allSettled([...sessions.keys()].map(close));
		},
	};
}
export type ProjectSessionPool = ReturnType<typeof projectSessionPool>;
