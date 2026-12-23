import { createInterface } from "node:readline";
import { existsSync, realpathSync, symlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
	disabledFeatures,
	requestHeadOverrides,
} from "../../domains/inference";
import {
	abortable,
	privateSessionDirectory,
	protectLogDirectory,
	sessionEnvironment,
	startSessionProcess,
	type PrivateProjectSession,
	type ProjectSessionTool,
	type ProjectTurn,
	type SessionOptions,
	type SessionResult,
} from "./session-process";

export function nativeCodex(executable: string) {
	const resolved = realpathSync(executable);
	if (basename(resolved) !== "codex.js") return resolved;
	const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
	return realpathSync(
		join(
			dirname(resolved),
			"..",
			"node_modules",
			"@openai",
			"codex-darwin-" + process.arch,
			"vendor",
			arch + "-apple-darwin",
			"bin",
			"codex",
		),
	);
}

const toolSchema = (
	name: string,
	description: string,
	keys: string[],
	offset = false,
) => ({
	type: "function",
	name,
	description,
	inputSchema: {
		type: "object",
		properties: {
			...Object.fromEntries(keys.map((key) => [key, { type: "string" }])),
			...(offset && { offset: { type: "integer", minimum: 1 } }),
		},
		required: keys,
		additionalProperties: false,
	},
});
const tools = [
	toolSchema(
		"read_source",
		"Read one exact relative source path permitted for this turn. Optional offset is the first line, starting at 1.",
		["path"],
		true,
	),
	toolSchema(
		"edit_source",
		"Replace one exact occurrence of old_string in an approved source file.",
		["path", "old_string", "new_string"],
	),
	toolSchema(
		"write_source",
		"Create a new approved source file with the given content.",
		["path", "content"],
	),
];
const policy = { type: "readOnly", networkAccess: false };
const opt = [
	...requestHeadOverrides,
	...Object.keys(disabledFeatures).map((name) => "features." + name + "=false"),
	'history.persistence="none"',
	"mcp_servers={}",
	'web_search="disabled"',
	"features.hooks=false",
	"features.multi_agent_v2=false",
	"features.request_permissions_tool=false",
	"features.skip_host_skill_discovery=true",
	"project_doc_max_bytes=0",
	"allow_login_shell=false",
	'shell_environment_policy.inherit="none"',
	"analytics.enabled=false",
	"feedback.enabled=false",
	"features.memories=false",
];
type Pending = SessionResult<unknown>;
function object(value: unknown): Record<string, unknown> {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

export async function openCodexProjectSession(
	options: SessionOptions,
): Promise<PrivateProjectSession> {
	const executable = nativeCodex(options.executable);
	const local = privateSessionDirectory();
	options.observeStorage?.(local.directory, true);
	const logDirectory = join(local.directory, "diagnostic");
	const unlock = protectLogDirectory(logDirectory);
	const env = sessionEnvironment();
	const credential = join(
		process.env.CODEX_HOME ?? join(env.HOME ?? "", ".codex"),
		"auth.json",
	);
	if (!existsSync(credential)) {
		unlock();
		local.dispose();
		throw new Error("project_session_auth_unavailable");
	}
	symlinkSync(credential, join(local.directory, "auth.json"));
	const cli = startSessionProcess(
		executable,
		[
			"app-server",
			"--stdio",
			"--log-dir",
			logDirectory,
			...opt.flatMap((item) => ["-c", item]),
		],
		local.working,
		{
			...env,
			HOME: local.working,
			CODEX_HOME: local.directory,
			TMPDIR: local.temporary,
			RUST_LOG: "off",
			XDG_CACHE_HOME: join(local.directory, "cache"),
			XDG_CONFIG_HOME: join(local.directory, "config"),
		},
		options.onProcess,
	);
	cli.child.stderr?.resume();
	const output = createInterface({ input: cli.child.stdout! });
	const pending = new Map<number, Pending>();
	let seq = 0;
	let sessionId: string | undefined;
	let current:
		| {
				tools: ProjectSessionTool;
				result: SessionResult<ProjectTurn>;
				turn?: string;
				text: string;
				seen: Set<string>;
		  }
		| undefined;
	let closing: Promise<boolean> | undefined;
	const send = (message: object) =>
		cli.child.stdin!.write(JSON.stringify(message) + "\n");
	function fail() {
		const error = new Error("project_session_disconnected");
		for (const request of pending.values()) request.reject(error);
		pending.clear();
		current?.result.reject(error);
	}
	output.on("close", fail);
	function message(frame: Record<string, unknown>) {
		const params = object(frame.params);
		if (typeof frame.method === "string" && frame.id !== undefined) {
			if (frame.method !== "item/tool/call") {
				send({
					id: frame.id,
					error: { code: -32601, message: "Operation unavailable" },
				});
				return;
			}
			const call = params.callId;
			let value: string | null = null;
			if (
				current?.turn &&
				current.turn === params.turnId &&
				sessionId === params.threadId &&
				typeof call === "string" &&
				!current.seen.has(call) &&
				typeof params.tool === "string"
			) {
				current.seen.add(call);
				value = current.tools.call(params.tool, object(params.arguments));
			}
			send({
				id: frame.id,
				result: {
					success: value !== null,
					contentItems: [
						{
							type: "inputText",
							text: value ?? "File operation outside current authority",
						},
					],
				},
			});
			return;
		}
		if (typeof frame.id === "number") {
			const request = pending.get(frame.id);
			pending.delete(frame.id);
			if (frame.error)
				request?.reject(new Error("project_session_rpc_rejected"));
			else request?.resolve(frame.result);
			return;
		}
		if (!current || !sessionId || params.threadId !== sessionId) return;
		const turn = object(params.turn);
		if (frame.method === "turn/started" && typeof turn.id === "string")
			current.turn = turn.id;
		if (frame.method === "item/completed" && params.turnId === current.turn) {
			const item = object(params.item);
			if (
				item.type === "agentMessage" &&
				item.phase !== "commentary" &&
				typeof item.text === "string"
			)
				current.text = item.text;
		}
		if (frame.method === "turn/completed" && current.turn === turn.id) {
			if (typeof turn.id !== "string" || turn.status !== "completed")
				current.result.reject(new Error("project_session_turn_failed"));
			else
				current.result.resolve({
					text: current.text,
					sessionId,
					turnId: turn.id,
				});
		}
	}
	output.on("line", (line) => {
		try {
			if (line.length > 1024 * 1024)
				throw new Error("project_session_frame_limit");
			message(JSON.parse(line));
		} catch {
			fail();
			void close();
		}
	});
	async function rpc(method: string, params: object, signal: AbortSignal) {
		const id = ++seq;
		const result = Promise.withResolvers<unknown>();
		pending.set(id, result);
		try {
			send({ id, method, params });
			return object(await abortable(result.promise, signal));
		} finally {
			pending.delete(id);
		}
	}
	function close() {
		closing ??= (async () => {
			const stopped = await cli.close();
			output.close();
			if (stopped) {
				unlock();
				options.observeStorage?.(local.directory, false);
				local.dispose();
			}
			return stopped;
		})();
		return closing;
	}
	try {
		await rpc(
			"initialize",
			{
				clientInfo: { name: "eumenes_projects", version: "1" },
				capabilities: { experimentalApi: true },
			},
			options.signal,
		);
		send({ method: "initialized" });
		const started = await rpc(
			"thread/start",
			{
				cwd: local.working,
				ephemeral: true,
				isolatedDynamicTools: true,
				dynamicTools: tools,
				approvalPolicy: "never",
				sandbox: "read-only",
				environments: [],
				baseInstructions:
					"Work in a local project with the provided file tools and exact relative paths. Follow only the current authorized task.",
				developerInstructions:
					"Use only the explicitly authorized file operations. No shell, external operations or delegation.",
			},
			options.signal,
		);
		const thread = object(started.thread);
		if (
			started.isolatedDynamicTools !== true ||
			thread.ephemeral !== true ||
			thread.path != null ||
			started.approvalPolicy !== "never" ||
			object(started.sandbox).type !== "readOnly" ||
			typeof thread.id !== "string"
		)
			throw new Error("project_session_isolation_unavailable");
		sessionId = thread.id;
	} catch {
		await close();
		throw new Error("project_session_isolation_unavailable");
	}
	return {
		alive: cli.alive,
		close,
		async turn(text, scope, signal, schema) {
			signal.throwIfAborted();
			if (current || !cli.alive())
				throw new Error("project_session_unavailable");
			const result = Promise.withResolvers<ProjectTurn>();
			result.promise.catch(() => {});
			current = { tools: scope, result, text: "", seen: new Set() };
			try {
				const opened = await rpc(
					"turn/start",
					{
						threadId: sessionId,
						approvalPolicy: "never",
						sandboxPolicy: policy,
						environments: [],
						input: [{ type: "text", text, text_elements: [] }],
						...(schema && { outputSchema: schema }),
					},
					signal,
				);
				const receipt = await abortable(result.promise, signal);
				if (receipt.turnId !== object(opened.turn).id)
					throw new Error("project_session_turn_changed");
				return receipt;
			} catch {
				await close();
				throw new Error("project_session_turn_failed");
			} finally {
				current = undefined;
			}
		},
	};
}
