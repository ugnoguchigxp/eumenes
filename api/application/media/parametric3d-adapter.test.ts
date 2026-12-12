import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openStore } from "../../infrastructure/sqlite";
import {
	createFormaCliExecutor,
	createParametric3d,
	type FormaExecutor,
} from "../../domains/parametric3d";
import { migrations as domainMigrations } from "../../domains/parametric3d";
import {
	createParametric3dAdapter,
	describeParametric3dAdapter,
	type Parametric3dAdapterOptions,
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

function setup(
	options: Parametric3dAdapterOptions = {},
	forma: FormaExecutor = executor,
) {
	const dir = mkdtempSync(
		join(import.meta.dir, "../../..", ".parametric3d-adapter-test-"),
	);
	dirs.push(dir);
	const store = openStore(join(dir, "db.sqlite3"), [...migrations]);
	closes.push(() => store.close());
	const service = createParametric3d({ executor: forma });
	return {
		store,
		service,
		adapter: createParametric3dAdapter(service, options),
	};
}

test("describe registers the session workspace and screen operations", () => {
	const described = describeParametric3dAdapter();
	expect(described.owner).toBe("parametric3d");
	expect([...described.operations.keys()]).toEqual([
		"parametric3d.save",
		"parametric3d.delete",
		"parametric3d.rename",
		"parametric3d.restore",
		"parametric3d.tilt",
		"parametric3d.tilt-verified",
		"parametric3d.screen-restore",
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

const uiOrigin = () => ({
	kind: "ui" as const,
	scope: "default",
	actionRequestId: crypto.randomUUID(),
});
type Setup = ReturnType<typeof setup>;
/** A work with one accepted draft revision (the fake Forma measures 80 x 80 x 5). */
async function drafted(
	{ store, adapter }: Setup,
	script = "result = cyl(40, 5)",
) {
	const state = await store.write((db) =>
		adapter.session!.openInTransaction(db, {
			sessionId: crypto.randomUUID(),
			targetRef: null,
		}),
	);
	const checked = adapter.session!.document!.check(script);
	if (!checked.ok) throw new Error("check failed");
	const revision = store.read(
		(db) =>
			adapter.session!.document!.readInTransaction(db, state.workRef)!.revision,
	);
	await store.write((db) =>
		adapter.session!.document!.commitInTransaction(db, state.workRef, {
			baseRevision: revision,
			title: "スマホ台座",
			value: checked.value,
			origin: uiOrigin() as never,
		}),
	);
	return state.workRef;
}
const invoke = (
	{ store, adapter }: Setup,
	operationName: string,
	input: Record<string, unknown>,
	origin: Record<string, unknown> = uiOrigin(),
) =>
	store.write((db) =>
		adapter.invokeInTransaction(db, {
			operationName,
			input,
			requestId: crypto.randomUUID(),
			issuedAt: new Date().toISOString(),
			origin: origin as never,
		}),
	);

test("a save and a deletion keep the finished result in memory, one item per project", async () => {
	const recorded: Array<{ id: string; ordinal: number; text: string }> = [];
	const s = setup({
		recordObservedResult: (_db, input) => {
			expect(input.source).toBe("parametric3d");
			recorded.push(input);
		},
	});
	const workRef = await drafted(s);
	const saved = await invoke(s, "parametric3d.save", {
		workRef,
		expectedRevision: 1,
	});
	const projectId = (saved.receipt as { projectId: string }).projectId;
	expect(recorded.at(-1)).toEqual({
		source: "parametric3d",
		id: projectId,
		ordinal: 1,
		text: "3Dモデル「スマホ台座」を保存した（保存版1・外形 80×80×5mm・水密・部品 result）",
	} as never);
	await invoke(s, "parametric3d.save", { workRef, expectedRevision: 2 });
	expect(recorded.at(-1)).toMatchObject({ id: projectId, ordinal: 2 });
	expect(recorded.at(-1)?.text).toContain("保存版2");
	await s.store.write((db) =>
		s.adapter.session!.endInTransaction(db, workRef, "close"),
	);
	await invoke(s, "parametric3d.delete", {
		projectId,
		expectedSavedRevision: 2,
	});
	expect(recorded.at(-1)).toEqual({
		source: "parametric3d",
		id: projectId,
		ordinal: 3,
		text: "3Dモデル「スマホ台座」を削除した（最後の保存版2・外形 80×80×5mm）",
	} as never);
	expect(recorded).toHaveLength(3);
});

test("the state line tells the draft against the latest saved version", async () => {
	const s = setup();
	const report = (workRef: string) =>
		s.store.read((db) => s.adapter.session!.reportInTransaction!(db, workRef));
	const workRef = await drafted(s);
	expect(report(workRef)).toBe("下書き 版1・未保存");
	await invoke(s, "parametric3d.save", { workRef, expectedRevision: 1 });
	expect(report(workRef)).toBe("保存版1・外形 80×80×5mm・水密");
	await drafted(s); // another work does not change this one
	const checked = s.adapter.session!.document!.check("result = cyl(30, 5)");
	if (!checked.ok) throw new Error("check failed");
	await s.store.write((db) =>
		s.adapter.session!.document!.commitInTransaction(db, workRef, {
			baseRevision: 2,
			value: checked.value,
			origin: uiOrigin() as never,
		}),
	);
	expect(report(workRef)).toBe("下書き 版3・保存版1から変更あり");
});

test("the screen's draft and selected part are those of the conversation's live session", async () => {
	const live = new Map<string, string>();
	const s = setup({
		liveWork: (_db, conversationId) => live.get(conversationId) ?? null,
	});
	const mine = await drafted(s);
	const theirs = await drafted(s);
	live.set("c1", mine);
	live.set("c2", theirs);
	const source = (params?: unknown) =>
		s.store.read(
			(db) =>
				s.adapter.sourceInTransaction(
					db,
					"query:parametric3d.studio@1",
					undefined,
					params,
				)?.data as { work: { workRef: string } | null },
		);
	expect(source({ conversationId: "c1" }).work?.workRef).toBe(mine);
	expect(source({ conversationId: "c2" }).work?.workRef).toBe(theirs);
	expect(source().work).toBeNull();
	const save = (workRef: string, conversationId: string) =>
		invoke(
			s,
			"parametric3d.save",
			{ workRef, expectedRevision: 1 },
			{
				...uiOrigin(),
				conversationId,
			},
		);
	await expect(save(mine, "c2")).rejects.toThrow("specialist_session_changed");
	expect((await save(mine, "c1")).receipt).toMatchObject({ state: "saved" });
	const facts = (focus: string, conversationId = "c1") =>
		s.store.read((db) =>
			s.adapter.screenFactsInTransaction!(db, {
				phase: "ready",
				focus,
				conversationId,
			}),
		);
	expect(facts("result")).toEqual([
		"画面で選択中の部品: result（size=[80, 80, 5]）",
	]);
	expect(facts("post_1")).toEqual([]);
	await s.store.write((db) =>
		s.service.endWorkInTransaction(db, mine, "close"),
	);
	live.delete("c1");
	expect(source({ conversationId: "c1" }).work).toBeNull();
	expect(source({ conversationId: "c2" }).work?.workRef).toBe(theirs);
	expect(facts("result")).toEqual([]);
});

test("restore_version hands the specialist the restored draft for its next edit", async () => {
	const s = setup();
	const workRef = await drafted(s);
	await invoke(s, "parametric3d.save", { workRef, expectedRevision: 1 });
	const runId = crypto.randomUUID();
	await s.store.write((db) =>
		s.adapter.session!.beginTurnInTransaction(db, workRef, runId),
	);
	const specialist = {
		kind: "specialist",
		sessionId: crypto.randomUUID(),
		runId,
		conversationId: "c1",
		workRef,
	};
	const done = await invoke(
		s,
		"parametric3d.restore",
		{ version: 1 },
		specialist,
	);
	expect(done.answerContext).toMatchObject({
		state: "restored",
		version: 1,
		revision: 3,
	});
	expect((done.answerContext as { document: string }).document).toContain(
		"# [inspect] result:",
	);
	// The screen's operation is the screen's only.
	await expect(
		invoke(
			s,
			"parametric3d.screen-restore",
			{ workRef, expectedRevision: 3, version: 1 },
			specialist,
		),
	).rejects.toThrow("origin_not_allowed");
	await expect(
		invoke(s, "parametric3d.screen-restore", {
			workRef,
			expectedRevision: 3,
			version: 1,
		}),
	).rejects.toThrow("generation_in_progress");
});

const realForma = createFormaCliExecutor();
(realForma.available() ? test : test.skip)(
	"tilt_part hands the specialist the measured before and after and the tilted draft; the screen cannot tilt",
	async () => {
		const s = setup({}, realForma);
		const workRef = await drafted(
			s,
			'units("mm")\nback = box(400, 20, 450, at=(0, 180, 0), z0=420)',
		);
		const runId = crypto.randomUUID();
		await s.store.write((db) =>
			s.adapter.session!.beginTurnInTransaction(db, workRef, runId),
		);
		const specialist = {
			kind: "specialist",
			sessionId: crypto.randomUUID(),
			runId,
			conversationId: "c1",
			workRef,
		};
		const input = {
			part: "back",
			topToward: "+y",
			degrees: 10,
			keep: "bottom",
		};
		const done = await invoke(s, "parametric3d.tilt", input, specialist);
		expect(done.resultRefs).toEqual([]);
		expect(done.answerContext).toMatchObject({
			state: "tilted",
			revision: 2,
			top: { before: [0, 180, 870] },
		});
		expect((done.answerContext as { document: string }).document).toContain(
			"# [tilt] topToward=+y degrees=10 keep=bottom",
		);
		await expect(invoke(s, "parametric3d.tilt", input)).rejects.toThrow(
			"origin_not_allowed",
		);
	},
);

test("the verified tilt also rejects UI and stale specialist origins", async () => {
	const s = setup();
	const workRef = await drafted(s);
	const input = {
		part: "result",
		topToward: "+y",
		degrees: 10,
		keep: "bottom",
	};
	await expect(invoke(s, "parametric3d.tilt-verified", input)).rejects.toThrow(
		"origin_not_allowed",
	);
	await expect(
		invoke(s, "parametric3d.tilt-verified", input, {
			kind: "specialist",
			runId: crypto.randomUUID(),
			workRef,
		}),
	).rejects.toThrow("turn_not_current");
});
