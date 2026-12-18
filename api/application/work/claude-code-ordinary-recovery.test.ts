import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../infrastructure/sqlite";
import {
	createCapabilities,
	migrations as capabilityMigrations,
} from "../../domains/capabilities";
import {
	createClaudeCode,
	migrations,
	type Host,
	type Runner,
} from "../../domains/claude-code";
import type { DecisionInference } from "../../domains/inference";
import {
	migrations as kanbanMigrations,
	readWorkspaceGuards,
} from "../../domains/kanban";
import {
	createQueue,
	migrations as queueMigrations,
} from "../../domains/queue";
import { claudeWorkspace } from "./claude-code-task-adapter";

const dirs: string[] = [];
const stores: Array<ReturnType<typeof openStore>> = [];
afterEach(async () => {
	for (const store of stores.splice(0)) await store.close();
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

/** A conversation's ordinary work that ended interrupted without its stop confirmed, holding the folder. */
async function setup(runner: Runner) {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-claude-ordinary-"));
	dirs.push(dir);
	const store = openStore(join(dir, "db"), [
		...capabilityMigrations,
		...queueMigrations,
		...migrations,
		...kanbanMigrations,
	]);
	stores.push(store);
	const queue = createQueue(store);
	const capabilities = createCapabilities(store, new Set(["claude-code"]));
	const inference = {
		captureUserControlInTransaction: () => "request",
		executeControl: async () => ({
			requestId: "request",
			attemptId: "attempt",
			value: JSON.stringify({}),
		}),
		acceptInTransaction: () => true,
	} satisfies DecisionInference;
	const service = createClaudeCode({
		store,
		queue,
		capabilities,
		inference,
		runner,
		now: () => 2,
	});
	const workspace = claudeWorkspace("eumenes")!;
	service.configure({
		workspace,
		deliverInTransaction: () => true,
		validSourceInTransaction: () => true,
	} as unknown as Host);
	const id = crypto.randomUUID();
	const executionId = crypto.randomUUID();
	await store.write((db) => {
		expect(workspace.hold(db, id)).toBe(true);
		workspace.release(db, id, false);
		db.query(
			"INSERT INTO claude_code_work(id,pending,updated_at,data) VALUES(?,1,1,?)",
		).run(
			id,
			JSON.stringify({
				id,
				revision: 1,
				source: { conversationId: "main", messageId: "m", runId: "r" },
				status: "interrupted",
				stop: "unconfirmed",
				executionId,
				holdsWorkspace: false,
				deadline: 1000,
			}),
		);
	});
	const guards = () =>
		store.readSnapshot((db) => readWorkspaceGuards(db, "eumenes"));
	const readWork = () =>
		store.readSnapshot((db) => {
			const row = db
				.query<{ pending: number; data: string }, [string]>(
					"SELECT pending,data FROM claude_code_work WHERE id=?",
				)
				.get(id);
			return row ? { pending: row.pending, work: JSON.parse(row.data) } : null;
		});
	return { service, id, executionId, guards, readWork };
}

const makeRunner = (state: "stopped" | "failed" | "running" | "unknown") =>
	({
		ready: () => true,
		async inspect(id: string) {
			return {
				executionId: id,
				seq: 2,
				state,
				managedExecutionStopped: state === "stopped" || state === "failed",
			};
		},
	}) as unknown as Runner;

test("an ordinary work's unconfirmed stop stays pending and frees the folder once the runner reports it stopped", async () => {
	const { service, executionId, guards, readWork } = await setup(
		makeRunner("failed"),
	);
	expect(guards()).toMatchObject([{ state: "unknown" }]);
	expect(readWork()?.pending).toBe(1);
	await service.recover();
	expect(guards()).toEqual([]);
	const saved = readWork()!;
	expect(saved.pending).toBe(0);
	expect(saved.work).toMatchObject({
		stop: "confirmed",
		status: "interrupted",
	});
	expect(saved.work.observation?.executionId).toBe(executionId);
	await service.close();
});

test("the folder stays held while the runner cannot prove the execution stopped", async () => {
	for (const state of ["running", "unknown"] as const) {
		const { service, guards, readWork } = await setup(makeRunner(state));
		await service.recover();
		expect(guards()).toMatchObject([{ state: "unknown" }]);
		expect(readWork()?.work.stop).toBe("unconfirmed");
		await service.close();
	}
});
