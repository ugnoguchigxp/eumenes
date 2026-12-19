import { spawn, spawnSync } from "node:child_process";
import {
	existsSync,
	lstatSync,
	readdirSync,
	realpathSync,
	symlinkSync,
} from "node:fs";
import { join, relative } from "node:path";
import { createInterface } from "node:readline";
import type { ClaudeDaemonConfig, ClaudeEvidence } from "./claude-contracts";
import type { ClaudeEngineInput, ClaudeEngineResult } from "./claude-engine";
import type { Prepare } from "./claude-service-input";
import { processGone } from "./claude-service-input";
import { claudeInputDigest } from "./claude-input-digest";
import { defaultClaudeEnv } from "./claude-policy";
import { processTree } from "./sdk-process-tree";
import { privateDirectory } from "./storage";

const profile = "eumenes-managed";
const configArgs = (settings: string[]) =>
	settings.flatMap((setting) => ["-c", setting]);

export function codexPermissions(
	input: Pick<
		ClaudeEngineInput,
		"cwd" | "readOnly" | "protectedPaths" | "supervisedTools"
	>,
) {
	const { cwd, readOnly, protectedPaths, supervisedTools } = input;
	const files = new Map<string, string>([[":minimal", "read"]]);
	for (const path of supervisedTools?.readablePaths ?? [cwd])
		files.set(path, "read");
	if (!readOnly)
		for (const path of supervisedTools?.writablePaths ?? [cwd])
			files.set(path, "write");
	for (const path of protectedPaths ?? []) files.set(path, "deny");
	files.set(
		":workspace_roots",
		'{".git"="deny",".codex"="deny",".agents"="deny","**/.env*"="deny","**/.git"="deny","**/node_modules"="deny","**/dist"="deny"}',
	);
	return [
		`default_permissions="${profile}"`,
		`permissions.${profile}.filesystem={${[...files].map(([path, mode]) => `${JSON.stringify(path)}=${path === ":workspace_roots" ? mode : JSON.stringify(mode)}`).join(",")}}`,
		`permissions.${profile}.network.enabled=false`,
	];
}

/** Reject paths which could make an authorized write change a different file. */
function assertOrdinaryFiles(path: string) {
	if (!existsSync(path)) return;
	const stat = lstatSync(path);
	if (stat.isDirectory()) {
		for (const entry of readdirSync(path)) {
			if (entry.startsWith(".") || entry === "node_modules" || entry === "dist")
				continue;
			assertOrdinaryFiles(join(path, entry));
		}
	} else if (!stat.isFile() || stat.nlink !== 1) {
		throw new Error("codex_workspace_path_invalid");
	}
}

export function createCodexPrepare(config: ClaudeDaemonConfig): {
	workspace: string;
	prepare: Prepare;
} {
	const workspace = realpathSync(config.workspace);
	const executable = Bun.which(config.executable ?? "codex");
	if (!executable) throw new Error("codex_cli_missing");
	const env = defaultClaudeEnv();
	delete env.SSH_AUTH_SOCK;
	const codexHome = privateDirectory(join(config.root, "codex-home"));
	const login =
		process.env.CODEX_HOME ?? (env.HOME && join(env.HOME, ".codex"));
	env.CODEX_HOME = codexHome;
	const loggedIn = () => {
		if (login && existsSync(join(login, "auth.json"))) {
			try {
				symlinkSync(join(login, "auth.json"), join(codexHome, "auth.json"));
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "EEXIST") return false;
			}
		}
		return (
			spawnSync(executable, ["login", "status"], {
				cwd: codexHome,
				env,
				stdio: "ignore",
				timeout: 5_000,
			}).status === 0
		);
	};
	return {
		workspace,
		prepare(spec) {
			if (spec.image || spec.priorExecutionId)
				throw new Error("codex_managed_operation_unsupported");
			const baseline = spec.supervised
				? undefined
				: claudeInputDigest([workspace], undefined, true);
			return {
				engine: "codex",
				cwd: workspace,
				executable,
				env,
				instruction: spec.instruction,
				projectInstructions:
					"Work only in the registered workspace on the requested change. The host gives you bounded local tools and no network access. Do not publish, send messages, install dependencies, or commit. Preserve existing changes and report changed files, checks actually run and their outcomes, and any checks left unrun. If a decision is needed, stop with a concise question.",
				deadline: spec.deadline,
				maxTurns: spec.maxTurns,
				canResume: false,
				readOnly: spec.readOnly,
				targetInputDigest: baseline,
				codexAuthAvailable: loggedIn(),
				protectedPaths: [
					...(config.protectedPaths ?? []),
					config.root,
					codexHome,
				],
				tools: spec.supervised ? ["Read", "Edit", "Bash"] : ["Read"],
				authorize: () => false,
				validateAccount: () => false,
			};
		},
	};
}

