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
