import type { Database } from "bun:sqlite";
import {
	insertProject,
	insertVersion,
	updateProject,
	insertWork,
	updateWork,
} from "../repository";
import { scope } from "../service/shared";

export const oldIds = [
	"10000000-0000-4000-a000-000000000001",
	"10000000-0000-4000-a000-000000000002",
] as const;
export const oldSource = (width: number) =>
	'units("mm")\nseat = box(' + width + ",20,6,z0=0)\n";
export function seedModels(db: Database) {
	for (const id of oldIds) {
		const title = "試作の椅子";
		const start = 1700000000000;
		const initial = {
			scope,
			id,
			title,
			created_at: start,
			script: oldSource(1),
			inspect_json: null,
		};
		insertProject(db, initial);
		const n = id === oldIds[0] ? 52 : 1;
		for (let version = 1; version <= n; version++) {
			const width = id === oldIds[0] ? version : 70;
			const row = {
				id,
				title: version < n ? "座面" : title,
				script: oldSource(width),
				inspect_json: JSON.stringify({
					parts: [
						{
							name: "seat",
							size: [width, 20, 6],
							bboxMin: [-width / 2, -10, 0],
							bboxMax: [width / 2, 10, 6],
							volume: width * 120,
							watertight: true,
						},
					],
				}),
				updated_at: start + version,
			};
			updateProject(db, row);
			insertVersion(db, { ...row, project_id: id, created_at: row.updated_at });
		}
	}
	const drafts = ["first", "second", "discarded", "clean"].map((session, i) => {
		const id = crypto.randomUUID();
		const script = oldSource(i === 3 ? 52 : 60 + i);
		insertWork(db, {
			id,
			scope,
			session_id: session,
			project_id: oldIds[0],
			draft_revision: 0,
			base_saved_revision: 53,
			script,
			title: "椅子の続き",
			inspect_json: null,
			updated_at: 1700000000200,
		});
		updateWork(db, id, { draft_revision: 3 }, 1700000000201);
		return { id, session };
	});
	return drafts;
}
