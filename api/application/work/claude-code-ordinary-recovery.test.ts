import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../infrastructure/sqlite";
import { migrations, type Runner } from "../../domains/claude-code";
import type { Host, Work } from "../../domains/claude-code/contracts";
import { recoverStopped } from "../../domains/claude-code/driver";
import { pending, read, save } from "../../domains/claude-code/repository";
import {
	migrations as kanbanMigrations,
	readWorkspaceGuards,
} from "../../domains/kanban";
import { migrations as queueMigrations } from "../../domains/queue";
import { claudeWorkspace } from "./claude-code-task-adapter";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

/** A conversation's ordinary work that ended interrupted without its stop confirmed, holding the folder. */
async function setup() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-claude-ordinary-"));
	dirs.push(dir);
	const store = openStore(join(dir, "db"), [
		...queueMigrations,
		...migrations,
		...kanbanMigrations,
	]);
	const workspace = claudeWorkspace("eumenes")!;
	const host = { workspace } as unknown as Host;
	const id = crypto.randomUUID();
	const executionId = crypto.randomUUID();
	await store.write((db) => {
		expect(workspace.hold(db, id)).toBe(true);
		workspace.release(db, id, false);
		save(
			db,
			{
				id,
				source: { conversationId: "main", messageId: "m", runId: "r" },
				status: "interrupted",
				stop: "unconfirmed",
				executionId,
				holdsWorkspace: false,
			} as unknown as Work,
			1,
		);
	});
	const guards = () =>
		store.readSnapshot((db) => readWorkspaceGuards(db, "eumenes"));
	return { store, host, id, executionId, guards };
}

const runner = (state: "stopped" | "failed" | "running" | "unknown") =>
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
	const { store, host, id, executionId, guards } = await setup();
	expect(guards()).toMatchObject([{ state: "unknown" }]);
	expect(store.readSnapshot((db) => pending(db)).map((w) => w.id)).toEqual([
		id,
	]);
	expect(await recoverStopped(store, host, runner("failed"), id, () => 2)).toBe(
		true,
	);
	expect(guards()).toEqual([]);
	const work = store.readSnapshot((db) => read(db, id))!;
	expect(work).toMatchObject({ stop: "confirmed", status: "interrupted" });
	expect(work.observation?.executionId).toBe(executionId);
	expect(store.readSnapshot((db) => pending(db))).toEqual([]);
});

test("the folder stays held while the runner cannot prove the execution stopped", async () => {
	const { store, host, id, guards } = await setup();
	for (const state of ["running", "unknown"] as const)
		expect(await recoverStopped(store, host, runner(state), id, () => 2)).toBe(
			false,
		);
	expect(guards()).toMatchObject([{ state: "unknown" }]);
	expect(store.readSnapshot((db) => read(db, id))?.stop).toBe("unconfirmed");
});
