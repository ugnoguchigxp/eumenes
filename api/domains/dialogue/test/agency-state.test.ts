import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
	agencyMigration,
	agencyActionsMigration,
	dispatchClockMigration,
	agencyNotesMigration,
	agencyRefusalsMigration,
	agencyRecord,
	claimAgencyDispatch,
	saveAgency,
	agencyRecords,
	agencyEpoch,
	revokeAgency,
	insertAgencyWork,
	autonomousResearchSource,
	autonomousActionSource,
	legacyAgencyPresenceMigration,
	agencyPresenceMigration,
	dropLegacyPresenceMigration,
	agencyFeed,
	agencyLastSign,
	saveAgencyFeed,
	saveAgencyLastSign,
} from "../repository/agency";
import { discoveryMigration } from "../repository/discovery";
import { developmentMigration } from "../repository/development";
import { createAgencyStatePort } from "../service/agency-state";
function fixture() {
	const db = new Database(":memory:");
	db.exec(agencyMigration);
	db.exec(dispatchClockMigration);
	db.exec(agencyActionsMigration);
	db.exec(agencyNotesMigration.sql);
	db.exec(agencyRefusalsMigration.sql);
	db.exec(discoveryMigration.sql);
	db.exec(developmentMigration.sql);
	const record = {
		conversationId: "c",
		epoch: 0,
		scope: "s",
		snapshot: {
			state: {
				revision: 1,
				intents: [{ id: "i1", state: "adopted", workRef: "a1" }],
			},
		},
		idle: null,
		settingsDigest: "settings",
		sourceRefs: ["u1", "memory:m1"],
	};
	saveAgency(db, record, 1);
	return { db, record };
}
test("forget fences late checkpoints and removes their saved bodies", () => {
	const { db, record } = fixture();
	try {
		const p = createAgencyStatePort({ now: () => 2 });
		const forget = () =>
			p.forgetInTransaction(db, { messageIds: [], itemIds: ["m1"] });
		expect(forget).toThrow("discovery_writer_required");
		expect(agencyRecords(db)).toHaveLength(1);
		expect(db.transaction(forget).immediate()).toEqual(["c"]);
		expect(agencyEpoch(db, "c")).toBe(1);
		expect(saveAgency(db, record, 3)).toBe(false);
		expect(agencyRecords(db)).toEqual([]);
	} finally {
		db.close();
	}
});
test("only an actual current autonomous work authorizes research and expiry revokes it", () => {
	const { db } = fixture();
	try {
		expect(autonomousResearchSource(db, "made-up", 1)).toBeNull();
		insertAgencyWork(db, {
			root_id: "root",
			conversation_id: "c",
			epoch: 0,
			ticket_id: "a1",
			intent_id: "i1",
			candidate_id: "c1",
			question: "問い",
			toolchain_revision_id: "toolchain:x@1",
			deadline: 10,
			source_refs_json: '["u1"]',
		});
		expect(autonomousResearchSource(db, "root", 2)).toMatchObject({
			origin: "autonomous",
			request: "問い",
		});
		expect(autonomousResearchSource(db, "root", 2)).not.toHaveProperty(
			"messageId",
		);
		expect(autonomousActionSource(db, "root", 2)).toBeNull();
		expect(autonomousResearchSource(db, "root", 10)).toBeNull();
		revokeAgency(db, "c");
		expect(autonomousResearchSource(db, "root", 3)).toBeNull();
	} finally {
		db.close();
	}
});

test("a worker failure at ready_for_answer returns failure instead of waiting for a nonexistent report", () => {
	const { db } = fixture();
	try {
		insertAgencyWork(db, {
			root_id: "failed-root",
			conversation_id: "c",
			epoch: 0,
			ticket_id: "a1",
			intent_id: "i1",
			candidate_id: "c1",
			question: "問い",
			toolchain_revision_id: "toolchain:x@1",
			deadline: 10,
			source_refs_json: '["u1"]',
		});
		db.query(
			"UPDATE dialogue_agency_work SET task_id='task' WHERE root_id='failed-root'",
		).run();
		const agents = {
			getInTransaction: () => ({
				status: "ready_for_answer",
				errorCode: "permission_revoked",
			}),
			reportInTransaction: () => null,
			prepareAnswerInTransaction: () => ({}),
			completeAnswerInTransaction: () => {},
		} as unknown as import("../../agent-runtime").AgentRuntime;
		const p = createAgencyStatePort({ agents, now: () => 2 });
		expect(p.resultsInTransaction(db)).toMatchObject([
			{ status: "failed", workStatus: "failed", summary: "permission_revoked" },
		]);
		p.returnedInTransaction(db, "failed-root");
		expect(p.resultsInTransaction(db)).toHaveLength(0);
	} finally {
		db.close();
	}
});

