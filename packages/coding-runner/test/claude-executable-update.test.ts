import { afterEach, expect, test } from "bun:test";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runClaudeExecution } from "../src/claude-engine";
import { createDefaultClaudePrepare } from "../src/claude-policy";
import type { ClaudeStart } from "../src/claude-contracts";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

/** A stand-in CLI version: it only answers `auth status --json`. */
function version(dir: string, name: string) {
	const file = join(dir, "versions", name);
	writeFileSync(
		file,
		`#!/bin/sh\necho '{"loggedIn":true,"authMethod":"claude.ai"}'\n`,
	);
	chmodSync(file, 0o755);
	return file;
}

test("each execution runs the CLI version installed now, not the one found when the daemon started", () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "eumenes-claude-cli-")));
	dirs.push(dir);
	mkdirSync(join(dir, "versions"));
	mkdirSync(join(dir, "workspace"));
	const link = join(dir, "claude");
	const first = version(dir, "2.1.1");
	symlinkSync(first, link);
	const { prepare } = createDefaultClaudePrepare({
		root: join(dir, "root"),
		workspace: join(dir, "workspace"),
		executable: link,
	});
	const spec = {
		instruction: "x",
		deadline: Date.now() + 60_000,
		maxTurns: 1,
		readOnly: true,
	} as unknown as ClaudeStart;
	expect(prepare(spec).executable).toBe(first);
	// The CLI updates itself: the link moves to the new version and the old file is deleted.
	const second = version(dir, "2.1.2");
	unlinkSync(link);
	symlinkSync(second, link);
	unlinkSync(first);
	expect(prepare(spec).executable).toBe(second);
	unlinkSync(second);
	expect(() => prepare(spec)).toThrow("claude_cli_missing");
});

test("an execution whose CLI is gone fails as stopped, naming the cause, so the runner is not quarantined", async () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "eumenes-claude-cli-")));
	dirs.push(dir);
	// The SDK refuses a missing executable before it spawns anything.
	const refuse = (() => ({
		[Symbol.asyncIterator]: async function* () {
			yield* [];
			throw new ReferenceError("Claude Code executable not found");
		},
		close: () => {},
	})) as unknown as Parameters<typeof runClaudeExecution>[2];
	const outcome = await runClaudeExecution(
		{
			cwd: dir,
			executable: join(dir, "versions", "gone"),
			env: {},
			instruction: "x",
			projectInstructions: "",
			deadline: Date.now() + 60_000,
			maxTurns: 1,
			tools: ["Read"],
			authorize: () => true,
			validateAccount: () => true,
			onSession: () => {},
			onToolActivity: () => {},
			onEvidence: () => {},
			ask: async () => null,
		},
		new AbortController().signal,
		refuse,
	);
	expect(outcome.managedExecutionStopped).toBe(true);
	expect(outcome.result?.ok).toBe(false);
	expect(outcome.result?.errorDetail).toBe("claude_cli_missing");
});
