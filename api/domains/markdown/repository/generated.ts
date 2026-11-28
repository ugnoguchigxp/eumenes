import type { Database } from "bun:sqlite";
import type { GeneratedInput, GeneratedReceipt } from "../contracts/generated";

export type GeneratedRow = {
	id: string;
	digest: string;
	input_json: string;
	binding: string | null;
	source_id: string;
	state: "pending" | "settled" | "cancelled";
	local_json: string;
	archive_json: string;
	job_id: string;
	created_at: number;
};
export const generatedRow = (db: Database, id: string) =>
	db
		.query("SELECT * FROM markdown_generated WHERE id=?")
		.get(id) as GeneratedRow | null;
export const generatedValue = (r: GeneratedRow): GeneratedInput =>
	JSON.parse(r.input_json);

/** Read only the saved originals of one owner in one conversation. */
export function listGeneratedOriginals(
	db: Database,
	owner: string,
	conversationId: string,
	until: number,
	limit: number,
) {
	const prefix = `${owner}:${conversationId}:`;
	return db
		.query(
			`SELECT id, json_extract(input_json, '$.title') AS title, created_at AS at,
			 substr(ltrim(json_extract(input_json, '$.markdown'), '# '), 1, 300) AS excerpt
			 FROM markdown_generated
			 WHERE state != 'cancelled' AND created_at <= ?
			 AND json_extract(input_json, '$.conversationId') = ?
			 AND substr(json_extract(input_json, '$.ownerRef'), 1, length(?)) = ?
			 ORDER BY created_at DESC, id DESC LIMIT ?`,
		)
		.all(until, conversationId, prefix, prefix, limit) as {
		id: string;
		title: string;
		at: number;
		excerpt: string;
	}[];
}
export function generatedReceipt(r: GeneratedRow): GeneratedReceipt {
	const input = generatedValue(r);
	return {
		id: r.id,
		title: input.title,
		path: input.path,
		state: r.state,
		local: JSON.parse(r.local_json),
		archive: JSON.parse(r.archive_json),
	};
}
