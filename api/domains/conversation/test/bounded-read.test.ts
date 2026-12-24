import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { tailMessages } from "../repository";
import { syntheticImages } from "./image.fixture";
import {
	answerDeliveryMigration,
	avatarMotionMigration,
	createConversationService,
	migration,
	migrations,
} from "..";

async function withService(
	run: (
		service: ReturnType<typeof createConversationService>,
		store: ReturnType<typeof openStore>,
	) => Promise<void>,
) {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-conversation-"));
	const store = openStore(join(dir, "test.sqlite3"), [
		migration,
		avatarMotionMigration,
		answerDeliveryMigration,
	]);
	try {
		await run(createConversationService(store), store);
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}
const msg = (
	n: number,
	role: "user" | "assistant" = "user",
	runId: string | null = null,
) => ({
	id: `m${n}`,
	conversationId: "c1",
	role,
	text: `t${n}`,
	createdAt: "2026-01-01T00:00:00Z",
	runId,
});

test("an invalid stored delivery is dropped for that row only", async () => {
	await withService(async (service, store) => {
		await service.append(msg(1));
		await service.append(msg(2, "assistant", "r1"));
		await service.append(msg(3, "assistant", "r2"));
		await store.write((db) => {
			db.query(
				"INSERT INTO answer_deliveries (run_id, conversation_id, delivery) VALUES (?, ?, ?)",
			).run("r1", "c1", JSON.stringify({ nonsense: true }));
		});
		const conversation = service.get("c1");
		expect(conversation.messages).toHaveLength(3);
		expect(conversation.messages[1]?.delivery).toBeUndefined();
		expect(service.message("m2")?.text).toBe("t2");
		expect(service.message("m2")?.delivery).toBeUndefined();
	});
});

test("a page loads displays, attachments in order and validated attributions without per-message queries", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-page-"));
	const store = openStore(join(dir, "test.sqlite3"), migrations);
	try {
		const service = createConversationService(store);
		const files = await syntheticImages();
		const uploads = await Promise.all(
			files
				.slice(0, 2)
				.map((file) =>
					service.uploadAttachment("c1", crypto.randomUUID(), file),
				),
		);
		const attachments = uploads.reverse();
		const attribution = {
			namespace: "fixture",
			sourceId: "item",
			displayName: "name",
		};
		await service.append({ ...msg(1), attachments, attribution });
		await service.append({ ...msg(2, "assistant"), displayText: "shown" });
		for (let i = 3; i <= 10; i++) await service.append(msg(i));
		store.read((db) => {
			let queries = 0;
			const counted = new Proxy(db, {
				get(target, key) {
					if (key === "query")
						return (sql: string) => {
							queries++;
							return target.query(sql);
						};
					return Reflect.get(target, key);
				},
			});
			tailMessages(counted, "c1", 10, true);
			queries = 0;
			const { messages } = tailMessages(counted, "c1", 10, true);
			expect(messages[0]).toEqual({ ...msg(1), attachments, attribution });
			expect(messages[1]).toEqual({
				...msg(2, "assistant"),
				displayText: "shown",
			});
			expect(messages[2]).toEqual(msg(3));
			expect(
				tailMessages(db, "c1", 10).messages[1]?.displayText,
			).toBeUndefined();
			expect(queries).toBe(1);
		});
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("get keeps the newest 200 messages and reports hasMore", async () => {
	await withService(async (service, store) => {
		await service.append(msg(0));
		await store.write((db) => {
			const insert = db.query(
				"INSERT INTO messages (id, conversation_id, role, text, created_at, run_id) VALUES (?, 'c1', 'user', ?, '2026-01-01T00:00:00Z', NULL)",
			);
			for (let n = 1; n < 200; n++) insert.run(`m${n}`, `t${n}`);
		});
		expect(service.get("c1").messages).toHaveLength(200);
		expect(service.get("c1").hasMore).toBeUndefined();
		await service.append(msg(200));
		const conversation = service.get("c1");
		expect(conversation.messages).toHaveLength(200);
		expect(conversation.hasMore).toBe(true);
		expect(conversation.messages[0]?.id).toBe("m1");
		expect(conversation.messages.at(-1)?.id).toBe("m200");
	});
});

test("turnsBefore returns the preceding messages oldest first", async () => {
	await withService(async (service) => {
		for (let n = 1; n <= 6; n++) await service.append(msg(n));
		expect(service.turnsBefore("c1", "m5", 3).map((m) => m.id)).toEqual([
			"m2",
			"m3",
			"m4",
		]);
		expect(service.turnsBefore("c1", "nope", 3)).toEqual([]);
		expect(service.get("c1").hasMore).toBeUndefined();
	});
});
