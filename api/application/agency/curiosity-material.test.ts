import { test, expect } from "bun:test";
import { createContinuityService } from "../../domains/continuity";
import { saveItem } from "../../domains/memory/test/memory.fixture";
import { agendaFixture } from "./always-on.fixture";
import { memoryMaterials } from "./curiosity-material";

test("a real confirmed item offers a scoped original, never an entire conversation or an assistant message", async () => {
	const f = await agendaFixture();
	try {
		await f.start();
		const quote = "曇りの日は、帰りだけ運河沿いを選んだ";
		await f.user(
			"user-a",
			"ao",
			"他の話だよ。" + quote + "。これは置いておいて。",
		);
		await f.assistant("r", "なるほど。");
		const memory = f.h.memory!;
		const item = await saveItem(f.h.store, memory, {
			conversationId: "ao",
			messageId: "user-a",
			quote,
			kind: "preference",
			semanticKey: "canal",
			text: "運河沿いが好き",
		});
		const ports = {
			memory,
			conversation: f.h.conversation,
			continuity: createContinuityService(),
		};
		const result = f.h.store.readSnapshot((db) =>
			memoryMaterials(db, ports, f.now),
		);
		expect(result?.observations).toHaveLength(1);
		const source = f.h.store.readSnapshot((db) =>
			ports.conversation.sourceInTransaction(db, "user-a"),
		);
		if (source.state !== "available") throw Error("missing_original");
		expect(result?.observations[0]?.at).toBe(
			Date.parse(source.message.createdAt),
		);
		expect(result?.observations[0]).toMatchObject({
			origin: "user",
			text: "運河沿いが好き",
			memoryRefs: ["memory:" + item.id],
			conversationIds: ["ao"],
		});
		const values = result!.methods.flatMap((m) =>
			m.type === "local" ? [f.h.store.readSnapshot((db) => m.read(db))] : [],
		);
		expect(values).toContainEqual({ kind: "string", value: quote });
		expect(values).toContainEqual({ kind: "boolean", value: false });
		expect(JSON.stringify(result)).not.toContain("他の話");
	} finally {
		await f.close();
	}
});
