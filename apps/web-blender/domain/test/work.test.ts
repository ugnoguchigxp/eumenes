import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
	migrations,
	accept,
	readJob,
	settle,
	open,
	begin,
	close,
	endTurn,
	work,
	saved,
	manual,
	facts,
	prepareProposal,
	focusId,
	type Job,
	type Snapshot,
} from "..";
const sceneId = "a".repeat(32);
const selectedId = "part-1-rest";
const scene = {
	sceneId,
	revision: 1,
	partIds: { rest: selectedId, base: "part-1-base" },
	report: { parts: { rest: { size: [10, 20, 5] } } },
} as unknown as Snapshot;
test("the next turn sees the measurements of the current revision with their original sampling heights", () => {
	const checks: Snapshot["report"]["checks"] = [
		{
			expected: {
				kind: "slope",
				part: "rest",
				axis: "y",
				zMm: [14, 50],
				degrees: 12,
				toleranceDeg: 0.1,
			},
			actual: 12.003,
			passed: true,
		},
	];
	const current = facts({
		...scene,
		revision: 2,
		report: { ...scene.report, contacts: [], checks },
		source: 'units("mm")',
		constraints: [],
	});
	expect(current.revision).toBe(2);
	expect(current.checks).toEqual(checks);
	expect(current.constraints).toEqual([]);
});
test("a turn owns the work and a duplicate event cannot change its target or saved hash", () => {
	const db = new Database(":memory:");
	try {
		for (const migration of migrations) db.exec(migration.sql);
		const id = crypto.randomUUID();
		open(db, id);
		begin(db, id, "one");
		expect(() => begin(db, id, "two")).toThrow("work_busy");
		endTurn(db, id, "two");
		expect(work(db, id)?.run).toBe("one");
		endTurn(db, id, "one");
		begin(db, id, "two");
		const job: Job = {
			operation: "adopt",
			id,
			sceneId,
			revision: 1,
			selectedId,
			viewId: crypto.randomUUID(),
			conversationId: "main",
			candidateId: crypto.randomUUID(),
		};
		expect(accept(db, job)).toBe(false);
		expect(accept(db, job)).toBe(true);
		expect(() => accept(db, { ...job, revision: 2 })).toThrow(
			"operation_conflict",
		);
		const outcome = { status: "adopted", revision: 2, glbHash: "c".repeat(64) };
		settle(db, id, outcome);
		settle(db, id, outcome);
		expect(() =>
			settle(db, id, { ...outcome, glbHash: "d".repeat(64) }),
		).toThrow("revision_conflict");
		expect(readJob(db, id)?.outcome).toEqual(outcome);
		expect(saved(db, `${sceneId}-2`)?.glbHash).toBe(outcome.glbHash);
		close(db, id);
		expect(work(db, id)).toBeNull();
	} finally {
		db.close();
	}
});
test("manual dimensions are positive and measured, a proposal cannot target another part", () => {
	const input = {
		sceneId,
		baseRevision: 1,
		viewId: crypto.randomUUID(),
		selectedId,
		type: "size",
		values: [20, 10, 5],
		pivot: "center",
	};
	expect(manual(scene, input)).toMatchObject({
		change: { factors: [2, 0.5, 1] },
		expectations: [
			{ kind: "size", part: selectedId, mm: [20, 10, 5], toleranceMm: 0.05 },
		],
	});
	expect(() => manual(scene, { ...input, values: [0, 1, 1] })).toThrow(
		"invalid_size",
	);
	expect(focusId(scene, "rest")).toBe(selectedId);
	expect(() => focusId(scene, "constructor")).toThrow("selection_changed");
	expect(() =>
		prepareProposal(scene, selectedId, {
			change: { type: "remove", part: "base" },
			expectations: [],
		}),
	).toThrow("selection_changed");
	expect(() =>
		prepareProposal(scene, selectedId, {
			change: { type: "restore", revision: 1 },
			expectations: [],
		}),
	).toThrow();
});
