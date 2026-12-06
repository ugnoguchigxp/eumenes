import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
	createTerminals,
	createTerminalHost,
	terminalHostClient,
	type SpawnPty,
} from "../../domains/terminals";
import { openStore } from "../../infrastructure/sqlite";
import { waitFor } from "../../infrastructure/wait-for";
import { migrations } from "../migrations";
import { createTerminalsAdapter } from "./terminals-adapter";

test("terminal-host preserves queued execution, manualFlight snapshot fields, and replays offline Stop", async () => {
	const dir = mkdtempSync(join("/tmp", "eumenes-dev-apply-"));
	const socket = join(dir, "host.sock");
	const store = openStore(join(dir, "db"), migrations);
	const spawned: Array<{
		sessionId: string;
		token: string;
		claudeId: string;
	}> = [];

	const spawn: SpawnPty = ({ command }) => {
		const settingsPath = command[command.indexOf("--settings") + 1]!;
		const settingsText = readFileSync(settingsPath, "utf8");
		const headersPath = settingsPath.replace(/\.json$/, ".header");
		const sessionId = /hooks\/terminals\/([0-9a-f-]{36})/.exec(
			settingsText,
		)![1]!;
		const token = /x-eumenes-hook-token: ([0-9a-f]{64})/.exec(
			readFileSync(headersPath, "utf8"),
		)![1]!;
		const flag = command.findIndex(
			(a) => a === "--session-id" || a === "--resume",
		);
		spawned.push({ sessionId, token, claudeId: command[flag + 1]! });
		const exited = Promise.withResolvers<number | null>();
		return {
			write() {},
			resize() {},
			kill() {
				exited.resolve(null);
			},
			close() {},
			exited: exited.promise,
		};
	};

	const host = createTerminalHost({ cwd: dir, command: ["claude"], spawn });
	const server = Bun.serve({
		unix: socket,
		fetch: async (req) =>
			(await host.fetch(req, socket)) ??
			new Response("not found", { status: 404 }),
	});
	const client = terminalHostClient(socket);

	const postHook = (n: number, payload: Record<string, unknown>) =>
		fetch(`http://localhost/hooks/terminals/${spawned[n]!.sessionId}`, {
			unix: socket,
			method: "POST",
			headers: {
				"content-type": "application/json",
				"x-eumenes-hook-token": spawned[n]!.token,
			},
			body: JSON.stringify({
				session_id: spawned[n]!.claudeId,
				...payload,
			}),
		} as RequestInit);

	let api1: ReturnType<typeof createTerminals> | undefined;
	let api2: ReturnType<typeof createTerminals> | undefined;
	try {
		api1 = createTerminals({
			command: ["claude"],
			store,
			host: client,
			cwd: dir,
		});
		await api1.recover();
		const adapter1 = createTerminalsAdapter(api1);
		const op1 = crypto.randomUUID();
		let req1 = "";
		await store.write((tx) => {
			const res = adapter1.invokeInTransaction(tx, {
				requestId: op1,
				issuedAt: new Date().toISOString(),
				operationName: "claude-code.handoff",
				input: { prompt: "最初の実装" },
				origin: {
					kind: "task",
					conversationId: "conv-apply",
					messageId: "m1",
				} as Parameters<typeof adapter1.invokeInTransaction>[1]["origin"],
			});
			req1 = (res.receipt as { attemptId: string }).attemptId;
		});
		await waitFor(() => spawned.length === 1, { timeout: 1000 }).catch((e) => {
			throw new Error(`stepA spawned=${spawned.length}: ${e}`);
		});
		const rInit = await postHook(0, {
			hook_event_name: "SessionStart",
			source: "startup",
		});
		expect(rInit.status).toBe(204);
		const rPrompt = await postHook(0, {
			hook_event_name: "UserPromptSubmit",
			prompt_id: "p1",
			prompt: "最初の実装",
		});
		expect(rPrompt.status).toBe(204);
		await waitFor(
			() =>
				store.read((db) => api1!.requestInTransaction(db, req1)?.state) ===
				"started",
			{ timeout: 1000 },
		).catch((e) => {
			throw new Error(
				`stepB state=${store.read((db) => api1!.requestInTransaction(db, req1)?.state)}: ${e}`,
			);
		});

		// Enqueue a second queued request while p1 is still running.
		const op2 = crypto.randomUUID();
		let req2 = "";
		await store.write((tx) => {
			const res = adapter1.invokeInTransaction(tx, {
				requestId: op2,
				issuedAt: new Date().toISOString(),
				operationName: "claude-code.handoff",
				input: { prompt: "後続キュータスク" },
				origin: {
					kind: "task",
					conversationId: "conv-apply",
					messageId: "m2",
				} as Parameters<typeof adapter1.invokeInTransaction>[1]["origin"],
			});
			req2 = (res.receipt as { attemptId: string }).attemptId;
		});

		// Simulate dev:apply API swap.
		host.preserve(true);
		await api1.closeAll();
		expect(api1.preservedOnClose()).toBe(true);
		const dummy = {} as Parameters<
			NonNullable<
				typeof adapter1.execution
			>["preservesOnCloseInTransaction"] & {}
		>[2];
		expect(
			store.read((db) =>
				adapter1.execution!.preservesOnCloseInTransaction!(db, op1, dummy),
			),
		).toBe(true);
		expect(
			store.read((db) =>
				adapter1.execution!.preservesOnCloseInTransaction!(db, op2, dummy),
			),
		).toBe(true);

		// Stop arrives from Claude Code while API is down.
		const stopRes = await postHook(0, {
			hook_event_name: "Stop",
			prompt_id: "p1",
			last_assistant_message: "dev:apply 中に完了しました。",
		});
		expect(stopRes.status).toBe(204);

		// New API boots and runs terminals.recover() before agents.recover().
		api2 = createTerminals({
			command: ["claude"],
			store,
			host: client,
			cwd: dir,
		});
		await api2.recover();
		await api2.settled();
		await waitFor(
			() =>
				store.read((db) => api2!.requestInTransaction(db, req1)?.state) ===
				"completed",
			{ timeout: 1500 },
		).catch((e) => {
			const r1 = store.read((db) => api2!.requestInTransaction(db, req1));
			throw new Error(`after recover req1=${JSON.stringify(r1)}: ${e}`);
		});
		expect(api2.reconnectedHost()).toBe(true);
		expect(
			store.read((db) => api2!.requestInTransaction(db, req2)?.state),
		).not.toBe("cancelled");
		const adapter2 = createTerminalsAdapter(api2);
		expect(
			store.read((db) =>
				adapter2.execution!.continuesAfterRestartInTransaction!(db, op1, dummy),
			),
		).toBe(true);
	} finally {
		host.preserve(false);
		await api2?.closeAll();
		server.stop(true);
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
