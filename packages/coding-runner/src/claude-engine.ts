import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import {
	query,
	type Options,
	type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { trackedLaunch } from "./tracked-launch";
import type { ClaudeEvidence } from "./claude-contracts";
import {
	askUserQuestionInput,
	formatAskQuestion,
	formatPermissionQuestion,
	isPermissionApproved,
	type EngineQuestion,
} from "./claude-questions";
import type { supervisedTools } from "./claude-supervised-tools";

type ToolScope = ReturnType<typeof supervisedTools>;

export type ToolAuthorization = boolean | "ask";

export type ClaudeEngineInput = {
	engine?: "codex";
	cwd: string;
	executable: string;
	env: NonNullable<Options["env"]>;
	instruction: string;
	projectInstructions: string;
	sessionId?: string;
	model?: string;
	deadline: number;
	maxTurns: number;
	tools: string[];
	image?: { file: string; digest: string; cleanup(): void };
	sandbox?: Options["sandbox"];
	authorize(
		tool: string,
		input: Record<string, unknown>,
	): ToolAuthorization | Promise<ToolAuthorization>;
	supervisedTools?: ToolScope;
	deferredQuestions?: boolean;
	/** A managed turn can record a thread ID without permitting native resume. */
	canResume?: boolean;
	/** The project host keeps the only durable copy of the turn. */
	projectPrivate?: boolean;
	readOnly?: boolean;
	protectedPaths?: readonly string[];
	targetInputDigest?: string;
	codexAuthAvailable?: boolean;
	validateAccount(
		account: Awaited<ReturnType<ReturnType<typeof query>["accountInfo"]>>,
	): boolean;
	onSession(id: string): void;
	/** The Claude CLI process once spawned: a restarted runner proves its exit by this pid. */
	onProcess?(pid: number): void;
	onToolActivity?(tool: string): void;
	/** Claude's own words between tool calls (the main thread only), for the person watching the run. */
	onNarration?(text: string): void;
	onEvidence(
		ref: string,
		observation: string,
		evidence?: Omit<ClaudeEvidence, "ref" | "executionId">,
	): void;
	ask(question: EngineQuestion, signal: AbortSignal): Promise<string | null>;
};

export type ClaudeEngineResult = {
	result?: {
		text: string;
		turns: number;
		ok: boolean;
		subtype?: string;
		errorDetail?: string;
	};
	stderrExcerpt?: string;
	managedExecutionStopped: boolean;
	aborted: boolean;
	evidenceCount: number;
	confirmStopped?: () => boolean;
};

export async function runClaudeExecution(
	input: ClaudeEngineInput,
	signal: AbortSignal,
	open = query,
): Promise<ClaudeEngineResult> {
	const controller = new AbortController();
	const combined = AbortSignal.any([
		controller.signal,
		signal,
		AbortSignal.timeout(Math.max(1, input.deadline - Date.now())),
	]);
	const abort = () => controller.abort();
	combined.addEventListener("abort", abort, { once: true });
	if (combined.aborted) abort();
	const gate = Promise.withResolvers<boolean>();
	async function* prompt(): AsyncGenerator<SDKUserMessage> {
		if (!(await gate.promise) || combined.aborted) return;
		yield {
			type: "user",
			message: { role: "user", content: input.instruction },
			parent_tool_use_id: null,
		};
	}
	let child: ChildProcessWithoutNullStreams | undefined;
	let tree: ReturnType<typeof trackedLaunch>["tree"];
	let launched = false;
	let processExited = false;
	const groupStopped = () => {
		if (!input.supervisedTools) return true;
		if (!child?.pid) return false;
		try {
			process.kill(-child.pid, 0);
			return false;
		} catch (error) {
			return (error as NodeJS.ErrnoException).code === "ESRCH";
		}
	};
	// No process ever ran when none was spawned or the spawn got no pid (a missing executable): nothing to stop.
	const confirmStopped = () =>
		!child?.pid ||
		(processExited &&
			groupStopped() &&
			(!launched || tree?.confirmed() === true));
	let observed = 0;
	let evidenceBytes = 0;
	let stderrTail = "";
	const evidence = (
		text: string,
		fact?: Omit<ClaudeEvidence, "ref" | "executionId">,
	) => {
		const limit = 256 * 1024;
		const bytes = Buffer.from(text);
		const recorded =
			bytes.length > limit
				? bytes.subarray(0, limit - 64).toString("utf8") + "\n（途中で省略）"
				: text;
		evidenceBytes += Buffer.byteLength(recorded);
		if (evidenceBytes > 64 * 1024 * 1024) {
			abort();
			return;
		}
		input.onEvidence(String(++observed), recorded, fact);
	};
	const requests = new Map<
		string,
		NonNullable<ReturnType<ToolScope["toolRequest"]>>
	>();
	const stream = open({
		prompt: prompt(),
		options: {
			cwd: input.cwd,
			env: input.env,
			pathToClaudeCodeExecutable: input.executable,
			abortController: controller,
			strictMcpConfig: true,
			settingSources: [],
			persistSession: !input.image && !input.projectPrivate,
			resume: input.projectPrivate ? undefined : input.sessionId,
			...(input.projectPrivate
				? {
						extraArgs: { "system-prompt-snapshot": "off", "safe-mode": null },
					}
				: {}),
			model: input.model,
			maxTurns: input.maxTurns,
			sandbox: input.sandbox,
			systemPrompt: {
				type: "preset",
				preset: "claude_code",
				append: input.projectInstructions,
			},
			tools: input.image ? input.tools : [...input.tools, "AskUserQuestion"],
			permissionMode: "default",
			allowedTools: input.tools,
			includePartialMessages: false,
			stderr: (chunk) => {
				if (typeof chunk === "string" && chunk)
					stderrTail = (stderrTail + chunk).slice(-2_048);
			},
			spawnClaudeCodeProcess(options) {
				const launch = trackedLaunch(
					options.command,
					options.args,
					{
						cwd: options.cwd,
						env: options.env,
						detached: !!input.supervisedTools,
					},
					["pipe", "pipe", "pipe"],
					input.onProcess,
				);
				child = launch.child as ChildProcessWithoutNullStreams;
				tree = launch.tree;
				launched = launch.launched;
				child.once("exit", () => {
					processExited = true;
				});
				child.once("error", () => {});
				return child;
			},
			hooks: createEngineHooks(input, combined, requests, evidence),
			canUseTool: createCanUseTool(input, combined),
		},
	});
	const monitor = setInterval(() => tree?.observe(), 200);
	let result: ClaudeEngineResult["result"];
	try {
		const account = await Promise.race([
			stream.accountInfo(),
			untilAbort(combined),
		]);
		if (!input.validateAccount(account))
			throw new Error("claude_account_mismatch");
		gate.resolve(true);
		for await (const event of stream) {
			if (event.type === "system" && event.subtype === "init")
				input.onSession(event.session_id);
			if (event.type === "assistant" && event.parent_tool_use_id === null) {
				const said = event.message.content
					.flatMap((block) => (block.type === "text" ? [block.text] : []))
					.join("\n")
					.trim();
				if (said) input.onNarration?.(said);
			}
			if (event.type === "result") {
				const ok = event.subtype === "success" && !event.is_error;
				const detail =
					event.subtype === "success"
						? event.is_error
							? event.result.slice(0, 2_000)
							: undefined
						: (event.errors?.filter(Boolean).join("\n") || event.subtype).slice(
								0,
								2_000,
							);
				result = {
					text: event.subtype === "success" ? event.result.slice(0, 4_000) : "",
					turns: event.num_turns,
					ok,
					subtype: event.subtype,
					...(detail ? { errorDetail: detail } : {}),
				};
				break;
			}
		}
	} catch (error) {
		// Record only safe short error codes; raw exception details may contain tool inputs.
		if (!result) {
			// The SDK reports an executable it cannot start as a bare ReferenceError: name the cause.
			const code = !existsSync(input.executable)
				? "claude_cli_missing"
				: error instanceof Error && /^[a-z0-9_:-]{1,80}$/i.test(error.message)
					? error.message
					: error instanceof Error
						? error.name.slice(0, 80)
						: "execution_error";
			result = {
				text: "",
				turns: 0,
				ok: false,
				subtype: "error_exception",
				errorDetail: code,
			};
		}
	} finally {
		gate.resolve(false);
		stream.close();
		clearInterval(monitor);
		combined.removeEventListener("abort", abort);
		if (child && !confirmStopped()) {
			tree?.kill("SIGTERM");
			await boundedExit(confirmStopped);
			if (!confirmStopped()) {
				tree?.kill("SIGKILL");
				if (!processExited) child.kill("SIGKILL");
				await boundedExit(confirmStopped);
			}
		}
	}
	const managedExecutionStopped = confirmStopped();
	const trimmedStderr = stderrTail.trim();
	return {
		result,
		...(trimmedStderr ? { stderrExcerpt: trimmedStderr } : {}),
		managedExecutionStopped,
		aborted: combined.aborted,
		evidenceCount: observed,
		confirmStopped,
	};
}

function untilAbort(signal: AbortSignal): Promise<never> {
	return new Promise((_, reject) => {
		if (signal.aborted) reject(signal.reason);
		else
			signal.addEventListener("abort", () => reject(signal.reason), {
				once: true,
			});
	});
}

async function boundedExit(exited: () => boolean) {
	for (let i = 0; i < 20 && !exited(); i++) await Bun.sleep(50);
}

function createEngineHooks(
	input: ClaudeEngineInput,
	combined: AbortSignal,
	requests: Map<string, NonNullable<ReturnType<ToolScope["toolRequest"]>>>,
	evidence: (
		text: string,
		fact?: Omit<ClaudeEvidence, "ref" | "executionId">,
	) => void,
): NonNullable<Options["hooks"]> {
	return {
		PreToolUse: [
			{
				hooks: [
					async (hook) => {
						if (hook.hook_event_name !== "PreToolUse") return {};
						if (
							hook.tool_name === "AskUserQuestion" &&
							!input.image &&
							!combined.aborted
						)
							return {};
						const raw = hook.tool_input as Record<string, unknown>;
						const scoped = input.supervisedTools?.toolRequest(
							hook.tool_name,
							raw,
						);
						if (
							!combined.aborted &&
							input.tools.includes(hook.tool_name) &&
							(!input.supervisedTools || scoped)
						) {
							const decision = await input.authorize(hook.tool_name, raw);
							if (!combined.aborted) {
								if (!input.supervisedTools) {
									if (decision === true) {
										input.onToolActivity?.(hook.tool_name);
										return {};
									}
									if (decision === "ask")
										return {
											hookSpecificOutput: {
												hookEventName: "PreToolUse",
												permissionDecision: "ask",
												permissionDecisionReason:
													"Requires explicit user approval",
											},
										};
								} else if (decision === true) {
									const currentScope = input.supervisedTools.toolRequest(
										hook.tool_name,
										raw,
									);
									if (
										currentScope &&
										(currentScope.fact.kind === "read" ||
											![...requests.values()].some(
												(request) => request.fact.kind !== "read",
											))
									) {
										requests.set(hook.tool_use_id, currentScope);
										input.onToolActivity?.(hook.tool_name);
										return {
											hookSpecificOutput: {
												hookEventName: "PreToolUse",
												permissionDecision: "allow",
												updatedInput: currentScope.input,
											},
										};
									}
								}
							}
						}
						const conflict = input.supervisedTools?.editConflict(
							hook.tool_name,
							raw,
						);
						if (conflict && !combined.aborted)
							evidence(conflict.text, conflict);
						return {
							hookSpecificOutput: {
								hookEventName: "PreToolUse",
								permissionDecision: "deny",
								permissionDecisionReason: conflict
									? "Workspace inputs changed. The unapplied edit was recorded. Preserve the current file."
									: "Outside the authorized work scope",
							},
						};
					},
				],
			},
		],
		PostToolUse: [
			{
				hooks: [
					async (hook, id) => {
						if (hook.hook_event_name !== "PostToolUse") return {};
						if (input.image) {
							if (
								hook.tool_name === "Read" &&
								(hook.tool_input as { file_path?: string } | undefined)
									?.file_path === input.image.file
							)
								evidence(
									JSON.stringify({
										tool: "Read",
										input: { file_path: "attachment" },
										result: "selected image opened",
									}),
									{
										kind: "read",
										targetRevision: input.image.digest,
										text: "selected image opened",
										passed: true,
									},
								);
							return {};
						}
						const scoped = requests.get(hook.tool_use_id);
						requests.delete(hook.tool_use_id);
						const fact =
							scoped &&
							input.supervisedTools?.toolEvidence(
								scoped,
								hook.tool_response,
								true,
							);
						evidence(
							JSON.stringify({
								id,
								tool: hook.tool_name,
								input: hook.tool_input,
								result: hook.tool_response,
							}),
							fact,
						);
						return {};
					},
				],
			},
		],
		PostToolUseFailure: [
			{
				hooks: [
					async (hook) => {
						if (hook.hook_event_name !== "PostToolUseFailure") return {};
						if (input.image) {
							if (hook.tool_name === "Read")
								evidence(
									JSON.stringify({
										tool: "Read",
										input: { file_path: "attachment" },
										failed: true,
									}),
								);
							return {};
						}
						const scoped = requests.get(hook.tool_use_id);
						requests.delete(hook.tool_use_id);
						if (scoped)
							evidence(
								hook.error,
								input.supervisedTools?.toolEvidence(scoped, hook.error, false),
							);
						else
							evidence(
								JSON.stringify({
									tool: hook.tool_name,
									input: hook.tool_input,
									error: hook.error,
									failed: true,
								}),
							);
						return {};
					},
				],
			},
		],
	};
}

function createCanUseTool(
	input: ClaudeEngineInput,
	combined: AbortSignal,
): NonNullable<Options["canUseTool"]> {
	return async (tool, raw, options) => {
		const { signal: requestSignal } = options;
		const questionExpiresAt = () =>
			input.deferredQuestions
				? input.deadline
				: Math.min(input.deadline, Date.now() + 15 * 60_000);
		if (tool === "AskUserQuestion") {
			if (input.image)
				return {
					behavior: "deny",
					message: "Report whether the selected image could be opened.",
				};
			const data = askUserQuestionInput.safeParse(raw);
			if (
				!data.success ||
				combined.aborted ||
				requestSignal.aborted ||
				(input.supervisedTools &&
					(await input.authorize(tool, raw)) !== true) ||
				combined.aborted ||
				requestSignal.aborted
			)
				return {
					behavior: "deny",
					message: "The requested operation is outside the current contract.",
				};
			const answers: Record<string, string> = {};
			const list = data.data.questions;
			for (let i = 0; i < list.length; i++) {
				const item = list[i]!;
				const answer = await input.ask(
					formatAskQuestion(item, i, list.length, questionExpiresAt()),
					AbortSignal.any([combined, requestSignal]),
				);
				if (!answer || combined.aborted || requestSignal.aborted)
					return {
						behavior: "deny",
						message: "No current answer was available.",
					};
				answers[item.question] = answer;
			}
			return {
				behavior: "allow",
				updatedInput: { ...raw, answers },
			};
		}
		if (
			input.supervisedTools ||
			!input.tools.includes(tool) ||
			combined.aborted ||
			requestSignal.aborted
		)
			return {
				behavior: "deny",
				message: "The requested operation is outside the current contract.",
			};
		const auth = await input.authorize(tool, raw);
		if (auth === false || combined.aborted || requestSignal.aborted)
			return {
				behavior: "deny",
				message: "The requested operation is outside the current contract.",
			};
		const answer = await input.ask(
			formatPermissionQuestion(tool, raw, options, questionExpiresAt()),
			AbortSignal.any([combined, requestSignal]),
		);
		if (
			isPermissionApproved(answer) &&
			!combined.aborted &&
			!requestSignal.aborted
		) {
			input.onToolActivity?.(tool);
			return { behavior: "allow", updatedInput: raw };
		}
		return {
			behavior: "deny",
			message: "The user did not approve the requested operation.",
		};
	};
}
