import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { migrations as queueMigrations } from "../../queue";
import type { Host, Runner, Work } from "../contracts";
import { recoverStopped } from "../driver";
import { migrations, pending, read, save } from "../repository";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

/** A conversation's ordinary work that ended interrupted without its stop confirmed, holding the workspace. */
async function setup() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-claude-ordinary-unit-"));
	dirs.push(dir);
	const store = openStore(join(dir, "db"), [...queueMigrations, ...migrations]);
	let guard: "held" | "unknown" | "free" = "free";
	const workspace: Host["workspace"] = {
		hold: () => {
			if (guard !== "free") return false;
			guard = "held";
			return true;
		},
		release: (_db, _id, confirmed) => {
			guard = confirmed ? "free" : "unknown";
		},
	};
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
	return { store, host, id, executionId, guard: () => guard };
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

test("an ordinary work's unconfirmed stop stays pending and frees the workspace once the runner reports it stopped", async () => {
	const { store, host, id, executionId, guard } = await setup();
	expect(guard()).toBe("unknown");
	expect(store.readSnapshot((db) => pending(db)).map((w) => w.id)).toEqual([
		id,
	]);
	expect(await recoverStopped(store, host, runner("failed"), id, () => 2)).toBe(
		true,
	);
	expect(guard()).toBe("free");
	const work = store.readSnapshot((db) => read(db, id))!;
	expect(work).toMatchObject({ stop: "confirmed", status: "interrupted" });
	expect(work.observation?.executionId).toBe(executionId);
	expect(store.readSnapshot((db) => pending(db))).toEqual([]);
});

test("the workspace stays held while the runner cannot prove the execution stopped", async () => {
	const { store, host, id, guard } = await setup();
	for (const state of ["running", "unknown"] as const)
		expect(await recoverStopped(store, host, runner(state), id, () => 2)).toBe(
			false,
		);
	expect(guard()).toBe("unknown");
	expect(store.readSnapshot((db) => read(db, id))?.stop).toBe("unconfirmed");
});