type Event = {
	type?: string;
	thread_id?: string;
	item?: {
		type?: string;
		phase?: string;
		text?: string;
		exit_code?: number;
		changes?: { path?: string; kind?: string }[];
	};
};

export function readCodexEvents(
	input: Pick<
		ClaudeEngineInput,
		"onSession" | "onNarration" | "onToolActivity"
	>,
	observe: (text: string) => void,
) {
	let thread = false;
	let completed = false;
	let failed = false;
	let final = "";
	let turns = 0;
	return {
		push(line: string) {
			if (!line.trim()) return;
			let event: Event;
			try {
				event = JSON.parse(line);
			} catch {
				failed = true;
				return;
			}
			if (!event || typeof event !== "object") {
				failed = true;
				return;
			}
			if (
				event.type === "thread.started" &&
				typeof event.thread_id === "string"
			) {
				if (thread) {
					failed = true;
					return;
				}
				thread = true;
				input.onSession(event.thread_id);
				observe("Codex CLI の実行を開始しました。");
			}
			if (event.type === "turn.completed") completed = true;
			if (event.type === "turn.failed") failed = true;
			const item = event.item;
			if (!item) return;
			if (event.type === "item.started" && item.type === "command_execution")
				input.onToolActivity?.("command_execution");
			if (event.type !== "item.completed") return;
			if (item.type === "agent_message" && typeof item.text === "string") {
				if (item.phase === "commentary")
					input.onNarration?.(item.text.slice(0, 2_000));
				else final = item.text.trim().slice(0, 8_000);
			} else if (
				item.type === "command_execution" ||
				item.type === "file_change"
			) {
				turns++;
				observe(
					item.type === "file_change"
						? `Codex CLI が変更を記録しました（${item.changes?.length ?? 0}件）。`
						: `Codex CLI のコマンド実行が終了しました（終了コード ${item.exit_code ?? "不明"}）。`,
				);
			}
		},
		result: () => ({
			ok: thread && completed && !failed && !!final,
			final,
			turns,
		}),
	};
}

async function childOperation(
	input: ClaudeEngineInput,
	signal: AbortSignal,
	executable: string,
	args: string[],
	prompt?: string,
	line?: (text: string) => void,
) {
	signal.throwIfAborted();
	const child = spawn(executable, args, {
		cwd: input.cwd,
		env: input.env,
		detached: true,
		stdio: ["pipe", line ? "pipe" : "ignore", "ignore"],
	});
	const pid = child.pid;
	if (pid) input.onProcess?.(pid);
	let tree: ReturnType<typeof processTree> | undefined;
	if (pid)
		try {
			tree = processTree(pid, process.pid);
		} catch {}
	const stopped = () =>
		!pid || (processGone(pid) && tree?.confirmed() === true);
	const terminate = (kind: NodeJS.Signals) => {
		tree?.kill(kind);
		if (pid && !processGone(pid))
			try {
				process.kill(-pid, kind);
			} catch {}
	};
	const timer = setInterval(() => tree?.observe(), 150);
	let escalation: ReturnType<typeof setTimeout> | undefined;
	const abort = () => {
		terminate("SIGTERM");
		escalation = setTimeout(() => terminate("SIGKILL"), 700);
	};
	signal.addEventListener("abort", abort, { once: true });
	if (signal.aborted) abort();
	child.stdin?.on("error", () => {});
	child.stdin?.end(prompt);
	const stream =
		child.stdout &&
		createInterface({ input: child.stdout, crlfDelay: Infinity });
	if (line) stream?.on("line", line);
	const code = await new Promise<number | null>((resolve) => {
		child.once("error", () => resolve(null));
		child.once("close", resolve);
	});
	clearInterval(timer);
	clearTimeout(escalation);
	signal.removeEventListener("abort", abort);
	if (!stopped()) terminate("SIGKILL");
	for (let attempt = 0; attempt < 12 && !stopped(); attempt++)
		await Bun.sleep(50);
	return { code, stopped };
}

