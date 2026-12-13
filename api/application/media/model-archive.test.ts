import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { harness } from "../toolchain/toolchain.fixture";
import { seedModelUpgrade } from "./model-archive.fixture";
import {
	oldIds,
	oldSource,
} from "../../domains/parametric3d/test/archive.fixture";
import { retiredModelDraft } from "../../domains/dialogue";

for (const upgrade of [false, true])
	test(
		"only Web Blender handles parametric modeling after two starts, upgrade=" +
			upgrade,
		async () => {
			const directory = mkdtempSync(join(tmpdir(), "model-archive-"));
			try {
				const works = upgrade ? await seedModelUpgrade(directory) : [];
				for (let i = 0; i < 2; i++) {
					const h = await harness({ resources: true, directory });
					try {
						const caps = h.toolchain.capabilities;
						await caps.seed();
						h.store.read((db) => {
							const ids = caps.toolchainsInTransaction(db).map((t) => t.id);
							expect(
								ids.filter((id) => id === "web-blender.studio"),
							).toHaveLength(1);
							expect(ids).not.toContain("parametric3d.studio");
							expect(
								caps
									.toolchainExamplesInTransaction(db)
									.some((t) => t.id === "parametric3d.studio"),
							).toBe(false);
							const entries = caps
								.artifactsInTransaction(db)
								.map((a) => a.artifactRevisionId);
							expect(
								entries.filter((id) =>
									id.startsWith("artifact:web-blender.workspace"),
								),
							).toEqual(["artifact:web-blender.workspace@2"]);
							expect(
								entries.some((id) =>
									id.startsWith("artifact:parametric3d.workspace"),
								),
							).toBe(false);
							expect(() =>
								caps.resolveToolchainInTransaction(
									db,
									"toolchain:parametric3d.studio@10",
								),
							).toThrow();
							if (upgrade) {
								expect(
									caps.toolchainBindingInTransaction(
										db,
										"toolchain:parametric3d.studio@10",
										{ retained: true },
									)?.artifact?.revisionId,
								).toBe("artifact:parametric3d.workspace@2");
								expect(retiredModelDraft(db, "main")).toEqual(works[0]!);
								expect(retiredModelDraft(db, "discarded")).toBeNull();
							}
						});
						const legacy = "/api/web-blender/legacy";
						const list = async (conversation: string) =>
							(
								await (
									await h.request(legacy + "?conversation=" + conversation)
								).json()
							).rows;
						expect(await list("discarded")).toHaveLength(upgrade ? 2 : 0);
						if (!upgrade) continue;
						expect((await list("main"))[0]).toMatchObject({
							draft: true,
							id: works[0]!.id,
						});
						expect((await list("second"))[0]).toMatchObject({
							draft: true,
							id: works[1]!.id,
						});
						expect(await list("clean")).toHaveLength(2);
						const path =
							legacy +
							"/" +
							works[0]!.id +
							"?draft=true&version=3&conversation=";
						expect((await h.request(path + "second")).status).toBe(404);
						expect(await (await h.request(path + "main")).json()).toMatchObject(
							{ source: oldSource(60) },
						);
						const versions = legacy + "/" + oldIds[0];
						expect(await (await h.request(versions)).json()).toHaveLength(52);
						expect(
							await (await h.request(versions + "?version=1")).json(),
						).toMatchObject({ source: oldSource(1) });
						const reference = await (
							await h.request(legacy + "?reference=" + oldIds[0])
						).json();
						expect(reference.reference).toMatchObject({
							id: oldIds[0],
							version: 52,
						});
						const uri = "eumenes://parametric3d.model/" + oldIds[0];
						const resource = await (
							await h.request(
								"/api/resources/resolve?uri=" + encodeURIComponent(uri),
							)
						).json();
						expect(resource).toMatchObject({
							ok: true,
							resource: {
								adapterRef: "adapter:web-blender@1",
								targetRef: "old-" + oldIds[0],
								preview: "版52",
							},
						});
					} finally {
						await h.close();
					}
				}
			} finally {
				rmSync(directory, { recursive: true, force: true });
			}
		},
		20000,
	);
