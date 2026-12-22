import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { join } from "node:path";
import { query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { readClaudeAuthStatus } from "../../../packages/coding-runner/src/claude-policy";
import {
	abortable,
	privateSessionDirectory,
	sessionEnvironment,
	startSessionProcess,
	type PrivateProjectSession,
	type ProjectSessionTool,
	type ProjectTurn,
	type SessionOptions,
	type SessionResult,
} from "./session-process";

export async function openClaudeProjectSession(
	options: SessionOptions,
): Promise<PrivateProjectSession> {
	const local = privateSessionDirectory();
	options.observeStorage?.(local.directory, true);
	const env = sessionEnvironment();
	const auth = readClaudeAuthStatus(options.executable, local.working, {
		...env,
		TMPDIR: local.temporary,
	});
	if (!env.HOME || !auth) {
		local.dispose();
		throw new Error("project_session_auth_unavailable");
	}
	const denied = [
		join(env.HOME, ".claude"),
		join(env.HOME, "Library", "Caches", "claude-cli-nodejs"),
	].map((path) => "(subpath " + JSON.stringify(path) + ")");
	const profile =
		"(version 1)(allow default)(deny file-write* " +
		denied.join(" ") +
		" (literal " +
		JSON.stringify(join(env.HOME, ".claude.json")) +
		"))";
	let worker: ReturnType<typeof startSessionProcess> | undefined;
	let running = true;
	let id: string | undefined;
	let input = Promise.withResolvers<SDKUserMessage | null>();
	let active:
		| { tools: ProjectSessionTool; result: SessionResult<ProjectTurn> }
		| undefined;
	const control = new AbortController();
	async function* prompts() {
		for (;;) {
			const message = await input.promise;
			input = Promise.withResolvers();
			if (!message || !running) return;
			yield message;
		}
	}
	const stream = query({
		prompt: prompts(),
		options: {
			cwd: local.working,
			env: { ...env, TMPDIR: local.temporary },
			pathToClaudeCodeExecutable: options.executable,
			persistSession: false,
			enableFileCheckpointing: false,
			strictMcpConfig: true,
			settingSources: [],
			extraArgs: { "system-prompt-snapshot": "off", "safe-mode": null },
			permissionMode: "default",
			tools: ["Read", "Edit", "Write"],
			allowedTools: [],
			maxTurns: 24,
			abortController: control,
			systemPrompt:
				"You are the selected coding agent in an approved local project workflow. File permissions are enforced by the host. Use only the tools and paths assigned to the current turn. Give a concise final JSON result when requested.",
			spawnClaudeCodeProcess(spec) {
				worker = startSessionProcess(
					"/usr/bin/sandbox-exec",
					["-p", profile, spec.command, ...spec.args],
					spec.cwd ?? local.working,
					spec.env as Record<string, string>,
					options.onProcess,
				);
				worker.child.stderr?.resume();
				return worker.child as ChildProcessWithoutNullStreams;
			},
			canUseTool: async () => ({
				behavior: "deny",
				message: "No additional permissions",
			}),
			hooks: {
				PreToolUse: [
					{
						hooks: [
							async (hook) => {
								if (hook.hook_event_name !== "PreToolUse") return {};
								const normalized = active?.tools.request(
									hook.tool_use_id,
									hook.tool_name,
									hook.tool_input as Record<string, unknown>,
								);
								return {
									hookSpecificOutput: {
										hookEventName: "PreToolUse",
										permissionDecision: normalized ? "allow" : "deny",
										permissionDecisionReason: normalized
											? "Current approved operation"
											: "File operation outside current authority",
										...(normalized ? { updatedInput: normalized } : {}),
									},
								};
							},
						],
					},
				],
				PostToolUse: [
					{
						hooks: [
							async (hook) => {
								if (hook.hook_event_name === "PostToolUse")
									active?.tools.finished(hook.tool_use_id, true);
								return {};
							},
						],
					},
				],
				PostToolUseFailure: [
					{
						hooks: [
							async (hook) => {
								if (hook.hook_event_name === "PostToolUseFailure")
									active?.tools.finished(hook.tool_use_id, false);
								return {};
							},
						],
					},
				],
			},
		},
	});
	let closing: Promise<boolean> | undefined;
	const consume = (async () => {
		try {
			for await (const event of stream) {
				if (event.type === "system" && event.subtype === "init") {
					if (
						(id && event.session_id !== id) ||
						event.tools.some(
							(name) => !["Read", "Edit", "Write"].includes(name),
						) ||
						event.mcp_servers.length
					)
						throw new Error("project_session_identity_changed");
					id = event.session_id;
				}
				if (event.type === "result" && active) {
					const pending = active;
					active = undefined;
					if (
						!id ||
						event.session_id !== id ||
						event.subtype !== "success" ||
						event.is_error
					)
						pending.result.reject(new Error("project_session_turn_failed"));
					else
						pending.result.resolve({
							text: event.result,
							sessionId: id,
							turnId: event.uuid,
						});
				}
			}
		} finally {
			running = false;
			active?.result.reject(new Error("project_session_disconnected"));
			active = undefined;
		}
	})();
	consume.catch(() => {
		void close();
	});
	function close() {
		closing ??= (async () => {
			running = false;
			input.resolve(null);
			const stopped = await (worker?.close() ?? true);
			control.abort();
			stream.close();
			if (stopped) {
				options.observeStorage?.(local.directory, false);
				local.dispose();
			}
			return stopped;
		})();
		return closing;
	}
	try {
		const account = await abortable(stream.accountInfo(), options.signal);
		if (
			!(auth.email && account.email
				? auth.email === account.email
				: account.apiProvider || account.email)
		)
			throw new Error("project_session_account_mismatch");
	} catch {
		await close();
		throw new Error("project_session_auth_unavailable");
	}
	return {
		alive: () => running && !!worker?.alive(),
		close,
		async turn(text, tools, signal) {
			signal.throwIfAborted();
			if (active || !running) throw new Error("project_session_unavailable");
			const result = Promise.withResolvers<ProjectTurn>();
			active = { tools, result };
			input.resolve({
				type: "user",
				uuid: crypto.randomUUID(),
				message: { role: "user", content: text },
				parent_tool_use_id: null,
			});
			try {
				return await abortable(result.promise, signal);
			} catch {
				await close();
				throw new Error("project_session_turn_failed");
			}
		},
	};
}
