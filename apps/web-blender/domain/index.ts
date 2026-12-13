import type { Database } from "bun:sqlite";
import type { Migration } from "../../../api/infrastructure/sqlite";
import {
	blenderManual,
	blenderProposeV2,
	type Snapshot,
	type Job,
	type Saved,
	type Outcome,
} from "./contracts";
export * from "./contracts";
export * from "./library";

export const migrations: readonly Migration[] = [
	{
		id: "web-blender/0001-work",
		after: ["usage/0001-rates"],
		sql: `
CREATE TABLE blender_work (id TEXT PRIMARY KEY, run TEXT);
CREATE TABLE blender_requests (id TEXT PRIMARY KEY, job TEXT NOT NULL, outcome TEXT NOT NULL);
CREATE TABLE blender_saved (id TEXT PRIMARY KEY, sceneId TEXT NOT NULL, revision INTEGER NOT NULL, glbHash TEXT NOT NULL, label TEXT NOT NULL, createdAt TEXT NOT NULL, UNIQUE(sceneId, revision));
`,
	},
	{
		id: "web-blender/0002-library",
		after: ["web-blender/0001-work"],
		sql: `
 CREATE TABLE blender_legacy (id TEXT PRIMARY KEY,title TEXT, deleted INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE blender_links (scene TEXT NOT NULL,legacy TEXT NOT NULL,project INTEGER NOT NULL, PRIMARY KEY (scene,legacy));
 `,
	},
];

export function work(db: Database, id: string) {
	return db
		.query<{ id: string; run: string | null }, [string]>(
			"SELECT * FROM blender_work WHERE id=?",
		)
		.get(id);
}
export function open(db: Database, id: string) {
	db.query("INSERT INTO blender_work(id) VALUES (?)").run(id);
}
export function begin(db: Database, id: string, run: string) {
	if (
		!db
			.query(
				"UPDATE blender_work SET run=? WHERE id=? AND (run IS NULL OR run=?)",
			)
			.run(run, id, run).changes
	)
		throw Error("work_busy");
}
export function endTurn(db: Database, id: string, run: string) {
	db.query("UPDATE blender_work SET run=NULL WHERE id=? AND run=?").run(
		id,
		run,
	);
}
export function close(db: Database, id: string) {
	db.query("DELETE FROM blender_work WHERE id=?").run(id);
}
export function readJob(db: Database, id: string) {
	const row = db
		.query<{ job: string; outcome: string }, [string]>(
			"SELECT job,outcome FROM blender_requests WHERE id=?",
		)
		.get(id);
	return row
		? {
				job: JSON.parse(row.job) as Job,
				outcome: JSON.parse(row.outcome) as Outcome,
			}
		: null;
}
export function accept(db: Database, job: Job) {
	const previous = readJob(db, job.id);
	if (previous) {
		if (JSON.stringify(previous.job) !== JSON.stringify(job))
			throw Error("operation_conflict");
		return true;
	}
	db.query("INSERT INTO blender_requests VALUES(?,?,?)").run(
		job.id,
		JSON.stringify(job),
		JSON.stringify({ status: "queued" }),
	);
	return false;
}
export function recent(db: Database, scene: string, projectId?: number) {
	return db
		.query<{ id: string }, [string, number | null, number | null]>(
			"SELECT id FROM blender_requests WHERE json_extract(job,'$.sceneId')=? AND (? IS NULL OR coalesce(json_extract(outcome,'$.projectId'),json_extract(job,'$.projectId'),1)=?) ORDER BY rowid DESC LIMIT 10",
		)
		.all(scene, projectId ?? null, projectId ?? null)
		.map(({ id }) => {
			const result = readJob(db, id)!;
			return { id, candidateId: result.job.candidateId, ...result.outcome };
		});
}
export function importFor(db: Database, scene: string, id: string) {
	const job = readJob(db, id)?.job;
	return job?.sceneId === scene && job.legacy ? job : undefined;
}
export function settle(db: Database, id: string, value: Outcome) {
	const record = readJob(db, id);
	if (!record) throw Error("operation_missing");
	if (record.outcome.status !== "queued") {
		if (
			record.outcome.status === "cancelled" ||
			JSON.stringify(record.outcome) === JSON.stringify(value)
		)
			return false;
		throw Error("revision_conflict");
	}
	if (
		(value.status === "deleted" || value.status === "renamed") &&
		value.projectId
	) {
		db.query(
			`INSERT INTO blender_legacy(id,title,deleted,revision)
 SELECT legacy,?,?,1 FROM blender_links WHERE scene=? AND project=?
 ON CONFLICT(id) DO UPDATE SET title=excluded.title, deleted=excluded.deleted,revision=revision+1`,
		).run(
			value.projectTitle ?? null,
			Number(value.status === "deleted"),
			record.job.sceneId,
			value.projectId,
		);
	}
	if (value.status === "adopted" && value.revision && value.glbHash) {
		const { sceneId } = record.job;
		const key = `${sceneId}-${value.revision}`;
		db.query("INSERT OR IGNORE INTO blender_saved VALUES(?,?,?,?,?,?)").run(
			key,
			sceneId,
			value.revision,
			value.glbHash,
			(value.label || "Web Blender").slice(0, 80),
			new Date().toISOString(),
		);
		const legacy = readJob(db, record.job.candidateId)?.job.legacy;
		if (legacy && value.projectId) {
			const store = db.query(
				"INSERT OR IGNORE INTO blender_links(scene,legacy,project) VALUES (?,?,?)",
			);
			store.run(sceneId, legacy.id, value.projectId);
			if (legacy.projectId)
				store.run(sceneId, legacy.projectId, value.projectId);
		}
		if (saved(db, key)?.glbHash !== value.glbHash)
			throw Error("revision_conflict");
	}
	db.query("UPDATE blender_requests SET outcome=? WHERE id=?").run(
		JSON.stringify(value),
		id,
	);
	return true;
}
export const saved = (db: Database, id: string) =>
	db.query<Saved, [string]>("SELECT * FROM blender_saved WHERE id=?").get(id);
