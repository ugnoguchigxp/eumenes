import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { migrations, getProject } from "../repository";
import { createModelArchive } from "../service/archive";
import { oldIds, oldSource, seedModels } from "./archive.fixture";
test("different work IDs, every saved version, measured bounds and only the original conversation's unsaved draft", () => {
	const db = new Database(":memory:");
	try {
		for (const m of migrations) db.exec(m.sql);
		const drafts = seedModels(db);
		const archive = createModelArchive(
			(_db, id) =>
				drafts.find((d) => d.session === id && id !== "discarded") ?? null,
		);
		expect(archive.list(db, "discarded")).toHaveLength(2);
		expect(archive.list(db, "clean")).toHaveLength(2);
		expect(archive.list(db, "first").map((v) => v.id)).toEqual([
			drafts[0]!.id,
			...oldIds,
		]);
		expect(archive.list(db, "second")[0]?.id).toBe(drafts[1]!.id);
		expect(archive.read(db, "second", drafts[0]!.id, 3, true)).toBeNull();
		expect(archive.read(db, "first", drafts[0]!.id, 2, true)).toBeNull();
		expect(archive.read(db, "first", drafts[0]!.id, 3, true)?.source).toBe(
			oldSource(60),
		);
		expect(archive.list(db, "first")[1]).toMatchObject({
			revision: 53,
			version: 52,
			title: "試作の椅子",
			size: [52, 20, 6],
		});
		const all = archive.versions(db, oldIds[0]);
		expect(all).toHaveLength(52);
		for (const [i, item] of all.entries()) {
			const v = 52 - i;
			expect(item).toEqual({
				version: v,
				title: v === 52 ? "試作の椅子" : "座面",
				createdAt: 1700000000000 + v,
				size: [v, 20, 6],
				parts: 1,
			});
			expect(archive.read(db, "", oldIds[0], v, false)?.source).toEqual(
				oldSource(v),
			);
		}
		expect(archive.read(db, "", oldIds[1], 1, false)?.source).toEqual(
			oldSource(70),
		);
		expect(getProject(db, oldIds[0])?.saved_revision).toBe(53);
	} finally {
		db.close();
	}
});
