import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createConversationService } from "../../domains/conversation";
import {
	createTerminalHost,
	createTerminals,
	terminalHostClient,
	type HookPayload,
} from "../../domains/terminals";
import { openStore } from "../../infrastructure/sqlite";
import { waitFor } from "../../infrastructure/wait-for";
import { migrations } from "../migrations";
import { saveHostedTerminalReports } from "./claude-code-reports";
import { createTerminalWorkspacePort } from "./terminal-workspace";

test("a task that finishes while its API is away reports to its original conversation once", async () => {
	const dir = mkdtempSync("/tmp/eumenes-pty-recovery-");
	const socket = join(dir, "pty.sock");
	const database = join(dir, "db.sqlite3");
	let started = 0;
	let stopped = 0;
	let claudeId = "";
	let token = "";
	const host = createTerminalHost({
		cwd: dir,
		command: ["fixture-claude"],
		spawn({ command }) {
			started++;
			claudeId = command[command.indexOf("--session-id") + 1]!;
			const settings = command[command.indexOf("--settings") + 1]!;
			token = readFileSync(settings.replace(/\.json$/, ".header"), "utf8")
				.split(": ")[1]!
				.trim();
			const exited = Promise.withResolvers<number | null>();
			return {
				write() {},
				resize() {},
				close() {},
				kill() {
					stopped++;
					exited.resolve(0);
				},
				exited: exited.promise,
			};
		},
	});
	const server = Bun.serve({
		unix: socket,
		async fetch(request) {
			return (
				(await host.fetch(request, socket)) ??
				new Response(null, { status: 404 })
			);
		},
	});
	const port = terminalHostClient(socket);
	function api() {
		const store = openStore(database, migrations);
		const conversation = createConversationService(store);
		const terminals = createTerminals({
			store,
			cwd: dir,
			command: ["fixture-claude"],
			host: port,
			curl: "curl",
			workspace: createTerminalWorkspacePort({
				store,
				executorId: "claude-code",
				workspaceRef: () => "eumenes",
			}),
		});
		saveHostedTerminalReports(terminals, conversation);
		return { store, conversation, terminals };
	}
	let active = api();
	async function closeApi() {
		await active.terminals.closeAll();
		await active.store.close();
	}
	const attemptId = crypto.randomUUID();
	const conversationId = "original";
	const prompt = "Run the fixture verification";
	const report = "12 tests passed";
	try {
		await active.terminals.recover();
		await active.conversation.append({
			id: "original-input",
			conversationId,
			role: "user",
			text: prompt,
			createdAt: new Date().toISOString(),
			runId: null,
		});
		await active.store.write((tx) =>
			active.terminals.enqueueInTransaction(tx, {
				attemptId,
				owner: "direct",
				target: "new",
				mode: "work",
				projectId: "eumenes",
				origin: "conversation",
				conversationId,
				task: "Fixture verification",
				prompt,
			}),
		);
		const readTask = () =>
			active.store.read((tx) =>
				active.terminals.requestInTransaction(tx, attemptId),
			);
		await waitFor(() => readTask()?.state === "delivered", {
			timeout: 5000,
			interval: 10,
		});
		const originalTerminal = active.terminals.list().sessions[0]!;
		async function hook(payload: HookPayload) {
			const response = await fetch(
				`http://localhost/hooks/terminals/${originalTerminal.id}`,
				{
					unix: socket,
					method: "POST",
					headers: { "x-eumenes-hook-token": token },
					body: JSON.stringify({ session_id: claudeId, ...payload }),
				},
			);
			expect(response.status).toBe(204);
		}
		await hook({ hook_event_name: "SessionStart", source: "startup" });
		await hook({
			hook_event_name: "UserPromptSubmit",
			prompt,
			prompt_id: "turn",
		});
		await waitFor(() => readTask()?.state === "started", {
			timeout: 5000,
			interval: 10,
		});
		const steerId = crypto.randomUUID();
		const steerText = "Include the selected follow-up in the report";
		await active.store.write((tx) =>
			active.terminals.enqueueInTransaction(tx, {
				attemptId: steerId,
				owner: "direct",
				target: "current",
				mode: "work",
				projectId: "eumenes",
				origin: "conversation",
				conversationId,
				task: steerText.slice(0, 40),
				prompt: steerText,
			}),
		);
		await active.terminals.reserveSteer(steerId, attemptId, conversationId);
		const request = {
			sessionId: claudeId,
			promptId: "turn",
			batchId: "a".repeat(64),
		};
		const steerHook = (kind: "claim" | "received") =>
			fetch(`http://localhost/hooks/terminals/${originalTerminal.id}/steer`, {
				unix: socket,
				method: "POST",
				headers: { "x-eumenes-hook-token": token },
				body: JSON.stringify({
					...request,
					kind,
					...(kind === "received" ? { requestId: steerId } : {}),
					expiresAt: Date.now() + 1500,
				}),
			});
		expect(await (await steerHook("claim")).json()).toEqual({
			requestId: steerId,
			text: steerText,
		});
		expect((await steerHook("claim")).status).toBe(204);
		host.preserve(true);
		await closeApi();
		expect(stopped).toBe(0);
		expect((await steerHook("received")).status).toBe(204);
		const stop = {
			hook_event_name: "Stop",
			prompt_id: "turn",
			last_assistant_message: report,
		} as const;
		await hook(stop);
		await hook(stop);

		active = api();
		await active.terminals.recover();
		expect(readTask()).toMatchObject({
			state: "completed",
			lastReport: report,
		});
		expect(
			active.terminals.requestQueue(conversationId).requests,
		).toMatchObject([{ id: steerId, status: "steer_handed_over" }]);
		expect(active.terminals.list().sessions).toMatchObject([
			{ id: originalTerminal.id, run: originalTerminal.run, status: "running" },
		]);
		expect(
			await active.terminals.startGuarded({ cols: 90, rows: 30 }),
		).toMatchObject({
			id: originalTerminal.id,
			run: originalTerminal.run,
		});
		expect(started).toBe(1);
		const reports = () =>
			active.conversation
				.get(conversationId)
				.messages.filter((message) => message.role === "assistant");
		expect(reports()).toHaveLength(1);
		expect(reports()[0]?.text).toContain(report);
		await closeApi();
		active = api();
		await active.terminals.recover();
		expect(reports().map((message) => message.id)).toEqual([
			`terminal-request:${attemptId}`,
		]);
		expect(await port.events()).toEqual([]);
	} finally {
		host.preserve(false);
		try {
			await closeApi();
		} finally {
			await host.close();
			await server.stop(true);
			rmSync(dir, { recursive: true, force: true });
		}
	}
}, 20000);