export const listSaved = (db: Database) =>
	db
		.query<Saved, []>(
			"SELECT * FROM blender_saved ORDER BY rowid DESC LIMIT 200",
		)
		.all();
export function focusId(scene: Snapshot, focus?: string) {
	if (!focus) return null;
	if (!Object.hasOwn(scene.partIds, focus)) throw Error("selection_changed");
	return scene.partIds[focus]!;
}
export function prepareProposal(
	scene: Snapshot,
	selectedId: string | null,
	input: unknown,
) {
	const proposal = blenderProposeV2.parse(input);
	const { change } = proposal;
	if (selectedId) {
		if (!Object.values(scene.partIds).includes(selectedId))
			throw Error("selection_changed");
		if (
			change.type === "add" ||
			("part" in change &&
				change.part !== selectedId &&
				scene.partIds[change.part] !== selectedId)
		)
			throw Error("selection_changed");
	}
	return proposal;
}
export function manual(scene: Snapshot, input: unknown) {
	const { selectedId, type, values, pivot } = blenderManual.parse(input);
	const name = Object.keys(scene.partIds).find(
		(n) => scene.partIds[n] === selectedId,
	);
	const size = name && scene.report.parts[name]?.size;
	if (!size) throw Error("selection_changed");
	if (
		type === "size" &&
		(values.some((n) => n <= 0) || size.some((n) => n <= 0))
	)
		throw Error("invalid_size");
	return prepareProposal(scene, selectedId, {
		change:
			type === "size"
				? {
						type: "scale",
						part: selectedId,
						factors: values.map((n, i) => n / size[i]!),
					}
				: type === "rotate"
					? { type, part: selectedId, degrees: values, pivot }
					: { type, part: selectedId, deltaMm: values },
		expectations:
			type === "size"
				? [{ kind: "size", part: selectedId, mm: values, toleranceMm: 0.05 }]
				: [],
	});
}
export function facts(scene: Snapshot) {
	return {
		sceneId: scene.sceneId,
		revision: scene.revision,
		projectId: scene.projectId,
		title: scene.projectTitle,
		params: scene.params,
		parts: Object.entries(scene.report.parts)
			.slice(0, 64)
			.map(([name, p]) => ({
				name,
				id: scene.partIds[name],
				size: p.size,
				min: p.bbox_min,
				max: p.bbox_max,
				bottom: p.bottomCenter,
				volume: p.volume,
				watertight: p.watertight,
			})),
		isolated: scene.report.isolated?.slice(0, 64),
		warnings: scene.report.warnings?.slice(0, 8),
		findings: scene.report.findings?.slice(0, 8),
		contacts: scene.report.contacts.slice(0, 64),
		checks: scene.report.checks.slice(0, 64),
		constraints: scene.constraints,
		source: scene.source.slice(0, 10000),
		sourceTruncated: scene.source.length > 10000,
	};
}
