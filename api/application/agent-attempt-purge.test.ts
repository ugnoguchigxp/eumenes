import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../infrastructure/config";
import { createLifecycleRunner } from "./lifecycle";
import { createLifecycles } from "./server-lifecycles";
import { buildServices } from "./server-services";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

test("a forget invokes inference agent attempt revocation inside the forget's own writer transaction", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-purge-"));
	dirs.push(dir);
	const services = await buildServices(
		loadConfig({
			EUMENES_DB: join(dir, "db.sqlite3"),
			EUMENES_TOOLCHAIN_ENABLED: "0",
			EUMENES_CLAUDE_WORK_RUNNER_AUTOSTART: "0",
			EUMENES_WORLD: "protect",
		}),
	);
	try {
		const messageId = crypto.randomUUID();
		await services.store.write((db) => {
			services.conversation.appendInTransaction(db, {
				id: messageId,
				conversationId: "main",
				role: "user",
				text: "forget me",
				createdAt: new Date().toISOString(),
			} as never);
		});
		const calls: Array<{
			inWriterTx: boolean;
			messageIds: readonly string[];
			itemIds: readonly string[];
		}> = [];
		const spy = spyOn(
			services.inference,
			"revokeAgentAttemptsInTransaction",
		).mockImplementation((db, input) => {
			calls.push({
				inWriterTx: services.store.isWriter?.(db) === true,
				messageIds: [...input.messageIds],
				itemIds: [...input.itemIds],
			});
		});
		await services.memory.recover();
		await services.memory.forget({
			conversationId: "main",
			itemIds: [],
			messageIds: [messageId],
		});
		spy.mockRestore();
		expect(calls).toEqual([
			{
				inWriterTx: true,
				messageIds: [messageId],
				itemIds: [],
			},
		]);
	} finally {
		const items = createLifecycles(services, { name: "http", close: () => {} });
		await createLifecycleRunner(items).closeAll(15_000);
	}
}, 30_000);
