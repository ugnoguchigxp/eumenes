import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
	CallToolResultSchema,
	ErrorCode,
	McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import {
	constraintCheckResult,
	constraintCheckTool,
	fermiResult,
	fermiTool,
	informationValueResult,
	informationValueTool,
	kakudoOptionalToolVersions,
	sloScenariosResult,
	sloScenariosTool,
	systemEstimateResult,
	systemEstimateTool,
	workloadEstimateResult,
	workloadEstimateTool,
} from "../../domains/kakudo/calc-contracts";
import {
	type KakudoPort,
	type CallOptions,
	effortResult,
	effortTool,
	kakudoToolVersions,
	project,
	sloResult,
	sloTool,
	testPlanResult,
	testPlanTool,
} from "../../domains/kakudo/contracts";
import { getLogger } from "../../infrastructure/logger";

const log = getLogger("kakudo");
const TOOL_ERRORS = new Set([
	"invalid_input",
	"execution_failed",
	"result_too_large",
]);
const MAX_TOOL_PAGES = 10;
const RECONNECT_DELAYS_MS = [3_000, 10_000, 30_000] as const;
const MAX_ISSUES = 8;
const MAX_ISSUE_TEXT = 80;
const SAFE_ISSUE_TOKEN = /^[a-zA-Z0-9._\-[\]]+$/;

export type KakudoIssue = { path: string; reason: string };

export class KakudoToolError extends Error {
	readonly issues?: readonly KakudoIssue[];
	constructor(code: string, issues?: readonly KakudoIssue[]) {
		super(code);
		this.name = "KakudoToolError";
		if (issues?.length) this.issues = issues;
	}
}

function sanitizeIssueText(value: unknown, fallback: string) {
	if (typeof value !== "string") return fallback;
	const trimmed = value.trim().slice(0, MAX_ISSUE_TEXT);
	return trimmed && SAFE_ISSUE_TOKEN.test(trimmed) ? trimmed : fallback;
}

const CONNECT_TIMEOUT_MS = 15_000;

function parseStructuredToolError(text: string): KakudoToolError | undefined {
	if (!text.startsWith("{")) return undefined;
	try {
		const parsed: unknown = JSON.parse(text);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
			return undefined;
		const reason = (parsed as { reason?: unknown }).reason;
		if (typeof reason !== "string" || !TOOL_ERRORS.has(reason))
			return undefined;
		const fields = (parsed as { fields?: unknown }).fields;
		const issues: KakudoIssue[] = Array.isArray(fields)
			? fields.slice(0, MAX_ISSUES).flatMap((field) => {
					if (!field || typeof field !== "object" || Array.isArray(field))
						return [];
					const record = field as {
						path?: unknown;
						code?: unknown;
						type?: unknown;
					};
					return [
						{
							path: sanitizeIssueText(record.path, "inputs"),
							reason: sanitizeIssueText(record.code ?? record.type, reason),
						},
					];
				})
			: [];
		return new KakudoToolError(`kakudo_${reason}`, issues);
	} catch {
		return undefined;
	}
}

async function listAllTools(candidate: Client) {
	const tools: Awaited<ReturnType<Client["listTools"]>>["tools"] = [];
	const seenCursors = new Set<string>();
	let cursor: string | undefined;
	for (let page = 0; page < MAX_TOOL_PAGES; page++) {
		const result = await candidate.listTools(cursor ? { cursor } : {}, {
			timeout: CONNECT_TIMEOUT_MS,
		});
		tools.push(...result.tools);
		if (!result.nextCursor) return tools;
		if (seenCursors.has(result.nextCursor))
			throw new Error("kakudo_contract_mismatch");
		seenCursors.add(result.nextCursor);
		cursor = result.nextCursor;
	}
	throw new Error("kakudo_contract_mismatch");
}

const absolutePath = z.string().refine(isAbsolute);
const configSchema = z.strictObject({
	kakudoRoot: absolutePath,
	nodePath: absolutePath,
	typescriptModule: absolutePath.optional(),
	projects: z.array(project.extend({ root: absolutePath })).default([]),
});
const toolNames = Object.keys(kakudoToolVersions);
const optionalToolNames = Object.keys(kakudoOptionalToolVersions);

