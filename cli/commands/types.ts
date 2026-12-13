import type { EumenesClient } from "../../client";

/** Parsed command line shared by every command. `positional` excludes the command name. */
export type CliArgs = {
	historyOptions?: {
		from?: string;
		until?: string;
		speaker?: "user" | "assistant";
	};
	historyBefore?: number;
	historyAfter?: number;
	command: string;
	positional: string[];
	json: boolean;
	wait: boolean;
	fresh: boolean;
	stable: boolean;
	readPages: boolean;
	errorReport: boolean;
	context?: boolean;
	contextCall?: number;
	explicitRequestId: string | undefined;
	conversationId: string;
	/** `send --toolchain <id>`: hand the text straight to that toolchain, without the main agent's selection. */
	toolchainId: string | undefined;
	listCursor: string | undefined;
	listLimit: number | undefined;
};

export type CliIo<Client = EumenesClient> = {
	client: Client;
	/** Writes a result to stdout in the format selected by `--json`. */
	show(value: unknown): void;
	/** Writes a diagnostic line to stderr. */
	error(message: string): void;
};

/** Runs one command and resolves with its exit code. Failures are thrown. */
export type CommandRun<Client = EumenesClient> = (
	args: CliArgs,
	io: CliIo<Client>,
) => Promise<number>;

export const USAGE =
	"usage: bun cli/index.ts chat [--conversation ID] [--json]|status|capabilities ...|collection ...|requirements list|requirements show <id>|requirements import <id> <file.json> <state-token-or-new>|requirements disable <id> <token>|requirements enable <id> <token>|web search|web read|web run|web cancel|web cache|web clear|toolchain-history ...|memory ...|send [text] [--wait] [--json] [--request-id UUID] [--toolchain ID]|history [id]|history-search [query] [--from ISO --until ISO --speaker user|assistant --cursor UUID --limit N]|history-read <messageRef> [--before N --after N --cursor UUID]|run <id> [--error-report | --context [--call N]]|cancel <id>|task <id>|task-cancel <id>|task-report <id>|tasks|timer ...|codex-runner ...|recent-clear [conversationId]";
