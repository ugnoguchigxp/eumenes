import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	codexPermissions,
	readCodexEvents,
	runCodexExecution,
} from "../src/codex-managed-engine";
import type { ClaudeEngineInput } from "../src/claude-engine";
import { supervisedTools } from "../src/claude-supervised-tools";

// Each starts real processes, which takes over five seconds when the machine is busy.
setDefaultTimeout(30_000);

test("Codex uses an isolated profile and requires a complete JSONL turn with a final answer", () => {
	const permissions = codexPermissions({
		cwd: "/project",
		readOnly: true,
		protectedPaths: ["/private"],
	});
	expect(permissions.join("\n")).toContain('"/project"="read"');
	expect(permissions.join("\n")).toContain('"/private"="deny"');
	expect(permissions.join("\n")).toContain("network.enabled=false");
	const sessions: string[] = [];
	const evidence: string[] = [];
	const events = readCodexEvents(
		{ onSession: (id) => sessions.push(id) },
		(text) => evidence.push(text),
	);
	for (const event of [
		{ type: "thread.started", thread_id: "thread-1" },
		{
			type: "item.completed",
			item: {
				type: "file_change",
				changes: [{ path: "src/app.ts", kind: "update" }],
			},
		},
		{
			type: "item.completed",
			item: {
				type: "agent_message",
				text: "修正しました。テストは未実行です。",
			},
		},
	])
		events.push(JSON.stringify(event));
	expect(events.result().ok).toBe(false);
	events.push('{"type":"turn.completed"}');
	expect(events.result()).toEqual({
		ok: true,
		final: "修正しました。テストは未実行です。",
		turns: 1,
	});
	expect(sessions).toEqual(["thread-1"]);
	expect(evidence).toHaveLength(2);
	events.push('{"type":"turn.failed"}');
	expect(events.result().ok).toBe(false);
});

function executionInput(): ClaudeEngineInput {
	return {
		cwd: process.cwd(),
		executable: "/no-such-eumenes-test-cli",
		env: {},
		instruction: "Read the project",
		projectInstructions: "",
		readOnly: true,
		deadline: Date.now() + 5000,
		maxTurns: 5,
		tools: [],
		authorize: () => false,
		validateAccount: () => false,
		ask: async () => null,
		onSession: () => {
			throw new Error("unexpected session");
		},
		onEvidence: () => {
			throw new Error("unexpected evidence");
		},
	};
}

test("a missing CLI produces a stopped failure without an execution receipt from the CLI", async () => {
	const result = await runCodexExecution(
		executionInput(),
		new AbortController().signal,
	);
	expect(result.managedExecutionStopped).toBe(true);
	expect(result.result?.ok).toBe(false);
});

test("a managed turn records an authentication failure before spawning", async () => {
	const input = { ...executionInput(), codexAuthAvailable: false };
	const result = await runCodexExecution(input, new AbortController().signal);
	expect(result.managedExecutionStopped).toBe(true);
	expect(result.result?.subtype).toBe("codex_auth_unavailable");
});

test("cancelling a live Codex process confirms its stop", async () => {
	const folder = mkdtempSync(join(tmpdir(), "eumenes-codex-cancel-"));
	try {
		const executable = join(folder, "codex-fixture");
		writeFileSync(
			executable,
			'#!/bin/sh\nprintf \'{"type":"thread.started","thread_id":"fixture"}\\n\'\n/bin/sleep 30\n',
			{ mode: 0o700 },
		);
		const controller = new AbortController();
		const input = {
			...executionInput(),
			executable,
			onSession: () => controller.abort(),
			onEvidence: () => {},
		};
		const result = await runCodexExecution(input, controller.signal);
		expect(result.aborted).toBe(true);
		expect(result.managedExecutionStopped).toBe(true);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
});

test("a supervised Codex review cannot expose a credential file in its prompt", async () => {
	const dir = realpathSync(
		mkdtempSync(join(tmpdir(), "eumenes-codex-review-")),
	);
	try {
		const file = join(dir, ".env.local");
		writeFileSync(file, "P6_TEST_TOKEN=fixture-only\n");
		const deadline = Date.now() + 5000;
		const scope = supervisedTools(
			{
				id: crypto.randomUUID(),
				workId: crypto.randomUUID(),
				readOnly: true,
				generation: 0,
				deadline,
				maxTurns: 5,
				instruction: "Review the source",
				priorExecutionId: null,
				supervised: {
					lease: {
						ownerRef: "test",
						executorId: "test",
						epoch: "test",
						slot: "read",
					},
					authorization: {
						workspaceRef: "test",
						targetRevision: "test",
						deadline,
						mode: "read",
						readablePaths: [file],
						writablePaths: [],
						checks: [],
					},
				},
			},
			dir,
		);
		try {
			let spawned = false;
			const result = await runCodexExecution(
				{
					...executionInput(),
					cwd: dir,
					deadline,
					supervisedTools: scope,
					onProcess: () => {
						spawned = true;
					},
				},
				new AbortController().signal,
			);
			expect(spawned).toBe(false);
			expect(result.result?.subtype).toBe("codex_execution_failed");
		} finally {
			scope.cleanup?.();
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
