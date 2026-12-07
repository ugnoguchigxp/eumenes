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
const absolutePath = z.string().refine(isAbsolute);
const configSchema = z.strictObject({
	kakudoRoot: absolutePath,
	nodePath: absolutePath,
	typescriptModule: absolutePath.optional(),
	projects: z.array(project.extend({ root: absolutePath })).default([]),
});
const toolNames = Object.keys(kakudoToolVersions);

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
	let opening: Promise<void> | undefined;
	let transport: StdioClientTransport | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;
	let closed = false;
	let failure: string | undefined;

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
			if (live === candidate) live = undefined;
		};
		try {
			await candidate.connect(next, { timeout: 5_000 });
			const { tools, nextCursor } = await candidate.listTools(
				{},
				{ timeout: 5_000 },
			);
			if (
				nextCursor ||
				tools.length !== toolNames.length ||
				toolNames.some((name) => {
					const output = tools.find((tool) => tool.name === name)?.outputSchema;
					const expected =
						kakudoToolVersions[name as keyof typeof kakudoToolVersions];
					return (
						(
							output?.properties?.schemaVersion as
								{ const?: string } | undefined
						)?.const !== expected
					);
				})
			)
				throw new Error("kakudo_contract_mismatch");
			if (!closed && transport === next) {
				live = candidate;
				failure = undefined;
				log.info("kakudo.ready", { count: tools.length });
			}
		} catch (error) {
			const code =
				error instanceof Error && error.message === "kakudo_contract_mismatch"
					? error.message
					: "kakudo_unavailable";
			if (!closed && failure !== code)
				log.warn("kakudo.connection_failed", { reason: code });
			failure = code;
		} finally {
			if (live !== candidate) await candidate.close().catch(() => {});
		}
	}

	function ensureConnection() {
		if (!closed && !live && !opening) {
			opening = connect().finally(() => {
				opening = undefined;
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
			throw new Error(
				TOOL_ERRORS.has(code) ? `kakudo_${code}` : "kakudo_call_failed",
			);
		}
		const parsed = output.safeParse(response.structuredContent);
		if (!parsed.success) throw new Error("kakudo_contract_mismatch");
		return parsed.data;
	}

	const port: KakudoPort = {
		projects: config.projects.map(({ id, name }) => ({ id, name })),
		ready: () => live !== undefined,
		testPlan: (input, options) =>
			invoke(testPlanTool, input, options, testPlanResult),
		effort: (input, options) =>
			invoke(effortTool, input, options, effortResult),
		slo: (input, options) => invoke(sloTool, input, options, sloResult),
	};
	return {
		port,
		start() {
			if (timer || closed) return;
			ensureConnection();
			timer = setInterval(ensureConnection, 3_000);
			timer.unref();
		},
		async close() {
			closed = true;
			if (timer) clearInterval(timer);
			await transport?.close();
			await opening;
			live = undefined;
		},
	};
}
