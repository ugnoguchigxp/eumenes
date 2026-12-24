import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import sharp from "sharp";
import { sha256Hex } from "../../../infrastructure/digest";
import { join } from "node:path";
import { copyFileSync } from "node:fs";
import { openStore } from "../../../infrastructure/sqlite";
import {
	createConversationService,
	migrations as conversationMigrations,
} from "../../conversation";
import { createContinuityService } from "../../continuity";
import { createMemoryService } from "..";
import {
	agentFactsMigration,
	agentFormsMigration,
	factRows,
	writeFact,
} from "../repository/agent-facts";
import { memoryTestMigrations, setupMemory } from "./memory.fixture";

test("upgrade retains picture-only evidence without inventing a visual sample", () => {
	const db = new Database(":memory:");
	try {
		db.exec(agentFactsMigration);
		db.exec(
			"INSERT INTO memory_agent_facts(owner,slot,picture,record_id,revision,generation) VALUES ('owner','slot','image','id','v','g')",
		);
		db.exec(agentFormsMigration);
		expect(factRows(db, "owner", ["image"], true)[0]).toMatchObject({
			picture: "image",
			sample: 0,
			form_key: "",
			revision: "v",
			generation: "g",
		});
		expect(factRows(db, "owner", ["other"], true)).toHaveLength(0);
	} finally {
		db.close();
	}
});

test("text-only clues need the user's words and the right source; late and cross-form changes cannot overwrite them", async () => {
	const h = await setupMemory();
	try {
		const a = h.memory.agentFacts;
		const read = () => h.store.read((db) => a.view(db, "c1", {}));
		const form = "夜のフクロウ",
			traits = "眉に白い三日月",
			quote = form + "のあなたは" + traits + "がある";
		const id = await h.say("user", quote);
		const write = (args: Record<string, unknown>) =>
			h.store.write((db) =>
				a.save(db, read(), id, { form, traits, quote, ...args }, "teach"),
			);
		await expect(write({ traits: "答えにしかない色" })).rejects.toThrow(
			"invalid_observation",
		);
		await expect(write({ form: "別の姿" })).rejects.toThrow("invalid_form");
		await write({});
		const before = read();
		expect(before.facts[0]).toMatchObject({ form, traits });
		const corrected = "眉に青い三日月",
			correction = await h.say("user", "正しくは" + corrected);
		await h.store.write((db) =>
			a.save(
				db,
				before,
				correction,
				{ agentRef: before.facts[0]!.ref, quote: corrected, traits: corrected },
				"correct",
			),
		);
		expect(h.store.read((db) => a.current(db, before))).toBe(false);
		expect(read().facts[0]?.traits).toBe(corrected);
		await expect(
			h.store.write((db) =>
				a.forget(db, before, undefined, undefined, undefined, form, true),
			),
		).rejects.toThrow("memory_stale");
		await expect(write({})).rejects.toThrow("memory_stale");
		await h.conversation.retract({ messageId: correction });
		expect(read().facts).toEqual([]);
	} finally {
		await h.close();
	}
});

