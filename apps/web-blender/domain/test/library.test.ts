import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
	accept,
	readJob,
	settle,
	linked,
	legacyList,
	libraryJob,
	migrations,
	type Job,
	type Live,
} from "..";
test("only adoption links an imported version, and replay and cancellation never overwrite the receipt", () => {
	const db = new Database(":memory:");
	try {
		for (const migration of migrations) db.exec(migration.sql);
		const sceneId = "1".repeat(32),
			viewId = crypto.randomUUID();
		const snapshot = {
			scene: { sceneId, projectId: 1 },
			projects: [
				{ id: 1, version: 3, latest: 8 },
				{ id: 2, version: 1, latest: 6 },
			],
		} as unknown as Live;
		const a = crypto.randomUUID(),
			b = crypto.randomUUID();
		const old = () =>
			[a, b].map((id) => ({
				id,
				title: "座面",
				revision: 53,
				version: 52,
				draft: false,
			}));
		const base = { sceneId, viewId, baseRevision: 8 };
		const run = (action: string, id: string = a, version = 53) =>
			libraryJob(
				db,
				snapshot,
				{ ...base, id, version, action, title: "改名" },
				old,
				(projectId, v) => ({ projectId, source: String(v), title: "旧名" }),
			);
		expect(run("renameOld")).toMatchObject({ local: { status: "renamed" } });
		expect(() => run("deleteOld")).toThrow("revision_conflict");
		expect(run("deleteOld", b)).toMatchObject({ local: { status: "deleted" } });
		expect(legacyList(db, sceneId, old())).toEqual([
			{ ...old()[0]!, title: "改名", revision: 54, project: undefined },
		]);
		expect(() => run("import", b, 1)).toThrow("item_not_found");
		expect(() => run("open", "2", 5)).toThrow("revision_conflict");
		expect(() => run("delete", "1", 3)).toThrow("project_in_use");
		expect(() => run("restore", "2", 6)).toThrow("revision_conflict");
		const proposal = run("import", a, 1);
		expect(proposal).toMatchObject({
			proposal: {
				change: { type: "createProject", title: "改名", source: "1" },
			},
		});
		if ("local" in proposal) throw Error("expected_proposal");
		const id = crypto.randomUUID();
		const job: Job = {
			...proposal,
			sceneId,
			viewId,
			id,
			revision: 8,
			candidateId: id,
			conversationId: "a",
		};
		accept(db, job);
		settle(db, id, { status: "ready" });
		expect(linked(db, sceneId, a)).toBeUndefined();
		const result = {
			status: "adopted",
			revision: 9,
			projectId: 9,
			glbHash: "a".repeat(64),
		};
		accept(db, { ...job, id: "late", operation: "adopt" });
		settle(db, "late", { status: "cancelled" });
		expect(settle(db, "late", result)).toBe(false);
		expect(readJob(db, "late")?.outcome.status).toBe("cancelled");
		expect(linked(db, sceneId, a)).toBeUndefined();
		accept(db, { ...job, id: "ok", operation: "adopt" });
		expect(settle(db, "ok", result)).toBe(true);
		expect(settle(db, "ok", result)).toBe(false);
		expect(linked(db, sceneId, a)).toBe(9);
		expect(() => run("import", a, 2)).toThrow("project_not_current");
		snapshot.scene.projectId = 9;
		expect(run("import", a, 2)).toMatchObject({
			proposal: { change: { type: "replace", source: "2" } },
		});
		expect(linked(db, "2".repeat(32), a)).toBeUndefined();
	} finally {
		db.close();
	}
});
