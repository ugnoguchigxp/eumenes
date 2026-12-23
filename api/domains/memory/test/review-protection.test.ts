import { expect, test } from "bun:test";
import {
	copyFileSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { createContinuityService } from "../../continuity";
import { createConversationService } from "../../conversation";
import { createMemoryService } from "../service";
import { createMemoryReview } from "../service/review";
import { reviewJournalPathOf } from "../service/review-protection";
import {
	memoryReviewMigration,
	reviewProtectionMigration,
} from "../repository/review";
import { memoryTestMigrations, saveItem } from "./memory.fixture";

const answer = {
	left: "L1",
	right: "R1",
	bounds: "same",
	period: "same",
	conditions: "same",
	relation: "equivalent",
} as const;
const query = {
	text: "",
	limit: 16,
	shown: new Set<string>(),
	omitShown: false,
	minScore: 0,
};

function open(dbPath: string, journalPath: string) {
	const store = openStore(dbPath, [
		...memoryTestMigrations,
		memoryReviewMigration.sql,
		reviewProtectionMigration.sql,
	]);
	const conversation = createConversationService(store);
	const continuity = createContinuityService();
	const memory = createMemoryService(store, conversation, continuity, {
		journalPath,
		reviewJournalPath: reviewJournalPathOf(journalPath),
	});
	const review = createMemoryReview({
		memory,
		conversation,
		continuity,
		now: Date.now,
		route: () => "fixture",
	});
	memory.review.attach(review);
	return { store, conversation, memory, review };
}

async function save(
	host: ReturnType<typeof open>,
	semanticKey: string,
	text: string,
	conversationId = "review-source",
) {
	const messageId = crypto.randomUUID();
	await host.conversation.append({
		id: messageId,
		conversationId,
		role: "user",
		text,
		createdAt: new Date().toISOString(),
		runId: null,
	});
	return saveItem(host.store, host.memory, {
		messageId,
		conversationId,
		semanticKey,
		text,
		kind: "preference",
	});
}

test("restore before the first display replays protection and the owner's later release in order", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-review-restore-"));
	const dbPath = join(dir, "source.db");
	const backupPath = join(dir, "snapshot.db");
	const journalPath = join(dir, "forget.jsonl");
	let host = open(dbPath, journalPath);
	try {
		expect(await host.memory.recover()).toMatchObject({ healthy: true });
		const a = await save(
			host,
			"report.conclusion",
			"普段の報告は最初に結論を伝える",
		);
		const b = await save(
			host,
			"report.point",
			"いつもの報告は結論から話す",
			"another-conversation",
		);
		await host.store.write((db) => {
			host.review.sync(db);
			const work = host.review.pending(db);
			expect(work).toHaveLength(1);
			expect(new Set([work[0]!.lhs, work[0]!.rhs])).toEqual(
				new Set(["review-source", "another-conversation"]),
			);
			const p = host.review.prepare(db, work[0]!.key)!;
			expect(host.review.adopt(db, p.ticket, answer, "fixture")).toBe(
				"applied",
			);
		});
		await host.store.maintenance!((db) =>
			db.query("VACUUM INTO ?").run(backupPath),
		);
		await host.store.close();
		host = open(dbPath, journalPath);
		expect(await host.memory.recover()).toMatchObject({ healthy: true });
		expect(host.store.read(host.review.list)).toHaveLength(1);
		await host.store.write((db) => {
			const shown = host.memory.review.selectInTransaction(db, {
				surface: "profile",
				ordered: [a, b],
				fits: () => true,
			})!;
			expect(shown.ids).toEqual([a.id]);
			expect(shown.sources.get(a.id)?.map(({ source }) => source.id)).toEqual([
				...a.sourceMessageIds,
				...b.sourceMessageIds,
			]);
			host.memory.review.recordInTransaction(db, shown.displays);
		});

		await host.store.write((db) => {
			expect(
				host.memory.excludeForForgetInTransaction(db, {
					conversationId: "review-source",
					sourceRunId: "forget",
					targets: [{ itemId: a.id, revision: a.revision }],
				}).status,
			).toBe("applied");
		});
		expect(host.memory.recall(query)?.items).toEqual([]);
		expect(host.memory.review.holds()).toEqual([
			{ id: b.id, revision: b.revision },
		]);
		await host.memory.forget({
			conversationId: "review-source",
			itemIds: [a.id],
			messageIds: [],
		});

		const restoredPath = join(dir, "restored.db");
		copyFileSync(backupPath, restoredPath);
		const restored = open(restoredPath, journalPath);
		try {
			expect(restored.memory.recall(query)).toBeNull();
			expect(await restored.memory.recover()).toMatchObject({ healthy: true });
			expect(restored.store.read(restored.review.list)).toEqual([]);
			expect(restored.memory.recall(query)?.items).toEqual([]);
			expect(restored.memory.review.holds()).toEqual([
				{ id: b.id, revision: b.revision },
			]);
		} finally {
			await restored.store.close();
		}
		await expect(
			host.memory.review.retain({ id: b.id, revision: b.revision + 1 }),
		).rejects.toThrow("memory_review_hold_changed");
		await host.memory.review.retain({ id: b.id, revision: b.revision });
		expect(host.memory.recall(query)?.items.map(({ id }) => id)).toEqual([
			b.id,
		]);
		await host.store.close();
		const releasedPath = join(dir, "released.db");
		copyFileSync(backupPath, releasedPath);
		host = open(releasedPath, journalPath);
		expect(await host.memory.recover()).toMatchObject({ healthy: true });
		expect(host.memory.review.holds()).toEqual([]);
		expect(host.memory.recall(query)?.items.map(({ id }) => id)).toEqual([
			b.id,
		]);
		const file = reviewJournalPathOf(journalPath);
		const entries = readFileSync(file, "utf8").trim().split("\n");
		expect(entries.map((line) => JSON.parse(line).change.op)).toEqual([
			"hold",
			"retain",
		]);
		expect(entries.join("")).not.toContain(b.text);

		writeFileSync(file, `${entries[0]}\n`);
		expect(await host.memory.recover()).toMatchObject({
			healthy: false,
			reason: "review_journal_inconsistent",
		});
		expect(host.memory.recall(query)).toBeNull();
	} finally {
		await host.store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("withdrawing the selected representative holds its peer in recall and in captured inputs", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-review-withdraw-"));
	const host = open(join(dir, "db.sqlite3"), join(dir, "forget.jsonl"));
	try {
		await host.memory.recover();
		const conversationId = "review-source";
		const text = "普段の報告は最初に結論を伝える";
		const messageId = crypto.randomUUID();
		await host.conversation.append({
			id: messageId,
			conversationId,
			role: "user",
			text,
			createdAt: new Date().toISOString(),
			runId: null,
		});
		const remembered = await host.store.write((db) =>
			host.memory.rememberExplicitInTransaction(db, {
				conversationId,
				sourceRunId: "remember",
				messageId,
				kind: "preference",
				subject: "self",
				polarity: "affirmed",
				semanticKey: "report.conclusion",
				text,
				quote: text,
			}),
		);
		if (remembered.status !== "applied" || !remembered.requestId)
			throw Error("fixture_remember_failed");
		const peer = await save(host, "report.order", "いつもの報告は結論から話す");
		const input = await host.store.write((db) => {
			host.review.sync(db);
			const work = host.review.pending(db);
			expect(work).toHaveLength(1);
			const p = host.review.prepare(db, work[0]!.key)!;
			expect(host.review.adopt(db, p.ticket, answer, "fixture")).toBe(
				"applied",
			);
			const result = host.memory.review.selectInTransaction(db, {
				surface: "profile",
				fits: () => true,
				ordered: [
					{ id: remembered.itemId, revision: remembered.revision },
					peer,
				],
			})!;
			expect(result.ids).toEqual([remembered.itemId]);
			host.memory.review.recordInTransaction(db, result.displays);
			return host.memory.referenceInputs.captureInTransaction(db, {
				itemIds: [peer.id],
			});
		});
		expect(input.complete).toBe(true);
		expect(
			await host.store.write((db) =>
				host.memory.withdrawExplicitInTransaction(db, {
					conversationId,
					sourceRunId: "withdraw",
					target: { requestId: remembered.requestId! },
				}),
			),
		).toMatchObject({ status: "applied", retractedItemId: remembered.itemId });
		expect(host.memory.recall(query)?.items).toEqual([]);
		expect(
			host.store.read((db) =>
				host.memory.referenceInputs.staleInTransaction(db, input.sources),
			),
		).not.toEqual([]);
		expect(host.memory.review.holds()).toEqual([
			{ id: peer.id, revision: peer.revision },
		]);
	} finally {
		await host.store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