export async function runCodexExecution(
	input: ClaudeEngineInput,
	signal: AbortSignal,
): Promise<ClaudeEngineResult> {
	if (input.codexAuthAvailable === false)
		return {
			result: {
				text: "Codex CLI の認証を確認できませんでした。",
				turns: 0,
				ok: false,
				subtype: "codex_auth_unavailable",
			},
			managedExecutionStopped: true,
			aborted: false,
			evidenceCount: 0,
		};
	const budget = new AbortController();
	const stop = AbortSignal.any([
		signal,
		budget.signal,
		AbortSignal.timeout(Math.max(1, input.deadline - Date.now())),
	]);
	let evidence = 0;
	const observe = (
		text: string,
		fact?: Omit<ClaudeEvidence, "ref" | "executionId">,
	) => input.onEvidence(String(++evidence), text, fact);
	let confirmStopped = () => true;
	let result: ClaudeEngineResult["result"];
	try {
		if (
			!input.supervisedTools &&
			input.codexAuthAvailable &&
			!input.targetInputDigest
		)
			throw new Error("codex_workspace_inputs_unavailable");
		if (!input.readOnly)
			for (const path of input.supervisedTools?.writablePaths ?? [input.cwd])
				assertOrdinaryFiles(path);
		const permissions = configArgs(codexPermissions(input));
		const parser = readCodexEvents(input, observe);
		const args = [
			"-a",
			"never",
			"exec",
			"--json",
			"--ephemeral",
			"--ignore-user-config",
			"--ignore-rules",
			"--skip-git-repo-check",
			"--no-subagents",
			"-C",
			input.cwd,
			...permissions,
			...configArgs([
				"mcp_servers={}",
				'web_search="disabled"',
				"features.hooks=false",
				"features.multi_agent_v2=false",
				"features.plugins=false",
				"features.request_permissions_tool=false",
				"features.skip_host_skill_discovery=true",
				"project_doc_max_bytes=0",
				"allow_login_shell=false",
				'shell_environment_policy.inherit="none"',
				'shell_environment_policy.set={PATH="/usr/bin:/bin"}',
			]),
			"-",
		];
		const guide = input.supervisedTools
			? `\nIn Works, only edit the following allowed paths: ${input.supervisedTools.writablePaths.map((path) => relative(input.cwd, path)).join(", ")}. Return your result after editing. Eumenes runs the registered Works typecheck and build after you return. Do not attempt to run the registered checks yourself.`
			: "\nReport checks as passed, failed, or not run. Never infer a pass from editing alone.";
		const run = await childOperation(
			input,
			stop,
			input.executable,
			args,
			`${input.projectInstructions}${guide}\n\n${input.instruction}`,
			(line) => {
				if (Buffer.byteLength(line) > 1024 * 1024) {
					budget.abort();
					return;
				}
				try {
					parser.push(line);
				} catch {
					budget.abort();
				}
				if (parser.result().turns >= input.maxTurns) budget.abort();
			},
		);
		confirmStopped = run.stopped;
		const observed = parser.result();
		const ok =
			run.code === 0 && observed.ok && confirmStopped() && !stop.aborted;
		result = ok
			? { text: observed.final, turns: observed.turns, ok, subtype: "success" }
			: {
					text: "Codex CLI の完了を確認できませんでした。",
					turns: observed.turns,
					ok,
					subtype: budget.signal.aborted
						? "error_max_turns"
						: "codex_incomplete",
				};
		if (ok && input.supervisedTools) {
			for (const request of input.supervisedTools.registeredChecks()) {
				const checked = await childOperation(input, stop, "/bin/sh", [
					"-c",
					String(request.input.command),
				]);
				confirmStopped = checked.stopped;
				const fact = input.supervisedTools.toolEvidence(
					request,
					{},
					checked.code === 0 && confirmStopped(),
				);
				if (fact)
					observe(
						`Works ${fact.check?.args[6] ?? "check"}: ${fact.passed ? "passed" : "failed"}`,
						fact,
					);
				if (!confirmStopped()) break;
			}
		}
	} catch {
		result = {
			text: "Codex CLI の実行または検査を終了できませんでした。",
			turns: 0,
			ok: false,
			subtype: "codex_execution_failed",
		};
	}
	return {
		result,
		managedExecutionStopped: confirmStopped(),
		confirmStopped,
		aborted: signal.aborted || (stop.aborted && !budget.signal.aborted),
		evidenceCount: evidence,
	};
}
