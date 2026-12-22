import type { Database } from "bun:sqlite";
import type { ReportRef } from "eumenes-agency/agenda";
import type { Migration } from "../../../infrastructure/sqlite";
import type { ReportReceipt, ReportStatus } from "../contracts/report";

export const reportMigration: Migration = {
	id: "dialogue/0064-report-receipts",
	// The report tables are independent of the optional retired-model archive.
	after: ["dialogue/0062-curiosity"],
	sql: `CREATE TABLE dialogue_report_handoffs (
 conversation_id TEXT NOT NULL, scope TEXT NOT NULL, origin_id TEXT NOT NULL,
 PRIMARY KEY(conversation_id,scope,origin_id)
 ) WITHOUT ROWID;
 CREATE TABLE dialogue_report_messages (
 conversation_id TEXT NOT NULL, scope TEXT NOT NULL, request_id TEXT NOT NULL,
 result_ref TEXT NOT NULL,result_revision TEXT NOT NULL,message_id TEXT NOT NULL,
 PRIMARY KEY (conversation_id,scope,request_id,result_ref,result_revision)
 ) WITHOUT ROWID;
 CREATE INDEX dialogue_report_origin ON dialogue_report_messages (conversation_id,message_id);
 CREATE TABLE dialogue_report_delivery (
 conversation_id TEXT NOT NULL,message_id TEXT NOT NULL,destination TEXT NOT NULL,
 seq INTEGER NOT NULL, displayed INTEGER NOT NULL, audio TEXT NOT NULL, position INTEGER NOT NULL,
 PRIMARY KEY(conversation_id,message_id,destination)
 ) WITHOUT ROWID;`,
};
type ReportKey = { conversationId: string; scope: string; ref: ReportRef };

export function reportMessageInTransaction(
	db: Database,
	{ conversationId, scope, ref }: ReportKey,
) {
	return db
		.query<{ id: string }, string[]>(
			"SELECT message_id AS id FROM dialogue_report_messages WHERE conversation_id=? AND scope=? AND request_id=? AND result_ref=? AND result_revision=?",
		)
		.get(
			conversationId,
			scope,
			ref.requestId,
			ref.resultRef,
			ref.resultRevision,
		)?.id;
}

/** The caller appends or verifies the adopted assistant message on this same writer. */
export function commitReportInTransaction(
	db: Database,
	key: ReportKey,
	messageId: string,
) {
	if (!db.inTransaction || !messageId.trim())
		throw new Error("report_transaction_required");
	const existing = reportMessageInTransaction(db, key);
	if (existing) return existing;
	const { conversationId, scope, ref } = key;
	db.query("INSERT INTO dialogue_report_messages VALUES(?,?,?,?,?,?)").run(
		conversationId,
		scope,
		ref.requestId,
		ref.resultRef,
		ref.resultRevision,
		messageId,
	);
	return messageId;
}

export function reportsForMessage(
	db: Database,
	conversationId: string,
	messageId: string,
) {
	return db
		.query<ReportRef & { scope: string }, string[]>(
			"SELECT scope,request_id AS requestId,result_ref AS resultRef,result_revision AS resultRevision FROM dialogue_report_messages WHERE conversation_id=? AND message_id=?",
		)
		.all(conversationId, messageId);
}

export function reportedResultsInTransaction(
	db: Database,
	conversationId: string,
	scope: string,
	resultRefs: readonly string[],
) {
	if (!resultRefs.length) return [];
	return db
		.query<Pick<ReportRef, "resultRef" | "resultRevision">, string[]>(
			`SELECT DISTINCT result_ref AS resultRef, result_revision AS resultRevision
			 FROM dialogue_report_messages
			 WHERE conversation_id=? AND scope=?
			 AND result_ref IN (SELECT value FROM json_each(?))`,
		)
		.all(conversationId, scope, JSON.stringify(resultRefs));
}

export function reportStatus(
	db: Database,
	conversationId: string,
	messageId: string,
	destination: string,
): ReportStatus | null {
	if (!reportsForMessage(db, conversationId, messageId).length) return null;
	const row = db
		.query<Omit<ReportStatus, "displayed"> & { displayed: number }, string[]>(
			"SELECT seq,displayed,audio,position FROM dialogue_report_delivery WHERE conversation_id=? AND message_id=? AND destination=?",
		)
		.get(conversationId, messageId, destination);
	return row
		? { ...row, displayed: !!row.displayed }
		: { seq: 0, displayed: false, audio: "unconfirmed", position: 0 };
}
export function ackReport(
	db: Database,
	conversationId: string,
	input: ReportReceipt,
) {
	if (!db.inTransaction) throw new Error("report_transaction_required");
	const { destination, messageId, event, seq, position } = input;
	const previous = reportStatus(db, conversationId, messageId, destination);
	if (!previous || seq <= previous.seq) return previous;
	const displayed = previous.displayed || event === "displayed";
	const retainAudio = event === "displayed" || previous.audio === "ended";
	const audio = retainAudio ? previous.audio : event;
	const nextPosition = retainAudio ? previous.position : position;
	db.query(
		`INSERT INTO dialogue_report_delivery VALUES(?,?,?,?,?,?,?) ON CONFLICT(conversation_id,message_id,destination)
 DO UPDATE SET seq=excluded.seq,displayed=excluded.displayed,audio=excluded.audio,position=excluded.position
 WHERE excluded.seq>dialogue_report_delivery.seq`,
	).run(
		conversationId,
		messageId,
		destination,
		seq,
		Number(displayed),
		audio,
		nextPosition,
	);
	return reportStatus(db, conversationId, messageId, destination);
}

/** Live can accept the proposal without providing an attributable transcript. Keep it unconfirmed and never resend. */
export function reportHandoff(
	db: Database,
	conversationId: string,
	scope: string,
	originId: string,
	send = false,
) {
	if (send) {
		if (!db.inTransaction) throw new Error("report_transaction_required");
		db.query(
			"INSERT INTO dialogue_report_handoffs VALUES(?,?,?) ON CONFLICT DO NOTHING",
		).run(conversationId, scope, originId);
	}
	return !!db
		.query(
			"SELECT 1 FROM dialogue_report_handoffs WHERE conversation_id=? AND scope=? AND origin_id=?",
		)
		.get(conversationId, scope, originId);
}

/** A single bounded lookup for the messages to render. No report data is added to a model's transcript. */
export function reportIdsInTransaction(
	db: Database,
	conversationId: string,
	messageIds: readonly string[],
) {
	if (!messageIds.length) return new Set<string>();
	return new Set(
		db
			.query<{ id: string }, string[]>(
				"SELECT DISTINCT message_id AS id FROM dialogue_report_messages WHERE conversation_id=? AND message_id IN (SELECT value FROM json_each(?))",
			)
			.all(conversationId, JSON.stringify(messageIds))
			.map((r) => r.id),
	);
}
