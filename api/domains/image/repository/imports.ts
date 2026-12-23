import type { Database } from "bun:sqlite";
import type { ImageImportView } from "../contracts";

export type ImportRow = {
	request_id: string;
	principal: string;
	connection: string;
	original_digest: string;
	bytes: Uint8Array | null;
	attempted: number;
	view_json: string;
	expires_at: number;
};
export const findImport = (db: Database, id: string, principal: string) =>
	db
		.query("SELECT * FROM image_imports WHERE request_id=? AND principal=?")
		.get(id, principal) as ImportRow | null;
export function saveImportMetadata(
	db: Database,
	input: {
		id: string;
		principal: string;
		connection: string;
		digest: string;
		view: ImageImportView;
	},
) {
	db.query(
		`INSERT INTO image_imports(request_id,principal,connection,original_digest,bytes,attempted,view_json,expires_at)
		 VALUES(?,?,?,?,NULL,1,?,?)
		 ON CONFLICT(request_id) DO UPDATE SET view_json=excluded.view_json, expires_at=excluded.expires_at, attempted=1, bytes=NULL
		 WHERE image_imports.principal=excluded.principal`,
	).run(
		input.id,
		input.principal,
		input.connection,
		input.digest,
		JSON.stringify(input.view),
		input.view.expiresAt,
	);
	return input.view;
}

type ImportedArtifact = NonNullable<ImageImportView["artifact"]>;
const succeeded = (rows: { view_json: string }[]) =>
	rows.flatMap((r) => {
		const view = JSON.parse(r.view_json) as ImageImportView;
		return view.status === "succeeded" && view.artifact ? [view.artifact] : [];
	}) as ImportedArtifact[];
/** The library image stored by a succeeded import. */
export const importedArtifact = (db: Database, id: string) =>
	succeeded(
		db
			.query(
				"SELECT view_json FROM image_imports WHERE json_extract(view_json,'$.status')='succeeded' AND json_extract(view_json,'$.artifact.id')=?",
			)
			.all(id) as { view_json: string }[],
	)[0] ?? null;
/** The library images stored by succeeded imports. */
export const importedArtifacts = (db: Database) =>
	succeeded(
		db
			.query(
				"SELECT view_json FROM image_imports WHERE json_extract(view_json,'$.status')='succeeded'",
			)
			.all() as { view_json: string }[],
	);
