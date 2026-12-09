import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { createParametric3d, type Caller } from "..";
import type { FormaExecutor } from "../contracts";
import { migrations as domainMigrations } from "../repository";

const migrations = domainMigrations.map((m) => ({
	...m,
	after: m.after?.filter((id) => id.startsWith("parametric3d/")),
}));
const dirs: string[] = [];
const closes: Array<() => Promise<void>> = [];
afterEach(async () => {
	for (const close of closes.splice(0)) await close();
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

const SCRIPT = 'units("mm")\nresult = cyl(40, 5, segs=64, z0=0)';
/** A fake Forma: a cylinder script measures 80 x 80 x 5, anything else fails. */
const fakeExecutor: FormaExecutor = {
	available: () => true,
	eval: (script) =>
		script.includes("cyl(")
			? {
					ok: true,
					inspect: {
						ok: true,
						elapsedMs: 3,
						warnings: [],
						parts: [
							{
								name: "result",
								size: [80, 80, 5],
								bboxMin: [-40, -40, 0],
								bboxMax: [40, 40, 5],
								volume: 22992.4,
								surfaceArea: 11293,
								watertight: true,
								nonManifoldEdges: 0,
								boundaryEdges: 0,
								components: 1,
								tris: 252,
							},
						],
					},
				}
			: { ok: false, error: "line 1: unknown shape" },
	export: async () => new Uint8Array([1, 2, 3]),
	preview: async () => new Uint8Array([137, 80, 78, 71]),
};

function setup(executor: FormaExecutor = fakeExecutor) {
	const dir = mkdtempSync(
		join(import.meta.dir, "../../../..", ".parametric3d-test-"),
	);
	dirs.push(dir);
	const store = openStore(join(dir, "db.sqlite3"), [...migrations]);
	closes.push(() => store.close());
	return { store, service: createParametric3d({ executor }) };
}
type Setup = ReturnType<typeof setup>;
const ui: Caller = { kind: "ui" };
const id = () => crypto.randomUUID();

async function draft(s: Setup) {
	const state = await s.store.write((db) =>
		s.service.openWorkInTransaction(db, { sessionId: id(), targetRef: null }),
	);
	const runId = id();
	await s.store.write((db) =>
		s.service.beginTurnInTransaction(db, state.workRef, runId),
	);
	const checked = s.service.checkScript(SCRIPT);
	if (!checked.ok) throw new Error(checked.error);
	await s.store.write((db) =>
		s.service.commitDocumentInTransaction(
			db,
			{ kind: "specialist", runId, workRef: state.workRef },
			state.workRef,
			{
				baseRevision: 0,
				title: "スマホ台座",
				script: checked.script,
				inspect: checked.inspect,
			},
		),
	);
	await s.store.write((db) =>
		s.service.endTurnInTransaction(db, state.workRef, runId),
	);
	return state.workRef;
}

test("a checked script becomes a work whose document carries the measured inspect block", async () => {
	const s = setup();
	const workRef = await draft(s);
	const document = s.store.read((db) =>
		s.service.documentInTransaction(db, workRef),
	);
	expect(document?.revision).toBe(1);
	expect(document?.text).toContain("# [inspect] result: size=[80, 80, 5]");
	expect(document?.text).toContain("watertight=true");
	// The inspect block is stripped before the next evaluation, so it never accumulates.
	const again = s.service.checkScript(document!.text);
	expect(again.ok).toBe(true);
});

test("a failing script is refused by the check and keeps no revision", async () => {
	const s = setup();
	const checked = s.service.checkScript("bogus = ???");
	expect(checked.ok).toBe(false);
});

test("save, reopen from the saved project, rename and delete follow revisions", async () => {
	const s = setup();
	const workRef = await draft(s);
	const saved = await s.store.write((db) =>
		s.service.saveInTransaction(db, ui, { workRef, expectedRevision: 1 }, id()),
	);
	expect(saved.receipt.state).toBe("saved");
	// The same request replays; a stale revision is refused.
	const requestId = id();
	await s.store.write((db) =>
		s.service.saveInTransaction(
			db,
			ui,
			{ workRef, expectedRevision: 2 },
			requestId,
		),
	);
	const replay = await s.store.write((db) =>
		s.service.saveInTransaction(
			db,
			ui,
			{ workRef, expectedRevision: 2 },
			requestId,
		),
	);
	expect(replay.replay).toBe(true);
	await expect(
		s.store.write((db) =>
			s.service.saveInTransaction(
				db,
				ui,
				{ workRef, expectedRevision: 0 },
				id(),
			),
		),
	).rejects.toThrow("revision_conflict");

	const reopened = await s.store.write((db) =>
		s.service.openWorkInTransaction(db, {
			sessionId: id(),
			targetRef: saved.receipt.projectId,
		}),
	);
	expect(reopened.savedRef).toBe(saved.receipt.projectId);
	expect(reopened.dirty).toBe(false);
	// A work still built on the project blocks its deletion.
	await expect(
		s.store.write((db) =>
			s.service.deleteInTransaction(
				db,
				ui,
				{ projectId: saved.receipt.projectId, expectedSavedRevision: 2 },
				id(),
			),
		),
	).rejects.toThrow("project_in_use");
	await s.store.write((db) =>
		s.service.endWorkInTransaction(db, reopened.workRef, "close"),
	);
	// The original session's work also references the project; close it too.
	await s.store.write((db) =>
		s.service.endWorkInTransaction(db, workRef, "close"),
	);
	const renamed = await s.store.write((db) =>
		s.service.renameInTransaction(
			db,
			ui,
			{
				projectId: saved.receipt.projectId,
				expectedSavedRevision: 2,
				title: "台座2",
			},
			id(),
		),
	);
	expect(renamed.receipt.title).toBe("台座2");
	const deleted = await s.store.write((db) =>
		s.service.deleteInTransaction(
			db,
			ui,
			{ projectId: saved.receipt.projectId, expectedSavedRevision: 3 },
			id(),
		),
	);
	expect(deleted.receipt.state).toBe("deleted");
});

test("a rename follows a live work so its next save still succeeds", async () => {
	const s = setup();
	const workRef = await draft(s);
	const saved = await s.store.write((db) =>
		s.service.saveInTransaction(db, ui, { workRef, expectedRevision: 1 }, id()),
	);
	await s.store.write((db) =>
		s.service.renameInTransaction(
			db,
			ui,
			{
				projectId: saved.receipt.projectId,
				expectedSavedRevision: 1,
				title: "台座2",
			},
			id(),
		),
	);
	const again = await s.store.write((db) =>
		s.service.saveInTransaction(db, ui, { workRef, expectedRevision: 2 }, id()),
	);
	expect(again.receipt.state).toBe("saved");
	expect(again.receipt.savedRevision).toBe(3);
});

test("measured text with newlines cannot leak into the script through the inspect block", async () => {
	const leaking: FormaExecutor = {
		...fakeExecutor,
		eval: () => ({
			ok: true,
			inspect: {
				ok: true,
				elapsedMs: 1,
				warnings: ["first line\nresult = box(1, 1, 1)"],
				parts: [
					{
						name: "a\nb",
						size: [1, 1, 1],
						bboxMin: [0, 0, 0],
						bboxMax: [1, 1, 1],
						volume: 1,
						surfaceArea: 6,
						watertight: true,
						nonManifoldEdges: 0,
						boundaryEdges: 0,
						components: 1,
						tris: 12,
					},
				],
			},
		}),
	};
	const s = setup(leaking);
	const checked = s.service.checkScript(SCRIPT);
	expect(checked.ok).toBe(true);
	if (!checked.ok) return;
	const { inspectBlock, stripInspectBlock } = await import("../service/forma");
	const text = `${SCRIPT}\n${inspectBlock(checked.inspect)}`;
	expect(text).not.toContain("\nresult = box(1, 1, 1)\n");
	expect(stripInspectBlock(text)).toBe(SCRIPT);
});

test("closing a work with unsaved changes is refused", async () => {
	const s = setup();
	const workRef = await draft(s);
	await expect(
		s.store.write((db) => s.service.endWorkInTransaction(db, workRef, "close")),
	).rejects.toThrow("work_unsaved");
});

test("the real Forma CLI measures a cylinder stand and exports GLB bytes", async () => {
	const { createFormaCliExecutor } =
		require("../service/forma") as typeof import("../service/forma");
	const executor = createFormaCliExecutor();
	if (!executor.available()) return; // Forma CLI not installed in this environment.
	const outcome = executor.eval(SCRIPT);
	expect(outcome.ok).toBe(true);
	if (outcome.ok) {
		const part = outcome.inspect.parts.find((p) => p.name === "result");
		expect(part?.size).toEqual([80, 80, 5]);
		expect(part?.watertight).toBe(true);
	}
	const glb = await executor.export(SCRIPT, "glb");
	expect(glb.length).toBeGreaterThan(100);
	expect(new TextDecoder().decode(glb.slice(0, 4))).toBe("glTF");
	const png = await executor.preview(SCRIPT);
	expect(Array.from(png.slice(0, 4))).toEqual([137, 80, 78, 71]);
	// The library thumbnail is a single isometric view, a different render from the sheet.
	const iso = await executor.preview(SCRIPT, "iso");
	expect(Array.from(iso.slice(0, 4))).toEqual([137, 80, 78, 71]);
	expect(Buffer.from(iso).equals(Buffer.from(png))).toBe(false);
});

/** A work saved once (version 1); returns the work and its project. */
async function savedDraft(s: Setup) {
	const workRef = await draft(s);
	const saved = await s.store.write((db) =>
		s.service.saveInTransaction(db, ui, { workRef, expectedRevision: 1 }, id()),
	);
	return { workRef, projectId: saved.receipt.projectId, saved };
}
/** Commit a new script as the UI (no turn), making the draft differ from the save. */
async function edit(s: Setup, workRef: string, radius: number) {
	const checked = s.service.checkScript(
		`units("mm")\nresult = cyl(${radius}, 5, segs=64, z0=0)`,
	);
	if (!checked.ok) throw new Error(checked.error);
	const revision = s.store.read(
		(db) => s.service.documentInTransaction(db, workRef)!.revision,
	);
	await s.store.write((db) =>
		s.service.commitDocumentInTransaction(db, ui, workRef, {
			baseRevision: revision,
			script: checked.script,
			inspect: checked.inspect,
		}),
	);
}

test("every save keeps a saved version; a rename makes none; delete removes them all", async () => {
	const s = setup();
	const { workRef, projectId, saved } = await savedDraft(s);
	expect(saved.receipt.version).toBe(1);
	await edit(s, workRef, 30);
	const again = await s.store.write((db) =>
		s.service.saveInTransaction(db, ui, { workRef, expectedRevision: 3 }, id()),
	);
	expect(again.receipt.version).toBe(2);
	await s.store.write((db) =>
		s.service.renameInTransaction(
			db,
			ui,
			{ projectId, expectedSavedRevision: 2, title: "台座2" },
			id(),
		),
	);
	const studio = s.store.read((db) =>
		s.service.studioInTransaction(db, {
			viewingId: undefined,
			workRef,
			version: 1,
		}),
	);
	expect(studio.versions?.items.map((item) => item.version)).toEqual([2, 1]);
	expect(studio.versions?.items[1]?.size).toEqual([80, 80, 5]);
	expect(studio.version?.script).toBe(SCRIPT);
	// The specialist reads the saved versions beside its document.
	const state = s.store.read((db) =>
		s.service.workStateInTransaction(db, workRef),
	);
	expect(state?.context).toMatchObject({
		savedVersions: [{ version: 2 }, { version: 1, size: [80, 80, 5] }],
	});
	await s.store.write((db) =>
		s.service.endWorkInTransaction(db, workRef, "close"),
	);
	const deleted = await s.store.write((db) =>
		s.service.deleteInTransaction(
			db,
			ui,
			{ projectId, expectedSavedRevision: 3 },
			id(),
		),
	);
	expect(deleted.receipt.version).toBe(2);
	const left = s.store.read(
		(db) =>
			db
				.query(
					"SELECT COUNT(*) AS n FROM parametric3d_versions WHERE project_id=?",
				)
				.get(projectId) as { n: number },
	);
	expect(left.n).toBe(0);
});

test("restoring a saved version makes the next draft revision and refuses what it must", async () => {
	const s = setup();
	const fresh = await draft(s);
	// A draft never saved has no versions.
	await expect(
		s.store.write((db) =>
			s.service.restoreInTransaction(
				db,
				ui,
				{ workRef: fresh, version: 1, expectedRevision: 1 },
				id(),
			),
		),
	).rejects.toThrow("no_versions");
	const { workRef } = await savedDraft(s);
	await edit(s, workRef, 30);
	const restore = (input: { version: number; discardDraft?: boolean }) =>
		s.store.write((db) =>
			s.service.restoreInTransaction(
				db,
				ui,
				{ workRef, expectedRevision: 3, ...input },
				id(),
			),
		);
	await expect(restore({ version: 9 })).rejects.toThrow("version_not_found");
	// Unsaved changes are kept unless the user agreed to discard them.
	await expect(restore({ version: 1 })).rejects.toThrow("work_unsaved");
	const done = await restore({ version: 1, discardDraft: true });
	expect(done.receipt).toMatchObject({
		state: "restored",
		version: 1,
		revision: 4,
	});
	const document = s.store.read((db) =>
		s.service.documentInTransaction(db, workRef),
	);
	expect(document?.revision).toBe(4);
	expect(document?.text.startsWith(SCRIPT)).toBe(true);
	// A turn holding the work refuses the screen.
	await s.store.write((db) =>
		s.service.beginTurnInTransaction(db, workRef, "run-1"),
	);
	await expect(
		s.store.write((db) =>
			s.service.restoreInTransaction(
				db,
				ui,
				{ workRef, version: 1, expectedRevision: 4 },
				id(),
			),
		),
	).rejects.toThrow("generation_in_progress");
	// The specialist holding the turn may restore.
	const byAgent = await s.store.write((db) =>
		s.service.restoreInTransaction(
			db,
			{ kind: "specialist", runId: "run-1", workRef },
			{ workRef, version: 1 },
			id(),
		),
	);
	expect(byAgent.receipt.revision).toBe(5);
});

test("the projects saved before versions existed become version 1", async () => {
	const dir = mkdtempSync(
		join(import.meta.dir, "../../../..", ".parametric3d-test-"),
	);
	dirs.push(dir);
	const file = join(dir, "db.sqlite3");
	const first = openStore(file, [migrations[0]!]);
	await first.write((db) =>
		db
			.query(
				"INSERT INTO parametric3d_projects(id,scope,title,script,inspect_json,saved_revision,created_at,updated_at) VALUES('p1','default','台座','s',NULL,3,1,2)",
			)
			.run(),
	);
	await first.close();
	const store = openStore(file, [...migrations]);
	closes.push(() => store.close());
	const rows = store.read((db) =>
		db
			.query(
				"SELECT project_id,version,title,script,created_at FROM parametric3d_versions",
			)
			.all(),
	);
	expect(rows).toEqual([
		{ project_id: "p1", version: 1, title: "台座", script: "s", created_at: 2 },
	]);
});

test("the studio shows only the draft it is given", async () => {
	const s = setup();
	const workRef = await draft(s);
	const none = s.store.read((db) =>
		s.service.studioInTransaction(db, { viewingId: undefined, workRef: null }),
	);
	expect(none.work).toBeNull();
	const mine = s.store.read((db) =>
		s.service.studioInTransaction(db, { viewingId: undefined, workRef }),
	);
	expect(mine.work?.workRef).toBe(workRef);
});

test("the critique becomes query, contact, isolated and finding lines", async () => {
	const { parseObservation, inspectBlock } = await import("../service/forma");
	const part = {
		size: [6, 6, 6],
		bbox_min: [0, 0, 0],
		bbox_max: [6, 6, 6],
		volume: 216,
		watertight: true,
		tris: 12,
	};
	const outcome = parseObservation({
		ok: true,
		parts: { base: part, lamp: part, posts: part },
		text: "OK\n- base: ...\nquery: clearance(base, posts): INTERSECTING\nother line",
		lint: {
			contacts: [
				{ a: "base", b: "posts", kind: "FlushContact", min_distance: 0 },
			],
			findings: Array.from({ length: 10 }, (_, i) => ({
				code: "FLOATING_SHELL",
				message: `shells\n${i}`,
				part: "posts",
				severity: "warn",
			})),
		},
	});
	expect(outcome.ok).toBe(true);
	if (!outcome.ok) return;
	const block = inspectBlock(outcome.inspect).split("\n");
	expect(block).toContain(
		"# [inspect] query: clearance(base, posts): INTERSECTING",
	);
	expect(block).toContain(
		"# [inspect] contact: base<->posts kind=FlushContact min_distance=0",
	);
	expect(block).toContain("# [inspect] isolated: lamp");
	expect(block.filter((line) => line.includes("finding:"))).toHaveLength(8);
	expect(block).toContain(
		"# [inspect] finding: warn FLOATING_SHELL posts: shells 0",
	);
	// One part alone is never "isolated".
	const single = parseObservation({ ok: true, parts: { base: part } });
	expect(single.ok && single.inspect.isolated).toEqual([]);
});

test("the real Forma CLI reports sections, contacts, isolated parts and findings", () => {
	const { createFormaCliExecutor, inspectBlock } =
		require("../service/forma") as typeof import("../service/forma");
	const executor = createFormaCliExecutor();
	if (!executor.available()) return; // Forma CLI not installed in this environment.
	const outcome = executor.eval(
		[
			'units("mm")',
			"base = cyl(40, 5, segs=64, z0=0)",
			"posts = box(6, 6, 30, z0=5) | radial(4, r=25)",
			"lamp = box(6, 6, 6, at=(0, 0, 60))",
			"section(base, 2.5)",
			"clearance(base, posts)",
		].join("\n"),
	);
	expect(outcome.ok).toBe(true);
	if (!outcome.ok) return;
	const block = inspectBlock(outcome.inspect).split("\n");
	expect(
		block.some((line) =>
			line.startsWith("# [inspect] query: section(base, z=2.500)"),
		),
	).toBe(true);
	expect(
		block.some((line) =>
			line.startsWith("# [inspect] query: clearance(base, posts)"),
		),
	).toBe(true);
	expect(block).toContain(
		"# [inspect] contact: base<->posts kind=FlushContact min_distance=0",
	);
	expect(block).toContain("# [inspect] isolated: lamp");
	expect(
		block.some((line) =>
			line.startsWith("# [inspect] finding: warn FLOATING_SHELL posts:"),
		),
	).toBe(true);
});
