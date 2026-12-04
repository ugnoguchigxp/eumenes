import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createCodexWebNote } from "./codex-web-note";

const environment = {
	PATH: "/bin:/usr/bin",
	HOME: "/home/fixture",
	EUMENES_API_TOKEN: "must-not-reach-codex",
	OPENAI_API_KEY: "must-not-reach-codex",
};
const call = {
	model: "research-model",
	reasoning: "low" as const,
	webSearch: "live" as const,
	prompt: "指示\n\n依頼:\n調べる",
	signal: new AbortController().signal,
};

test("each turn runs codex from a new empty home with only the allowed environment, locked features and no MCP", async () => {
	const seen: Record<string, any>[] = [];
	const home: string[][] = [];
	const launcher: string[] = [];
	const note = createCodexWebNote(environment, "sh", {}, async (input) => {
		seen.push(input);
		home.push(readdirSync(input.env.CODEX_HOME!));
		launcher.push(readFileSync(input.command, "utf8"));
		return { text: "題: 題\n要約: 要\n---\n本文", searches: 1, usage: null };
	});
	const result = await note.turn!(call);
	await note.turn!(call);
	expect(result.text).toContain("本文");
	const input = seen[0]!;
	expect(input.env.EUMENES_ISOLATED_CODEX).toEndWith("/sh");
	expect(input.env).toEqual({
		PATH: "/bin:/usr/bin",
		HOME: "/home/fixture",
		CODEX_HOME: input.env.CODEX_HOME,
		EUMENES_ISOLATED_CODEX: input.env.EUMENES_ISOLATED_CODEX,
	});
	// Nothing of the person's Codex home: an empty workspace, and no login to link in the fixture.
	expect(home[0]).toEqual(["workspace"]);
	expect(launcher[0]).toContain(
		'exec --ephemeral --ignore-user-config --ignore-rules "$@"',
	);
	// Every turn has its own home, removed when the turn ends.
	expect(seen[1]!.env.CODEX_HOME).not.toBe(input.env.CODEX_HOME);
	expect(existsSync(dirname(input.command))).toBe(false);
	expect(existsSync(join(dirname(input.command), "codex-home"))).toBe(false);
	expect(input).toMatchObject({
		model: "research-model",
		reasoning: "low",
		webSearch: "live",
		prompt: call.prompt,
		signal: call.signal,
		configOverrides: [
			"mcp_servers={}",
			"skills.include_instructions=false",
			"include_permissions_instructions=false",
			"include_collaboration_mode_instructions=false",
			"include_environment_context=false",
			"features.shell_snapshot=false",
		],
	});
	expect(input.config.features).toMatchObject({
		shell_tool: false,
		plugins: false,
		js_repl: false,
		skip_host_skill_discovery: true,
		multi_agent_v2: {
			root_agent_usage_hint_text: "",
			multi_agent_mode_hint_text: "",
		},
	});
	// The web search runs through the code mode host: turned off, the turn cannot search (live check 2026-11-11).
	expect(input.config.features).not.toHaveProperty("code_mode_host");
	expect(input.config.project_doc_max_bytes).toBe(0);
	expect(input.config.history).toEqual({ persistence: "none" });
});

test("without a codex executable there is no turn, so the task is not offered", () => {
	const note = createCodexWebNote(environment, "no-such-codex-executable", {});
	expect(note.turn).toBeUndefined();
});

test("a finished turn is recorded as a Codex SDK attempt of the inference ledger", async () => {
	const recorded: unknown[] = [];
	const note = createCodexWebNote(environment, "sh", {
		recordExternalCodexAttempt: async (attempt) => {
			recorded.push(attempt);
		},
	});
	const attempt = {
		subject: "web-note:1",
		model: "research-model",
		started: 1,
		ended: 2,
		status: "succeeded" as const,
		reason: null,
		usage: { input: 10, cachedInput: 4, output: 3, reasoning: 1 },
	};
	await note.record!(attempt);
	expect(recorded).toEqual([attempt]);
});