test("evidence invalidated before adoption is rejected and the pending answer ends", () => {
	const { db } = fixture();
	let failed = 0;
	let completed = 0;
	try {
		insertAgencyWork(db, {
			root_id: "invalidated-root",
			conversation_id: "c",
			epoch: 0,
			ticket_id: "a1",
			intent_id: "i1",
			candidate_id: "c1",
			question: "問い",
			toolchain_revision_id: "toolchain:x@1",
			deadline: 10,
			source_refs_json: '["u1"]',
		});
		db.query(
			"UPDATE dialogue_agency_work SET task_id='task' WHERE root_id='invalidated-root'",
		).run();
		const agents = {
			getInTransaction: () => ({ status: "ready_for_answer", errorCode: null }),
			reportInTransaction: () => ({
				coverage: "complete",
				summary: "失効した結果",
			}),
			prepareAnswerInTransaction: () => {
				throw new Error("evidence_invalidated");
			},
			completeAnswerInTransaction: () => {
				completed++;
			},
			failAnswerInTransaction: () => {
				failed++;
			},
		} as unknown as import("../../agent-runtime").AgentRuntime;
		const p = createAgencyStatePort({ agents, now: () => 2 });
		expect(p.resultsInTransaction(db)).toMatchObject([
			{
				status: "failed",
				workStatus: "failed",
				summary: "agency_result_invalidated",
			},
		]);
		expect(p.returnedInTransaction(db, "invalidated-root")).toBe(false);
		expect(failed).toBe(1);
		expect(completed).toBe(0);
		expect(p.resultsInTransaction(db)).toEqual([]);
	} finally {
		db.close();
	}
});

test("actual dispatch time is atomic with the effect and survives subsequent checkpoints", () => {
	const { db, record } = fixture();
	try {
		expect(() =>
			db.transaction(() => {
				expect(claimAgencyDispatch(db, "c", 0, 10, 60000)).toBe(true);
				throw new Error("write_failed");
			})(),
		).toThrow("write_failed");
		expect(claimAgencyDispatch(db, "c", 0, 12, 60000)).toBe(true);
		saveAgency(db, record, 100);
		expect(claimAgencyDispatch(db, "c", 0, 60011, 60000)).toBe(false);
		expect(claimAgencyDispatch(db, "c", 1, 60012, 60000)).toBe(false);
		expect(claimAgencyDispatch(db, "c", 0, 60012, 60000)).toBe(true);
	} finally {
		db.close();
	}
});

/**
 * An agenda checkpoint with `count` notes, each resting on the same long verified inputs (as a work's notes do), and
 * the refused research of `main` on 2026-12-04 (8, each resting on 130 stamped sources).
 */
function agenda(count: number, epoch = 0) {
	const inputs = Array.from(
		{ length: 85 },
		(_, i) =>
			`memory-input:${JSON.stringify({ kind: "message", id: `m${i}`, revision: "1", digest: "d".repeat(64), principal: "p", scope: "s", policy: "1" })}`,
	);
	return {
		conversationId: "main",
		epoch,
		scope: "agenda",
		snapshot: {
			kind: "agenda",
			version: 1,
			revision: 1,
			agent: { version: 1, at: 0, n: 0, items: [], quiet: {} },
			tickets: [],
			notes: Array.from({ length: count }, (_, i) => ({
				id: `n${i}`,
				title: `題 ${i}`,
				summary: `要約 ${i}`,
				markdown: `# 題 ${i}\n\n${"本文".repeat(1_000)}`,
				at: i,
				refs: [`u${i}`],
				ticketId: "t1",
				inputs,
			})),
			researchRefusals: Array.from({ length: 8 }, (_, i) => ({
				key: `k${i}`,
				code: "agency_research_failed",
				sources: [...inputs, ...inputs].slice(0, 130),
			})),
		},
		idle: null,
		settingsDigest: "settings",
		sourceRefs: ["u1"],
	};
}
const savedRow = (db: Database) =>
	db
		.query(
			"SELECT length(snapshot_json) AS size, snapshot_json AS json FROM dialogue_agency_state WHERE conversation_id='main'",
		)
		.get() as { size: number; json: string };

