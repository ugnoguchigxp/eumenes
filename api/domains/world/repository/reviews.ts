import type { Database } from "bun:sqlite";
import type { ScopeRef } from "eumenes-world-model";

export const reviewMigration = `
CREATE TABLE world_host_review (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, id TEXT NOT NULL,
 left_id TEXT NOT NULL, right_id TEXT NOT NULL,
 fingerprint TEXT NOT NULL, classification TEXT NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(principal,scope_key,id)
) WITHOUT ROWID;
CREATE INDEX world_host_review_left ON world_host_review(principal,scope_key,left_id);
CREATE INDEX world_host_review_right ON world_host_review(principal,scope_key,right_id);
CREATE TABLE world_host_review_generation (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, claim_id TEXT NOT NULL, generation INTEGER NOT NULL,
 PRIMARY KEY(principal,scope_key,claim_id)
) WITHOUT ROWID;
CREATE TABLE world_host_review_receipt (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, operation_id TEXT NOT NULL,
 candidate_id TEXT NOT NULL, choice TEXT NOT NULL,
 PRIMARY KEY(principal,scope_key,operation_id)
) WITHOUT ROWID;
`;

export type ReviewRow = {
	id: string;
	leftId: string;
	rightId: string;
	fingerprint: string;
	classification: string;
	reviewed: number;
};
const columns =
	"id,left_id AS leftId,right_id AS rightId,fingerprint,classification,reviewed";

export function reviewRows(db: Database, scope: ScopeRef): ReviewRow[] {
	return db
		.query(
			`SELECT ${columns} FROM world_host_review WHERE principal=? AND scope_key=?`,
		)
		.all(scope.principal, scope.scopeKey) as ReviewRow[];
}

export function reviewRow(db: Database, scope: ScopeRef, id: string) {
	return db
		.query(
			`SELECT ${columns} FROM world_host_review WHERE principal=? AND scope_key=? AND id=?`,
		)
		.get(scope.principal, scope.scopeKey, id) as ReviewRow | null;
}

export function saveReview(db: Database, scope: ScopeRef, row: ReviewRow) {
	db.query(
		`INSERT INTO world_host_review VALUES (?,?,?,?,?,?,?,?)
	ON CONFLICT(principal,scope_key,id) DO UPDATE SET fingerprint=excluded.fingerprint,
	classification=excluded.classification,reviewed=excluded.reviewed`,
	).run(
		scope.principal,
		scope.scopeKey,
		row.id,
		row.leftId,
		row.rightId,
		row.fingerprint,
		row.classification,
		row.reviewed,
	);
}

export function reviewGeneration(db: Database, scope: ScopeRef, id: string) {
	return (
		(
			db
				.query(
					`SELECT generation FROM world_host_review_generation
	WHERE principal=? AND scope_key=? AND claim_id=?`,
				)
				.get(scope.principal, scope.scopeKey, id) as {
				generation: number;
			} | null
		)?.generation ?? 0
	);
}

export function invalidateReviews(db: Database, scope: ScopeRef, id: string) {
	db.query(
		`DELETE FROM world_host_review WHERE principal=? AND scope_key=? AND (left_id=? OR right_id=?)`,
	).run(scope.principal, scope.scopeKey, id, id);
	db.query(
		`INSERT INTO world_host_review_generation VALUES (?,?,?,1)
	ON CONFLICT(principal,scope_key,claim_id) DO UPDATE SET generation=generation+1`,
	).run(scope.principal, scope.scopeKey, id);
}

export function purgeReviews(db: Database, scope?: ScopeRef) {
	for (const table of [
		"world_host_review",
		"world_host_review_generation",
		"world_host_review_receipt",
	]) {
		if (scope)
			db.query(`DELETE FROM ${table} WHERE principal=? AND scope_key=?`).run(
				scope.principal,
				scope.scopeKey,
			);
		else db.query(`DELETE FROM ${table}`).run();
	}
}

export function saveReviewReceipt(
	db: Database,
	scope: ScopeRef,
	operation: string,
	id: string,
	choice: string,
) {
	db.query("INSERT INTO world_host_review_receipt VALUES (?,?,?,?,?)").run(
		scope.principal,
		scope.scopeKey,
		operation,
		id,
		choice,
	);
}

export function readReviewReceipt(
	db: Database,
	scope: ScopeRef,
	operation: string,
) {
	return db
		.query(
			`SELECT candidate_id AS id,choice FROM world_host_review_receipt
	WHERE principal=? AND scope_key=? AND operation_id=?`,
		)
		.get(scope.principal, scope.scopeKey, operation) as {
		id: string;
		choice: string;
	} | null;
}
