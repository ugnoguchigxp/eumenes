import { test, expect } from "bun:test";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { createConversationService } from "../../conversation";
import { createContinuityService } from "../../continuity";
import { createMemoryService } from "..";
import { memoryTestMigrations, setupMemory } from "./memory.fixture";

test("agent facts are independent of State; revision, owner, source and availability are checked at write and use", async () => {
	const h = await setupMemory();
	try {
		const { agentFacts: agent, referenceInputs: port } = h.memory;
		const read = () => h.store.read((db) => agent.view(db, "c1", {}));
		const empty = read();
		const original = await h.exchange("愛称はミナ", "今はニットが好きです。");
		const claim = { quote: "愛称はミナ", alias: "ミナ" };
		const other = await h.say("user", claim.quote, "c2");
		const check = (id: string) =>
			h.store.write((db) => agent.save(db, empty, id, claim, "teach"));
		await expect(check(other)).rejects.toThrow("invalid_source");
		await expect(check(original.answerId!)).rejects.toThrow("invalid_source");
		await expect(
			h.store.write((db) =>
				agent.save(
					db,
					{ ...empty, owner: "other" },
					original.userId,
					claim,
					"teach",
				),
			),
		).rejects.toThrow("memory_unavailable");
		await check(original.userId);
		const first = read();
		const source = first.facts[0]!.source;
		const stale = () =>
			h.store.read((db) => port.staleInTransaction(db, [source]));
		expect(stale()).toEqual([]);
		expect(
			h.store.read((db) => agent.view(db, "c2", {})).facts[0]!.source,
		).toBe(source);
		await h.store.write((db) =>
			agent.save(db, first, original.userId, claim, "teach"),
		);
		expect(read().facts).toEqual(first.facts);
		await h.memory.setEnabled(false);
		expect(read().facts).toEqual([]);
		expect(stale()).toContain(source);
		await expect(check(original.userId)).rejects.toThrow("memory_unavailable");
		await h.memory.setEnabled(true);
		const later = await h.say("user", claim.quote);
		await h.store.write((db) => agent.save(db, first, later, claim, "teach"));
		expect(stale()).toContain(source);
		expect(read().facts[0]!.recordId).toBe(first.facts[0]!.recordId);
		await expect(check(original.userId)).rejects.toThrow("memory_stale");
		await expect(
			h.store.write((db) =>
				agent.save(
					db,
					agent.view(db, "c1", {}),
					original.userId,
					claim,
					"teach",
				),
			),
		).rejects.toThrow("memory_stale");
		await h.conversation.retract({ messageId: original.userId });
		expect(read().facts).toHaveLength(1);
		await h.conversation.correct({ messageId: later, text: "呼び名は未定" });
		expect(read().facts).toEqual([]);
		await h.conversation.retract({ messageId: later });
		expect(read().facts).toEqual([]);
		expect(h.memory.list()).toEqual([]);
	} finally {
		await h.close();
	}
});

test("a precise forget with memory off does not expose the alias to the model", async () => {
	const h = await setupMemory();
	try {
		const { agentFacts: agent } = h.memory;
		const id = await h.say("user", "ミナ");
		const read = () => h.store.read((db) => agent.view(db, "c1", {}));
		await h.store.write((db) =>
			agent.save(
				db,
				agent.view(db, "c1", {}),
				id,
				{ quote: "ミナ", alias: "ミナ" },
				"remember",
			),
		);
		expect(read().facts).toHaveLength(1);
		await h.memory.setEnabled(false);
		const hidden = read();
		expect(hidden.facts).toHaveLength(0);
		expect(hidden.versions).toEqual({});
		await expect(
			h.store.write((db) => agent.forget(db, hidden, "s1")),
		).rejects.toThrow("agent_ref_required");
		await h.store.write((db) => agent.forget(db, hidden, "alias"));
		await h.memory.setEnabled(true);
		expect(read().facts).toHaveLength(0);
	} finally {
		await h.close();
	}
});

test("forgetting a source hides the whole revision chain and dependent answers after a restart and a second journal replay", async () => {
	const h = await setupMemory();
	try {
		const { agentFacts: agent } = h.memory;
		const pref = await h.seed("ニットが好き", "test.preference");
		const first = await h.exchange("愛称はミナ", null);
		const second = await h.exchange("ユキに直して", null);
		const another = await h.exchange("あなたの愛称は？", "ユキです", "c2");
		const write = async (id: string, alias: string) => {
			await h.store.write((db) =>
				agent.save(
					db,
					agent.view(db, "c1", {}),
					id,
					{ quote: alias, alias },
					"teach",
				),
			);
			return h.store.read((db) => agent.view(db, "c1", {})).facts[0]!;
		};
		const a = await write(first.userId, "ミナ");
		const b = await write(second.userId, "ユキ");
		expect(a.recordId).toBe(b.recordId);
		expect(a.source).not.toBe(b.source);
		await h.store.write((db) =>
			agent.recordUse(db, another.answerId!, [b.source]),
		);
		const former = join(h.dir, "earlier.sqlite3");
		await h.store.write((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
		copyFileSync(join(h.dir, "db.sqlite3"), former);
		const result = await h.memory.forget({
			conversationId: "c1",
			messageIds: [second.userId],
			itemIds: [],
		});
		expect(result.completed).toBe(true);
		expect(result.blockedMessageIds).toContain(first.userId);
		expect(result.blockedMessageIds).toContain(another.answerId!);
		expect(result.blockedMessageIds).not.toContain(another.userId);
		const store = openStore(former, memoryTestMigrations);
		try {
			const conversation = createConversationService(store);
			const memory = createMemoryService(
				store,
				conversation,
				createContinuityService(() => h.time.now),
				{ journalPath: join(h.dir, "journal.jsonl"), clock: () => h.time.now },
			);
			expect(memory.status().healthy).toBe(false);
			for (let n = 0; n < 2; n++) {
				expect((await memory.recover()).healthy).toBe(true);
				expect(
					store.read((db) => memory.agentFacts.view(db, "c1", {})).facts,
				).toEqual([]);
				expect(
					store.read((db) =>
						memory.referenceInputs.isRecordForgottenInTransaction(
							db,
							a.recordId,
						),
					),
				).toBe(true);
				expect(
					store.read((db) =>
						memory.isBlockedInTransaction(db, another.answerId!),
					),
				).toBe(true);
				expect(memory.list().map((item) => item.id)).toEqual([pref.id]);
			}
			await expect(
				store.write((db) =>
					memory.agentFacts.save(
						db,
						memory.agentFacts.view(db, "c1", {}),
						second.userId,
						{ quote: "ユキ", alias: "ユキ" },
						"teach",
					),
				),
			).rejects.toThrow("invalid_source");
		} finally {
			await store.close();
		}
	} finally {
		await h.close();
	}
});