test("forgetting a whole form while memory is off survives journal replay and keeps the other form and user", async () => {
	const h = await setupMemory();
	try {
		const a = h.memory.agentFacts;
		const preference = await h.seed("コートが好き", "pref.coat");
		const remember = async (form: string, traits: string, alias: string) => {
			const quote = form + "の姿は" + traits + "。愛称は" + alias;
			const id = await h.say("user", quote);
			await h.store.write((db) => {
				a.save(
					db,
					a.view(db, "c1", {}),
					id,
					{ form, traits, quote },
					"remember",
				);
				a.save(
					db,
					a.view(db, "c1", {}),
					id,
					{ form, alias, quote },
					"remember",
				);
			});
		};
		await remember("飛行船", "両側にひれ", "シロ");
		await remember("時計", "青い短針", "アオ");
		expect(h.store.read((db) => a.view(db, "c2", {}).facts)).toHaveLength(4);
		const former = join(h.dir, "prior-forms.sqlite3");
		await h.store.write((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
		copyFileSync(join(h.dir, "db.sqlite3"), former);
		await h.memory.setEnabled(false);
		const off = h.store.read((db) => a.view(db, "c2", {}, { all: true }));
		expect(off.facts).toHaveLength(0);
		await h.store.write((db) =>
			a.forget(db, off, undefined, undefined, undefined, "飛行船", true),
		);
		await h.memory.setEnabled(true);
		expect(
			h.store.read((db) => a.view(db, "c2", {}).facts.map((f) => f.form)),
		).toEqual(["時計", "時計"]);
		const store = openStore(former, memoryTestMigrations);
		try {
			const conversation = createConversationService(store);
			const memory = createMemoryService(
				store,
				conversation,
				createContinuityService(() => h.time.now),
				{ journalPath: join(h.dir, "journal.jsonl"), clock: () => h.time.now },
			);
			for (let i = 0; i < 2; i++) {
				expect((await memory.recover()).healthy).toBe(true);
				const records = store.read(
					(db) => memory.agentFacts.view(db, "c2", {}, { all: true }).facts,
				);
				expect(records.map((r) => r.form)).toEqual(["時計", "時計"]);
				expect(records.some((r) => r.alias === "アオ")).toBe(true);
				expect(memory.list().map((r) => r.id)).toEqual([preference.id]);
			}
		} finally {
			await store.close();
		}
	} finally {
		await h.close();
	}
});

test("a hidden alias requires an unambiguous form and a disabled view cannot delete after reactivation", async () => {
	const h = await setupMemory();
	try {
		const a = h.memory.agentFacts;
		const view = () => h.store.read((db) => a.view(db, "c1", {}));
		for (const form of ["AIメイドさん", "飛行船"]) {
			const quote = form + "の愛称はユキ";
			const id = await h.say("user", quote);
			await h.store.write((db) =>
				a.save(db, view(), id, { form, quote, alias: "ユキ" }, "remember"),
			);
		}
		await h.memory.setEnabled(false);
		const hidden = view();
		expect(hidden.facts).toHaveLength(0);
		await expect(
			h.store.write((db) => a.forget(db, hidden, "alias")),
		).rejects.toThrow("agent_ref_required");
		await h.store.write((db) =>
			a.forget(db, hidden, "alias", undefined, undefined, "飛行船"),
		);
		await h.memory.setEnabled(true);
		await expect(
			h.store.write((db) =>
				a.forget(
					db,
					hidden,
					undefined,
					undefined,
					undefined,
					"AIメイドさん",
					true,
				),
			),
		).rejects.toThrow("memory_stale");
		expect(view().facts.map((f) => f.form)).toEqual(["AIメイドさん"]);
	} finally {
		await h.close();
	}
});
test("a form forget cannot proceed using an old view after the user retracted part of the evidence", async () => {
	const h = await setupMemory();
	try {
		const a = h.memory.agentFacts;
		const view = () => h.store.read((db) => a.view(db, "c1", {}));
		const form = "時計",
			traits = "青い針",
			alias = "チク";
		const quote = form + "姿は" + traits;
		const id = await h.say("user", quote);
		await h.store.write((db) =>
			a.save(db, view(), id, { form, quote, traits }, "remember"),
		);
		const nick = await h.say("user", alias);
		await h.store.write((db) =>
			a.save(db, view(), nick, { form, quote: alias, alias }, "remember"),
		);
		const old = view();
		await h.conversation.retract({ messageId: nick });
		await expect(
			h.store.write((db) =>
				a.forget(db, old, undefined, undefined, undefined, form, true),
			),
		).rejects.toThrow("memory_stale");
		expect(view().facts[0]?.traits).toBe(traits);
	} finally {
		await h.close();
	}
});

test("legacy picture-only records can acquire grounded clues without silently turning an old denial into an affirmation", async () => {
	const h = await setupMemory({
		extraMigrations: [
			conversationMigrations.find(
				(m) => m.id === "conversation/0006-attachments",
			)!.sql,
		],
	});
	try {
		const a = h.memory.agentFacts;
		const bytes = await sharp({
			create: { width: 4, height: 4, channels: 3, background: "red" },
		})
			.png()
			.toBuffer();
		const image = await h.conversation.uploadAttachment(
			"c1",
			crypto.randomUUID(),
			new File([bytes], "old.png", { type: "image/png" }),
		);
		const id = "old-image";
		await h.conversation.append({
			id,
			role: "user",
			conversationId: "c1",
			text: "左があなた、右は別人",
			runId: "old",
			createdAt: h.time.now,
			attachments: [image],
		});
		const read = () => h.store.read((db) => a.view(db, "c1", { "": id }));
		const snapshot = read();
		await h.store.write((db) => {
			for (const [person, description] of [
				["左", "左はあなたを描いた姿"],
				["右", "右はあなたではない"],
			] as const) {
				const record = h.memory.referenceInputs.captureRecordInTransaction(db, {
					origin: {
						namespace: "conversation",
						kind: "agent-fact",
						id: crypto.randomUUID(),
					},
					mediaType: "application/json",
					content: JSON.stringify({ person, description }),
				});
				const proof = {
					id,
					revision: snapshot.images.i1!.revision,
					start: 0,
					end: 0,
					attachment: image.id,
				};
				writeFact(
					db,
					snapshot.owner,
					sha256Hex(JSON.stringify([image.digest, person])),
					image.digest,
					record,
					[proof, { ...proof, attachment: "", end: 10 }],
					"",
					false,
				);
			}
		});
		expect(h.store.read((db) => a.view(db, "c2", {}).facts)).toEqual([]);
		const form = "森の鳥",
			traits = "目の下に三つの点";
		const quote = form + "のあなたには" + traits;
		const newer = await h.say("user", quote);
		const add = (person: string) =>
			h.store.write((db) =>
				a.save(
					db,
					read(),
					newer,
					{ quote, image: "i1", person, form, traits },
					"remember",
				),
			);
		await expect(add("右")).rejects.toThrow("correction_required");
		const oldId = read().facts.find((f) => f.person === "左")!.recordId;
		await add("左");
		const current = h.store.read((db) => a.view(db, "c2", {}).facts);
		expect(current).toHaveLength(1);
		expect(current[0]).toMatchObject({
			form,
			traits,
			person: "左",
			recordId: oldId,
		});
		expect(read().facts.find((f) => f.person === "右")?.description).toBe(
			"右はあなたではない",
		);
	} finally {
		await h.close();
	}
});
