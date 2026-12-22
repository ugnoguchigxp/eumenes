import { expect, test } from "bun:test";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import {
	openDialogueStore,
	removeDialogueStore,
	dialogueMigrationList,
} from "./store.fixture";
import {
	ackReport,
	commitReportInTransaction,
	reportedResultsInTransaction,
	reportMessageInTransaction,
	reportStatus,
} from "../repository/reports";
const origin = {
	conversationId: "origin",
	scope: "scope",
	ref: { requestId: "a3", resultRef: "note:n7", resultRevision: "5" },
};
test("a rolled back report is still owed, a committed one reuses its message id across restarts", async () => {
	const f = openDialogueStore("report-");
	let store = f.store;
	const dest = crypto.randomUUID();
	const receipt = {
		messageId: "m",
		destination: dest,
		event: "displayed" as const,
		seq: 1,
		position: 0,
	};
	try {
		await expect(
			store.write((db) => {
				commitReportInTransaction(db, origin, "lost");
				throw Error("rollback");
			}),
		).rejects.toThrow("rollback");
		expect(
			store.read((db) => reportMessageInTransaction(db, origin)),
		).toBeUndefined();
		await store.write((db) => {
			expect(commitReportInTransaction(db, origin, "m")).toBe("m");
			expect(ackReport(db, "another", receipt)).toBeNull();
		});
		await store.close();
		store = openStore(join(f.dir, "db.sqlite3"), dialogueMigrationList());
		await store.write((db) => {
			expect(commitReportInTransaction(db, origin, "new-message")).toBe("m");
			expect(reportStatus(db, "origin", "m", dest)).toMatchObject({
				displayed: false,
				audio: "unconfirmed",
			});
			expect(ackReport(db, "origin", receipt)).toMatchObject({
				displayed: true,
			});
			expect(
				ackReport(db, "origin", {
					...receipt,
					event: "interrupted",
					position: 2,
					seq: 3,
				}),
			).toMatchObject({ displayed: true, audio: "interrupted", position: 2 });
			expect(
				ackReport(db, "origin", {
					...receipt,
					event: "ended",
					seq: 2,
					position: 7,
				}),
			).toMatchObject({ seq: 3, audio: "interrupted" });
		});
		await store.close();
		store = openStore(join(f.dir, "db.sqlite3"), dialogueMigrationList());
		await store.write((db) => {
			expect(reportStatus(db, "origin", "m", dest)).toMatchObject({
				displayed: true,
				audio: "interrupted",
				position: 2,
			});
			expect(
				reportStatus(db, "origin", "m", crypto.randomUUID()),
			).toMatchObject({ displayed: false, audio: "unconfirmed" });
			expect(
				ackReport(db, "origin", {
					...receipt,
					event: "ended",
					seq: 4,
					position: 4,
				}),
			).toMatchObject({ audio: "ended" });
			expect(
				ackReport(db, "origin", { ...receipt, event: "interrupted", seq: 5 }),
			).toMatchObject({ audio: "ended", position: 4 });
		});
	} finally {
		await store.close();
		removeDialogueStore(f.dir);
	}
});

test("the report lookup returns the saved versions of selected results in one scope", async () => {
	const f = openDialogueStore("report-results-");
	const { conversationId, scope, ref } = origin;
	try {
		await f.store.write((db) => {
			commitReportInTransaction(db, origin, "first");
			commitReportInTransaction(
				db,
				{ ...origin, ref: { ...ref, requestId: "a4" } },
				"again",
			);
			commitReportInTransaction(
				db,
				{ ...origin, ref: { ...ref, resultRevision: "6" } },
				"updated",
			);
			commitReportInTransaction(
				db,
				{ ...origin, ref: { ...ref, resultRef: "note:n8" } },
				"other-note",
			);
			commitReportInTransaction(
				db,
				{ ...origin, scope: "other", ref: { ...ref, resultRevision: "7" } },
				"other-scope",
			);
			commitReportInTransaction(
				db,
				{
					...origin,
					conversationId: "other",
					ref: { ...ref, resultRevision: "8" },
				},
				"other-conversation",
			);
		});
		const results = f.store.read((db) =>
			reportedResultsInTransaction(db, conversationId, scope, [ref.resultRef]),
		);
		expect(results.map((r) => r.resultRevision).sort()).toEqual(["5", "6"]);
	} finally {
		await f.store.close();
		removeDialogueStore(f.dir);
	}
});