export async function openKakudoClient(configPath: string) {
	const file = Bun.file(configPath);
	if (!isAbsolute(configPath) || file.size > 65536)
		throw new Error("kakudo_config_invalid");
	const config = configSchema.parse(await file.json());
	if (
		new Set(config.projects.map(({ id }) => id)).size !== config.projects.length
	)
		throw new Error("kakudo_config_invalid");
	let live: Client | undefined;
	let availableTools = new Set<string>();
	let opening: Promise<void> | undefined;
	let transport: StdioClientTransport | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let started = false;
	let closed = false;
	let failure: string | undefined;
	let failureKey: string | undefined;
	let reconnectAttempt = 0;

	function scheduleReconnect() {
		if (!started || closed || live || timer) return;
		const delay =
			RECONNECT_DELAYS_MS[
				Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)
			]!;
		reconnectAttempt += 1;
		timer = setTimeout(() => {
			timer = undefined;
			ensureConnection();
		}, delay);
		timer.unref();
	}

	async function connect() {
		const candidate = new Client({ name: "eumenes-kakudo", version: "1" });
		const next = new StdioClientTransport({
			command: join(config.kakudoRoot, ".venv", "bin", "kakudo"),
			args: ["mcp", "--config", configPath],
			cwd: config.kakudoRoot,
			stderr: "ignore",
		});
		transport = next;
		candidate.onclose = () => {
			if (live === candidate) {
				if (!closed) log.warn("kakudo.disconnected");
				live = undefined;
				availableTools = new Set();
				failure = undefined;
				failureKey = undefined;
				reconnectAttempt = 0;
				scheduleReconnect();
			}
		};
		let diagnostics:
			| {
					toolCount: number;
					missingTools?: string;
					mismatchedTools?: string;
					duplicateTools?: string;
			  }
			| undefined;
		try {
			await candidate.connect(next, { timeout: CONNECT_TIMEOUT_MS });
			const tools = await listAllTools(candidate);
			const byName = new Map<string, (typeof tools)[number]>();
			const duplicateNames = new Set<string>();
			for (const tool of tools) {
				if (byName.has(tool.name)) duplicateNames.add(tool.name);
				else byName.set(tool.name, tool);
			}
			const missingTools: string[] = [];
			const mismatchedTools: string[] = [];
			for (const name of toolNames) {
				const tool = byName.get(name);
				if (!tool) {
					missingTools.push(name);
					continue;
				}
				const expected =
					kakudoToolVersions[name as keyof typeof kakudoToolVersions];
				if (
					(
						tool.outputSchema?.properties?.schemaVersion as
							{ const?: string } | undefined
					)?.const !== expected
				)
					mismatchedTools.push(name);
			}
			if (
				missingTools.length ||
				mismatchedTools.length ||
				duplicateNames.size
			) {
				diagnostics = {
					toolCount: tools.length,
					...(missingTools.length
						? { missingTools: missingTools.join(",") }
						: {}),
					...(mismatchedTools.length
						? { mismatchedTools: mismatchedTools.join(",") }
						: {}),
					...(duplicateNames.size
						? { duplicateTools: [...duplicateNames].join(",") }
						: {}),
				};
				throw new Error("kakudo_contract_mismatch");
			}
			const nextAvailable = new Set<string>(toolNames);
			for (const name of optionalToolNames) {
				const tool = byName.get(name);
				if (!tool) continue;
				const expected =
					kakudoOptionalToolVersions[
						name as keyof typeof kakudoOptionalToolVersions
					];
				if (
					(
						tool.outputSchema?.properties?.schemaVersion as
							{ const?: string } | undefined
					)?.const === expected
				)
					nextAvailable.add(name);
				else log.warn("kakudo.optional_tool_mismatch", { tool: name });
			}
			if (!closed && transport === next) {
				live = candidate;
				availableTools = nextAvailable;
				failure = undefined;
				failureKey = undefined;
				reconnectAttempt = 0;
				log.info("kakudo.ready", {
					count: tools.length,
					enabledCount: nextAvailable.size,
				});
			}
		} catch (error) {
			const code =
				error instanceof Error && error.message === "kakudo_contract_mismatch"
					? error.message
					: "kakudo_unavailable";
			const nextKey = `${code}|${diagnostics?.toolCount ?? ""}|${diagnostics?.missingTools ?? ""}|${diagnostics?.mismatchedTools ?? ""}|${diagnostics?.duplicateTools ?? ""}`;
			if (!closed && failureKey !== nextKey)
				log.warnThrottled("kakudo.connection_failed", {
					reason: code,
					...diagnostics,
				});
			failure = code;
			failureKey = nextKey;
		} finally {
			if (live !== candidate) await candidate.close().catch(() => {});
		}
	}

	function ensureConnection() {
		if (!closed && !live && !opening) {
			opening = connect().finally(() => {
				opening = undefined;
				if (!closed && !live) scheduleReconnect();
			});
		}
	}

	async function invoke<T>(
		name: string,
		args: Record<string, unknown>,
		options: CallOptions,
		output: z.ZodType<T>,
	) {
		options.signal.throwIfAborted();
		const client = live;
		if (!client) throw new Error(failure ?? "kakudo_unavailable");
		let wire;
		try {
			wire = await client.callTool(
				{ name, arguments: args },
				CallToolResultSchema,
				options,
			);
		} catch (error) {
			options.signal.throwIfAborted();
			if (error instanceof McpError && error.code === ErrorCode.RequestTimeout)
				throw new Error("kakudo_deadline_exceeded");
			if (error instanceof McpError && error.code === ErrorCode.InvalidParams)
				throw new Error("kakudo_contract_mismatch");
			throw new Error(
				live === client ? "kakudo_call_failed" : "kakudo_unavailable",
			);
		}
		options.signal.throwIfAborted();
		const parsedWire = CallToolResultSchema.safeParse(wire);
		if (!parsedWire.success) throw new Error("kakudo_contract_mismatch");
		const response = parsedWire.data;
		if (response.isError) {
			const content = response.content[0];
			const code = content?.type === "text" ? content.text : "";
			if (TOOL_ERRORS.has(code)) throw new Error(`kakudo_${code}`);
			const detailed = parseStructuredToolError(code);
			if (detailed) throw detailed;
			throw new Error("kakudo_call_failed");
		}
		const parsed = output.safeParse(response.structuredContent);
		if (!parsed.success) throw new Error("kakudo_contract_mismatch");
		return parsed.data;
	}

	const invokeOptional = <T>(
		name: string,
		input: Record<string, unknown>,
		options: CallOptions,
		output: z.ZodType<T>,
	) => {
		if (!availableTools.has(name))
			return Promise.reject(new Error("kakudo_operation_unavailable"));
		return invoke(name, input, options, output);
	};

	const port: KakudoPort = {
		projects: config.projects.map(({ id, name }) => ({ id, name })),
		ready: () => live !== undefined,
		hasTool: (name) => live !== undefined && availableTools.has(name),
		testPlan: (input, options) =>
			invoke(testPlanTool, input, options, testPlanResult),
		effort: (input, options) =>
			invoke(effortTool, input, options, effortResult),
		slo: (input, options) => invoke(sloTool, input, options, sloResult),
		fermi: (input, options) =>
			invokeOptional(fermiTool, input, options, fermiResult),
		informationValue: (input, options) =>
			invokeOptional(
				informationValueTool,
				input,
				options,
				informationValueResult,
			),
		checkConstraints: (input, options) =>
			invokeOptional(
				constraintCheckTool,
				input,
				options,
				constraintCheckResult,
			),
		sloScenarios: (input, options) =>
			invokeOptional(sloScenariosTool, input, options, sloScenariosResult),
		workload: (input, options) =>
			invokeOptional(
				workloadEstimateTool,
				input,
				options,
				workloadEstimateResult,
			),
		systemEstimate: (input, options) =>
			invokeOptional(systemEstimateTool, input, options, systemEstimateResult),
	};
	return {
		port,
		start() {
			if (started || closed) return;
			started = true;
			ensureConnection();
		},
		async close() {
			closed = true;
			if (timer) {
				clearTimeout(timer);
				timer = undefined;
			}
			await transport?.close();
			await opening;
			live = undefined;
		},
	};
}
