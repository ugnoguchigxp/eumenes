import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openStore } from "../../infrastructure/sqlite";
import {
	createParametric3d,
	type FormaExecutor,
} from "../../domains/parametric3d";
import { migrations as domainMigrations } from "../../domains/parametric3d";
import {
	createParametric3dAdapter,
	describeParametric3dAdapter,
} from "./parametric3d-adapter";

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

const executor: FormaExecutor = {
	available: () => true,
	eval: () => ({
		ok: true,
		inspect: {
			ok: true,
			elapsedMs: 1,
			warnings: [],
			parts: [
				{
					name: "result",
					size: [80, 80, 5],
					bboxMin: [-40, -40, 0],
					bboxMax: [40, 40, 5],
					volume: 1,
					surfaceArea: 1,
					watertight: true,
					nonManifoldEdges: 0,
					boundaryEdges: 0,
					components: 1,
					tris: 4,
				},
			],
		},
	}),
	export: async () => new Uint8Array([1]),
	preview: async () => new Uint8Array([1]),
};

function setup() {
	const dir = mkdtempSync(
		join(import.meta.dir, "../../..", ".parametric3d-adapter-test-"),
	);
	dirs.push(dir);
	const store = openStore(join(dir, "db.sqlite3"), [...migrations]);
	closes.push(() => store.close());
	const service = createParametric3d({ executor });
	return { store, service, adapter: createParametric3dAdapter(service) };
}

test("describe registers the session workspace and screen operations", () => {
	const described = describeParametric3dAdapter();
	expect(described.owner).toBe("parametric3d");
	expect([...described.operations.keys()]).toEqual([
		"parametric3d.save",
		"parametric3d.delete",
		"parametric3d.rename",
	]);
	expect(described.workspaces.has("workspace:parametric3d.script@1")).toBe(
		true,
	);
});

test("the session document check runs Forma and the commit stores the measured script", async () => {
	const { store, adapter } = setup();
	const sessionId = crypto.randomUUID();
	const state = await store.write((db) =>
		adapter.session!.openInTransaction(db, { sessionId, targetRef: null }),
	);
	const checked = adapter.session!.document!.check(
		'units("mm")\nresult = cyl(40, 5, segs=64, z0=0)',
	);
	expect(checked.ok).toBe(true);
	if (!checked.ok) return;
	const runId = crypto.randomUUID();
	await store.write((db) =>
		adapter.session!.beginTurnInTransaction(db, state.workRef, runId),
	);
	const committed = await store.write((db) =>
		adapter.session!.document!.commitInTransaction(db, state.workRef, {
			baseRevision: 0,
			title: "台座",
			value: checked.value,
			origin: { kind: "specialist", runId, workRef: state.workRef } as never,
		}),
	);
	expect(committed.revision).toBe(1);
	const document = await store.read((db) =>
		adapter.session!.document!.readInTransaction(db, state.workRef),
	);
	expect(document?.text).toContain("# [inspect] result: size=[80, 80, 5]");
	await store.write((db) =>
		adapter.session!.endTurnInTransaction(db, state.workRef, runId),
	);
	const saved = await store.write((db) =>
		adapter.invokeInTransaction(db, {
			operationName: "parametric3d.save",
			input: { workRef: state.workRef, expectedRevision: 1 },
			requestId: crypto.randomUUID(),
			issuedAt: new Date().toISOString(),
			origin: {
				kind: "ui",
				scope: "default",
				actionRequestId: crypto.randomUUID(),
			},
		}),
	);
	expect(saved.receipt).toMatchObject({ state: "saved" });
	expect(saved.resultRefs[0]?.kind).toBe("parametric3d.model");
	const snapshot = await store.read((db) => adapter.snapshotInTransaction(db));
	expect(snapshot).toMatchObject({ items: [{ title: "台座" }] });
});