test("the notes' bodies and inputs are saved beside the checkpoint, which stays small, and come back whole", () => {
	const db = new Database(":memory:");
	db.exec(agencyMigration);
	db.exec(dispatchClockMigration);
	db.exec(agencyActionsMigration);
	db.exec(agencyNotesMigration.sql);
	db.exec(agencyRefusalsMigration.sql);
	try {
		const record = agenda(30);
		expect(saveAgency(db, record, 1)).toBe(true);
		expect(savedRow(db).size).toBeLessThanOrEqual(50_000);
		expect(savedRow(db).json).not.toContain("本文");
		expect(savedRow(db).json).not.toContain("memory-input:");
		expect(agencyRecord(db, "main")?.snapshot).toEqual(record.snapshot);
		expect(agencyRecords(db)[0]?.snapshot).toEqual(record.snapshot);
		// A note the list let go goes with its row.
		const fewer = agenda(29);
		fewer.snapshot.notes = record.snapshot.notes.slice(1);
		expect(saveAgency(db, fewer, 2)).toBe(true);
		expect(
			db.query("SELECT count(*) AS n FROM dialogue_agency_notes").get(),
		).toEqual({ n: 29 });
		// A save of another epoch touches neither the checkpoint nor the rows.
		expect(saveAgency(db, agenda(1, 5), 3)).toBe(false);
		expect(
			db.query("SELECT count(*) AS n FROM dialogue_agency_notes").get(),
		).toEqual({ n: 29 });
		// A refusal no longer held goes with its row.
		expect(
			db.query("SELECT count(*) AS n FROM dialogue_agency_refusals").get(),
		).toEqual({ n: 8 });
		fewer.snapshot.researchRefusals = record.snapshot.researchRefusals.slice(2);
		expect(saveAgency(db, fewer, 4)).toBe(true);
		expect(
			db.query("SELECT count(*) AS n FROM dialogue_agency_refusals").get(),
		).toEqual({ n: 6 });
		expect(agencyRecord(db, "main")?.snapshot).toEqual(fewer.snapshot);
		// A revoke takes the rows with the checkpoint.
		revokeAgency(db, "main");
		expect(
			db
				.query(
					"SELECT (SELECT count(*) FROM dialogue_agency_notes) + (SELECT count(*) FROM dialogue_agency_refusals) AS n",
				)
				.get(),
		).toEqual({ n: 0 });
		expect(agencyRecord(db, "main")).toBeNull();
	} finally {
		db.close();
	}
});

test("the migrations move the notes and the refusals' sources of a checkpoint saved whole into their rows", () => {
	const db = new Database(":memory:");
	db.exec(agencyMigration);
	db.exec(dispatchClockMigration);
	db.exec(agencyActionsMigration);
	try {
		const record = agenda(3);
		db.query(
			"INSERT INTO dialogue_agency_state(conversation_id,epoch,scope,snapshot_json,idle_json,settings_digest,source_refs_json,updated_at) VALUES('main',0,'agenda',?,'null','settings','[]',1)",
		).run(JSON.stringify(record.snapshot));
		db.exec(agencyNotesMigration.sql);
		db.exec(agencyRefusalsMigration.sql);
		expect(savedRow(db).json).not.toContain("本文");
		expect(savedRow(db).json).not.toContain("memory-input:");
		expect(agencyRecord(db, "main")?.snapshot).toEqual(record.snapshot);
	} finally {
		db.close();
	}
});

test("the presence upgrade carries the last sign without resetting the feed cursor or active conversation", () => {
	const db = new Database(":memory:");
	try {
		db.exec(agencyMigration);
		db.exec(legacyAgencyPresenceMigration.sql);
		saveAgencyFeed(db, 7, "main");
		db.query(
			"INSERT INTO dialogue_agency_presence(id,last_sign_at) VALUES(1,?)",
		).run(150);

		db.exec(agencyPresenceMigration.sql);

		expect(agencyLastSign(db)).toBe(150);
		expect(agencyFeed(db)).toEqual({ cursor: 7, activeId: "main" });
	} finally {
		db.close();
	}
});

test("the user's last sign is kept on the host's feed row, only ever later", () => {
	const db = new Database(":memory:");
	db.exec(agencyMigration);
	db.exec(legacyAgencyPresenceMigration.sql);
	db.exec(agencyPresenceMigration.sql);
	db.exec(dropLegacyPresenceMigration.sql);
	try {
		// No feed row and no reading position yet: nothing is kept.
		saveAgencyLastSign(db, 100, null);
		expect(agencyLastSign(db)).toBeNull();
		// Before the host's first save, the sign makes the row at the position its checkpoints stand at.
		saveAgencyLastSign(db, 120, { cursor: 5, activeId: "main" });
		expect(agencyLastSign(db)).toBe(120);
		expect(agencyFeed(db)).toEqual({ cursor: 5, activeId: "main" });
		saveAgencyFeed(db, 7, "main");
		saveAgencyLastSign(db, 200, { cursor: 3, activeId: null });
		saveAgencyLastSign(db, 150, null);
		expect(agencyLastSign(db)).toBe(200);
		// A sign leaves the reading position as it is.
		expect(agencyFeed(db)).toEqual({ cursor: 7, activeId: "main" });
		// The feed's own writes leave it.
		saveAgencyFeed(db, 9, "other");
		expect(agencyLastSign(db)).toBe(200);
	} finally {
		db.close();
	}
});
