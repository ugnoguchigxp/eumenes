import type { Database } from "bun:sqlite";
import type { DevelopmentReport, ReportRef } from "eumenes-agency/agenda";
import type { AgendaAssignment } from "../contracts/agency-always-on";
import type { Migration } from "../../../infrastructure/sqlite";

export const developmentMigration: Migration = {
	id: "dialogue/0068-development-records",
	after: ["dialogue/0067-discovery"],
	sql: `CREATE TABLE dialogue_development_records (
		id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, scope TEXT NOT NULL,
		project_id TEXT NOT NULL, created_at INTEGER NOT NULL, value TEXT NOT NULL
	);
	CREATE INDEX dialogue_development_project ON dialogue_development_records
		(conversation_id, project_id, created_at DESC);
	CREATE TABLE dialogue_development_corrections (
		attempt_id TEXT PRIMARY KEY, root_id TEXT NOT NULL, conversation_id TEXT NOT NULL,
		scope TEXT NOT NULL, origin_id TEXT NOT NULL, instruction_id TEXT NOT NULL
	);
	CREATE INDEX dialogue_development_correction_root ON dialogue_development_corrections(root_id);`,
};

export type DevelopmentRecord = {
	id: string;
	conversationId: string;
	scope: string;
	projectId: string;
	generation?: number;
	at: number;
	origin: AgendaAssignment;
	request: string;
	result: ReportRef;
	report: DevelopmentReport;
	decisions?: {
		choice: string;
		reason: string;
		status: "adopted" | "rejected" | "hypothesis";
	}[];
	sources: string[];
	followups?: Record<string, string>;
	review?: {
		criterion: string;
		instructions: string;
		state: "pending" | "confirmed" | "revision_requested" | "held";
		deliveredBy?: string;
		answer?: { messageId: string; text: string; assignmentId?: string };
	};
};

export function saveDevelopmentCorrection(
	db: Database,
	correction: {
		attemptId: string;
		rootId: string;
		conversationId: string;
		scope: string;
		originId: string;
		instructionId: string;
	},
) {
	db.query(
		"INSERT OR IGNORE INTO dialogue_development_corrections VALUES (?, ?, ?, ?, ?, ?)",
	).run(
		correction.attemptId,
		correction.rootId,
		correction.conversationId,
		correction.scope,
		correction.originId,
		correction.instructionId,
	);
}

type CancelCorrection = (db: Database, attempt: string) => void;

export function cancelDevelopmentCorrections(
	db: Database,
	rootId: string,
	cancel?: CancelCorrection,
) {
	if (!cancel) return;
	const rows = db
		.query<{ attempt_id: string }, [string]>(
			"DELETE FROM dialogue_development_corrections WHERE root_id = ? RETURNING attempt_id",
		)
		.all(rootId);
	for (const row of rows) cancel(db, row.attempt_id);
}

export function forgetDevelopmentCorrections(
	db: Database,
	refs: ReadonlySet<string>,
	cancel?: CancelCorrection,
	target?: { conversationId: string; scope: string },
) {
	if (!cancel) return;
	const find = db.query<
		{ attempt_id: string },
		[string, string, string | null, string | null]
	>(
		`DELETE FROM dialogue_development_corrections
		WHERE (origin_id = ? OR instruction_id = ?)
		AND conversation_id = coalesce(?, conversation_id) AND scope = coalesce(?, scope)
		RETURNING attempt_id`,
	);
	for (const ref of refs)
		for (const row of find.all(
			ref,
			ref,
			target?.conversationId ?? null,
			target?.scope ?? null,
		))
			cancel(db, row.attempt_id);
}

export function saveDevelopmentRecord(db: Database, record: DevelopmentRecord) {
	if (!db.inTransaction) throw new Error("development_transaction_required");
	db.query(
		`INSERT INTO dialogue_development_records VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET value = excluded.value`,
	).run(
		record.id,
		record.conversationId,
		record.scope,
		record.projectId,
		record.at,
		JSON.stringify(record),
	);
}

export function developmentRecord(
	db: Database,
	conversationId: string,
	id: string,
) {
	const row = db
		.query<{ value: string }, [string, string]>(
			"SELECT value FROM dialogue_development_records WHERE id = ? AND conversation_id = ?",
		)
		.get(id, conversationId);
	return row ? (JSON.parse(row.value) as DevelopmentRecord) : null;
}

export function developmentRecords(
	db: Database,
	conversationId: string,
	projectId?: string,
) {
	const rows = projectId
		? db
				.query<{ value: string }, [string, string]>(
					"SELECT value FROM dialogue_development_records WHERE conversation_id = ? AND project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 24",
				)
				.all(conversationId, projectId)
		: db
				.query<{ value: string }, [string]>(
					"SELECT value FROM dialogue_development_records WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 24",
				)
				.all(conversationId);
	return rows.map(({ value }) => JSON.parse(value) as DevelopmentRecord);
}

export function searchDevelopmentRecords(
	db: Database,
	conversationId: string,
	query: string,
) {
	return db
		.query<{ value: string }, [string, string]>(
			`SELECT value FROM dialogue_development_records WHERE conversation_id = ?
		AND instr(lower(value), lower(?)) > 0 ORDER BY created_at DESC, rowid DESC LIMIT 24`,
		)
		.all(conversationId, query)
		.map(({ value }) => JSON.parse(value) as DevelopmentRecord);
}

export function forgetDevelopmentRecords(
	db: Database,
	refs: ReadonlySet<string>,
	target?: { conversationId: string; scope: string },
) {
	const rows = target
		? db
				.query<{ value: string }, [string, string]>(
					"SELECT value FROM dialogue_development_records WHERE conversation_id = ? AND scope = ?",
				)
				.all(target.conversationId, target.scope)
		: db
				.query<{ value: string }, []>(
					"SELECT value FROM dialogue_development_records",
				)
				.all();
	const remove = db.query(
		"DELETE FROM dialogue_development_records WHERE id = ?",
	);
	for (const { value } of rows) {
		const record = JSON.parse(value) as DevelopmentRecord;
		if (
			refs.has(record.result.resultRef) ||
			[record.origin.source.messageId, ...record.sources].some((ref) =>
				refs.has(ref),
			)
		) {
			remove.run(record.id);
		} else if (
			record.review?.answer &&
			refs.has(record.review.answer.messageId)
		) {
			record.review.state = "pending";
			delete record.review.answer;
			saveDevelopmentRecord(db, record);
		}
		if (
			record.followups &&
			!refs.has(record.result.resultRef) &&
			![record.origin.source.messageId, ...record.sources].some((ref) =>
				refs.has(ref),
			)
		) {
			const followups = Object.entries(record.followups).filter(
				([id]) => !refs.has(id),
			);
			if (followups.length !== Object.keys(record.followups).length) {
				record.followups = Object.fromEntries(followups);
				saveDevelopmentRecord(db, record);
			}
		}
	}
}
