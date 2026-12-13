import { resolve } from "node:path";
import { createClient, dialogueRunClient } from "../client";
import { createTransport, type TransportOptions } from "../client/transport";
import { cliFailure } from "./failure";
import { submitSchema } from "../api/domains/dialogue/contracts";
import { readApiToken } from "../api/infrastructure/auth-config";
import { commands } from "./commands";
import { USAGE, type CliArgs } from "./commands/types";

/**
 * How long a request waits for a starting backend, which refuses everything but its status with 503 (spec
 * server-listen-first-startup 2026-11-07 §6). The client sends the same request once more when it is ready.
 */
const STARTING_WAIT_MS = 60_000;

const args = process.argv.slice(2);
if (args[0] === "codex-runner") {
	try {
		await (await import("./codex-runner")).codexRunnerCli(args.slice(1));
		process.exit(0);
	} catch {
		console.error(
			"Codex実行の状態を取得・操作できません。独立runnerの起動と接続先を確認してください。",
		);
		process.exit(2);
	}
}
const json = args.includes("--json");
const wait = args.includes("--wait");
const fresh = args.includes("--fresh");
const stable = args.includes("--stable");
const readPages = args.includes("--read-pages");
const errorReport = args.includes("--error-report");
const context = args.includes("--context");
let contextCall: number | undefined;
let explicitRequestId: string | undefined;
let conversationId = "main";
let toolchainId: string | undefined;
let listCursor: string | undefined;
let listLimit: number | undefined;
const historyOptions: NonNullable<CliArgs["historyOptions"]> = {};
let historyBefore: number | undefined;
let historyAfter: number | undefined;
const positional: string[] = [];
for (let i = 0; i < args.length; i++) {
	const value = args[i];
	if (value === "--call") {
		contextCall = Number(args[++i]);
		if (!Number.isSafeInteger(contextCall) || contextCall < 1) {
			console.error("--call requires a positive input number");
			process.exit(2);
		}
		continue;
	}

	if (
		[
			"--json",
			"--wait",
			"--fresh",
			"--stable",
			"--read-pages",
			"--error-report",
			"--context",
		].includes(value ?? "")
	)
		continue;
	if (
		["--from", "--until", "--speaker", "--before", "--after"].includes(
			value ?? "",
		)
	) {
		const option = args[++i];
		if (value === "--before" || value === "--after") {
			const count = Number(option);
			if (!option || !Number.isInteger(count) || count < 0 || count > 9) {
				console.error("history range requires 0..9");
				process.exit(2);
			}
			if (value === "--before") historyBefore = count;
			else historyAfter = count;
		} else if (value === "--speaker") {
			if (option !== "user" && option !== "assistant") {
				console.error("--speaker requires user or assistant");
				process.exit(2);
			}
			historyOptions.speaker = option;
		} else {
			if (!option || !Number.isFinite(Date.parse(option))) {
				console.error("history date requires ISO date/time");
				process.exit(2);
			}
			const date = new Date(
				Date.parse(
					/^(\d{4}-\d{2}-\d{2})$/.test(option)
						? option + "T00:00:00+09:00"
						: option,
				),
			).toISOString();
			if (value === "--from") historyOptions.from = date;
			else historyOptions.until = date;
		}
		continue;
	}
	if (value === "--request-id") {
		explicitRequestId = args[++i];
		if (!submitSchema.shape.requestId.safeParse(explicitRequestId).success) {
			console.error("--request-id requires a UUID");
			process.exit(2);
		}
		continue;
	}
	if (value === "--cursor") {
		listCursor = args[++i];
		if (!listCursor) {
			console.error("--cursor requires a value");
			process.exit(2);
		}
		continue;
	}
	if (value === "--limit") {
		listLimit = Number(args[++i]);
		if (!Number.isInteger(listLimit) || listLimit < 1 || listLimit > 50) {
			console.error("--limit requires an integer from 1 to 50");
			process.exit(2);
		}
		continue;
	}
	if (value === "--conversation") {
		conversationId = args[++i] ?? "";
		if (!conversationId) {
			console.error("--conversation requires an ID");
			process.exit(2);
		}
		continue;
	}
	if (value === "--toolchain") {
		toolchainId = args[++i];
		if (
			!toolchainId ||
			!submitSchema.shape.toolchainId.safeParse(toolchainId).success
		) {
			console.error("--toolchain requires a toolchain ID");
			process.exit(2);
		}
		continue;
	}
	if (!value || value.startsWith("--")) {
		console.error(`Unknown option: ${value}`);
		process.exit(2);
	}
	positional.push(value);
}
const command = positional.shift();

if (command !== "web" && (fresh || stable || readPages)) {
	console.error("--fresh, --stable and --read-pages are web options");
	process.exit(2);
}
if (errorReport && command !== "run") {
	console.error("--error-report is an option of run");
	process.exit(2);
}
if (
	(context && (command !== "run" || errorReport)) ||
	(contextCall !== undefined && !context)
) {
	console.error("Use run <id> --context [--call <number>] [--json]");
	process.exit(2);
}
function configureClient<Client>(
	create: (url: string, token: string, options: TransportOptions) => Client,
): Client {
	try {
		return create(
			process.env.EUMENES_URL ?? "http://127.0.0.1:8787",
			readApiToken(
				process.env,
				resolve(import.meta.dir, "../data/eumenes.sqlite3"),
			),
			{ startingWaitMs: STARTING_WAIT_MS },
		);
	} catch (error) {
		console.error(
			error instanceof Error ? error.message : "API auth is not configured",
		);
		console.error("Start the backend once to create the API token.");
		process.exit(2);
	}
}
function show(value: unknown) {
	console.log(
		json
			? JSON.stringify(value)
			: typeof value === "string"
				? value
				: JSON.stringify(value, null, 2),
	);
}
async function main(): Promise<number> {
	const cliArgs: CliArgs = {
		command: command ?? "",
		positional,
		json,
		wait,
		fresh,
		stable,
		readPages,
		errorReport,
		context,
		contextCall,
		explicitRequestId,
		conversationId,
		toolchainId,
		listCursor,
		listLimit,
		historyOptions,
		historyBefore,
		historyAfter,
	};
	const io = { show, error: (message: string) => console.error(message) };
	if (command === "send") {
		const client = configureClient((url, token, options) =>
			dialogueRunClient(createTransport(url, token, options)),
		);
		return commands.send(cliArgs, { ...io, client });
	}
	const client = configureClient(createClient);
	const run = Object.hasOwn(commands, cliArgs.command)
		? commands[cliArgs.command]
		: undefined;
	if (!run) throw new Error(USAGE);
	return run(cliArgs, { ...io, client });
}
try {
	process.exitCode = await main();
} catch (error) {
	const failure = cliFailure(
		error,
		command === "web" &&
			error instanceof Error &&
			["TimeoutError", "AbortError"].includes(error.name)
			? 4
			: 2,
	);
	for (const line of failure.lines) console.error(line);
	process.exitCode = failure.exitCode;
}
