import { expect, test } from "bun:test";
import { openStore } from "../../../infrastructure/sqlite";
import { createQueue, migrations as queueMigrations } from "../../queue";
import { createMarkdown, migrations, normalizeNoteQuery } from "..";
import { fixture } from "./workspace.fixture";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import type { NoteProvenance } from "../repository/note-search";

const access = {
	principal: "owner",
	scopeKey: "profile",
	conversationId: "one",
	libraryBinding: null,
};
const provenance = (
	noteId: string,
	input: Partial<NoteProvenance> = {},
): NoteProvenance => ({
	documentId: crypto.randomUUID(),
	noteId,
	conversationId: "one",
	principal: "owner",
	scopeKey: "profile",
	ticketId: "ticket-" + noteId,
	toolchainRevisionId: "toolchain:web.note@1",
	at: 100,
	summary: "保存形式を比較。",
	sources: ["prompt", "memory:item"],
	...input,
});
const tail = "出典 [原資料](https://example.com/original)";

function freeze(
	service: ReturnType<typeof createMarkdown>,
	db: Database,
	note: NoteProvenance,
	markdown: string,
) {
	service.generated.startInTransaction(db, {
		id: note.documentId,
		ownerRef: `agency-note:${note.conversationId}:${note.noteId}`,
		sourceRunId: `agency-note:${note.noteId}`,
		conversationId: note.conversationId,
		namespace: "eumenes",
		path: `notes/${note.documentId}.md`,
		title: "調査報告",
		markdown,
	});
}

test("note search ranks full-text hits before short-only hits, freezes the original and purges by input", async () => {
	const { store, service } = fixture();
	service.generated.configureOwner("agency-note", {
		validInTransaction: () => true,
		writeLocal: async () => "local",
		hasLocal: () => false,
		forgetLocal: () => {},
	});
	const original = provenance("original");
	const shortOnly = provenance("short", { at: 200, sources: [] });
	const differentOwner = provenance("private", {
		principal: "different",
		at: 500,
	});
	const otherConversation = provenance("other", {
		conversationId: "two",
		at: 500,
	});
	const text = `# 調査報告\r\n${"比較対象。\n".repeat(2_000)}音声再接続はＷｅｂＳｏｃｋｅｔを使う。\n${tail}`;
	await store.write((db) => {
		for (const [note, markdown] of [
			[original, text],
			[shortOnly, "音声の話。"],
			[differentOwner, "音声再接続。"],
			[otherConversation, "音声再接続。"],
		] as const) {
			freeze(service, db, note, markdown);
			expect(service.noteSearch.registerInTransaction(db, note)).toBe(true);
			expect(service.noteSearch.registerInTransaction(db, note)).toBe(true);
		}
	});
	const find = (query: string) =>
		store.readSnapshot((db) => [
			...service.noteSearch.matchesInTransaction(
				db,
				access,
				normalizeNoteQuery(query),
			),
		]);
	expect(find("ＷＥＢｓｏｃｋｅｔ").map((note) => note.noteId)).toEqual([
		"original",
	]);
	expect(find("  再接続　音声  ").map((note) => note.noteId)).toEqual([
		"original",
		"short",
	]);
	expect(find("声").map((note) => note.noteId)).toEqual(["short", "original"]);
	expect(find("出典")[0]?.markdown).toBe(text);
	expect(find('"claim"')).toEqual([]);
	await store.write((db) => {
		const notes = service.noteSearch.dependentsInTransaction(db, [
			"memory:item",
		]);
		expect(notes.toSorted()).toEqual(
			[
				original.documentId,
				differentOwner.documentId,
				otherConversation.documentId,
			].toSorted(),
		);
		for (const id of notes) {
			service.noteSearch.removeInTransaction(db, id);
			service.generated.cancelInTransaction(db, id, true);
		}
	});
	expect(find("再接続")).toEqual([]);
	expect(find("音声").map((note) => note.noteId)).toEqual(["short"]);
});

test("a pre-index database recovers only proven originals and retries the interrupted index write", async () => {
	const h = fixture();
	const dir = mkdtempSync(join(tmpdir(), "eumenes-note-upgrade-"));
	const file = join(dir, "legacy.sqlite");
	const old = openStore(file, [
		...queueMigrations,
		...migrations.filter(
			(revision) => revision.id !== "markdown/0008-note-search",
		),
	]);
	const q = createQueue(old);
	const service = createMarkdown({ store: old, queue: q, archive: h.archive });
	service.generated.configureOwner("agency-note", {
		validInTransaction: () => true,
		writeLocal: async () => "local",
		hasLocal: () => false,
		forgetLocal: () => {},
	});
	const proven = provenance("proven");
	const originalOnly = provenance("original-only");
	const stale = provenance("stale");
	await old.write((db) => {
		for (const note of [proven, originalOnly, stale])
			freeze(service, db, note, "学習方式の調査記録");
	});
	await q.close();
	await old.close();
	const store = openStore(file, [...queueMigrations, ...migrations]);
	const queue = createQueue(store);
	const { noteSearch } = createMarkdown({ store, queue, archive: h.archive });
	try {
		const coverage = () =>
			store.read((db) => noteSearch.coverageInTransaction(db, "one"));
		const find = () =>
			store.read((db) => [
				...noteSearch.matchesInTransaction(db, access, "学習方式"),
			]);
		expect(coverage()).toEqual({ pending: 3, unverified: 0 });
		await store.write((db) =>
			db.exec(`
			CREATE TRIGGER interrupt_index BEFORE UPDATE OF indexed ON markdown_note_search
			BEGIN SELECT raise(ABORT,'fixture_interrupt'); END;
		`),
		);
		expect(
			await noteSearch.recover((_db, id) =>
				id === proven.documentId
					? proven
					: id === stale.documentId
						? "inputs_stale"
						: "adoption_unverified",
			),
		).toMatchObject({ migrated: 1 });
		expect(coverage()).toEqual({ pending: 1, unverified: 1 });
		expect(find()).toEqual([]);
		await store.write((db) => db.exec("DROP TRIGGER interrupt_index"));
		expect(
			await noteSearch.recover(() => {
				throw new Error("already assessed");
			}),
		).toEqual({
			migrated: 0,
			skipped: [
				{ reason: "adoption_unverified", count: 1 },
				{ reason: "inputs_stale", count: 1 },
			],
		});
		expect(coverage()).toEqual({ pending: 0, unverified: 1 });
		expect(find().map((note) => note.noteId)).toEqual(["proven"]);
	} finally {
		await queue.close();
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
