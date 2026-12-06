import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type {
	ConversionJob,
	ConversionMetadata,
	ConvertInput,
} from "../contracts";

export const migrations = [
	{
		id: "image-vectorization/0001-init",
		after: ["queue/0001-init"],
		sql: `
		CREATE TABLE image_vectorizations (
			id TEXT PRIMARY KEY,
			request_id TEXT UNIQUE NOT NULL,
			conversation_id TEXT NOT NULL,
			queue_id TEXT NOT NULL,
			source_name TEXT NOT NULL,
			input_json TEXT NOT NULL,
			binding TEXT NOT NULL,
			authorization_json TEXT,
			state TEXT NOT NULL,
			error_code TEXT,
			source_content BLOB,
			source_mime TEXT,
			svg_content BLOB,
			metadata_json TEXT,
			release_unconfirmed INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL,
			revision INTEGER NOT NULL DEFAULT 1
		);
		CREATE INDEX image_vectorizations_conversation ON image_vectorizations(conversation_id, created_at DESC);
	`,
	},
] satisfies readonly Migration[];

export type ConversionRow = {
	id: string;
	request_id: string;
	conversation_id: string;
	queue_id: string;
	source_name: string;
	input_json: string;
	binding: string;
	authorization_json: string | null;
	state: Exclude<ConversionJob["state"], "cancelling">;
	error_code: string | null;
	metadata_json: string | null;
	release_unconfirmed: number;
	created_at: number;
	revision: number;
};
const columns = `id,request_id,conversation_id,queue_id,source_name,input_json,binding,
	authorization_json,state,error_code,metadata_json,release_unconfirmed,created_at,revision`;
export function row(db: Database, id: string) {
	return db
		.query<ConversionRow, [string]>(
			`SELECT ${columns} FROM image_vectorizations WHERE id=?`,
		)
		.get(id);
}
export function byRequest(db: Database, requestId: string) {
	return db
		.query<ConversionRow, [string]>(
			`SELECT ${columns} FROM image_vectorizations WHERE request_id=?`,
		)
		.get(requestId);
}
export function latest(db: Database) {
	return db
		.query<Pick<ConversionRow, "queue_id">, []>(
			"SELECT queue_id FROM image_vectorizations ORDER BY rowid DESC LIMIT 1",
		)
		.get();
}
export function recent(db: Database, conversationId: string) {
	return db
		.query<ConversionRow, [string]>(
			`
		SELECT ${columns} FROM image_vectorizations WHERE conversation_id=?
		ORDER BY created_at DESC, rowid DESC LIMIT 40`,
		)
		.all(conversationId);
}
export function completed(
	db: Database,
	text: string,
	since: number,
	until: number,
	limit: number,
) {
	return db
		.query<ConversionRow, [number, number, string, number]>(
			`
		SELECT ${columns} FROM image_vectorizations WHERE state='completed'
		AND created_at BETWEEN ? AND ? AND instr(lower(source_name), lower(?)) > 0
		ORDER BY created_at DESC, rowid DESC LIMIT ?`,
		)
		.all(since, until, text, limit);
}
export function insert(
	db: Database,
	input: Pick<
		ConversionRow,
		| "id"
		| "request_id"
		| "queue_id"
		| "conversation_id"
		| "source_name"
		| "input_json"
		| "binding"
		| "authorization_json"
		| "created_at"
	>,
) {
	db.query(
		`INSERT INTO image_vectorizations
		(id,request_id,queue_id,conversation_id,source_name,input_json,binding,authorization_json,created_at,state)
		VALUES (?,?,?,?,?,?,?,?,?,'starting')`,
	).run(
		input.id,
		input.request_id,
		input.queue_id,
		input.conversation_id,
		input.source_name,
		input.input_json,
		input.binding,
		input.authorization_json,
		input.created_at,
	);
}
export function markConverting(db: Database, id: string) {
	db.query(
		"UPDATE image_vectorizations SET state='converting', revision=revision+1 WHERE id=?",
	).run(id);
}
export function stage(
	db: Database,
	id: string,
	result: {
		source: Uint8Array;
		sourceMime: string;
		svg: Uint8Array;
		metadata: ConversionMetadata;
	},
) {
	db.query(
		`UPDATE image_vectorizations SET source_content=?,source_mime=?,svg_content=?,metadata_json=?
		WHERE id=?`,
	).run(
		result.source,
		result.sourceMime,
		result.svg,
		JSON.stringify(result.metadata),
		id,
	);
}
export function complete(db: Database, id: string) {
	db.query(
		"UPDATE image_vectorizations SET state='completed',revision=revision+1 WHERE id=?",
	).run(id);
}
export function markReleaseUnconfirmed(db: Database, id: string) {
	db.query(
		"UPDATE image_vectorizations SET release_unconfirmed=1,revision=revision+1 WHERE id=?",
	).run(id);
}
export function terminate(
	db: Database,
	id: string,
	state: "failed" | "cancelled",
	error: string,
) {
	db.query(
		`UPDATE image_vectorizations SET state=?,error_code=?,source_content=NULL,source_mime=NULL,svg_content=NULL,
		metadata_json=NULL,revision=revision+1 WHERE id=? AND state IN ('starting','converting')`,
	).run(state, error, id);
}
export function content(
	db: Database,
	id: string,
	conversationId: string,
	input: boolean,
) {
	return db
		.query<
			{ bytes: Uint8Array; mime: string; source_name: string },
			[string, string]
		>(
			`
		SELECT ${input ? "source_content AS bytes, source_mime AS mime" : "svg_content AS bytes, 'image/svg+xml' AS mime"}, source_name
		FROM image_vectorizations WHERE id=? AND conversation_id=? AND state='completed'`,
		)
		.get(id, conversationId);
}
export function svgName(source: string) {
	return `${source.replace(/\.(?:png|jpe?g|webp)$/i, "")}.svg`;
}
export function toView(r: ConversionRow, cancelling = false): ConversionJob {
	const { imageRef, ...options } = JSON.parse(r.input_json) as ConvertInput;
	return {
		id: r.id,
		source: { ref: imageRef, name: r.source_name },
		state: cancelling ? "cancelling" : r.state,
		revision: r.revision,
		createdAt: new Date(r.created_at).toISOString(),
		options,
		errorCode: r.error_code,
		releaseUnconfirmed: !!r.release_unconfirmed,
		artifact:
			r.state === "completed" && r.metadata_json
				? {
						name: svgName(r.source_name),
						metadata: JSON.parse(r.metadata_json) as ConversionMetadata,
					}
				: null,
	};
}
