import { join } from "node:path";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import { seedModels } from "../../domains/parametric3d/test/archive.fixture";
import { seedModelSessions } from "../../domains/dialogue/test/retired-models.fixture";
import {
	createCapabilities,
	capabilityBundleV1,
	bundleFiles,
	dormantBundleFile,
} from "../../domains/capabilities";
import { offlineBundleHost } from "../toolchain/toolchain-adapters";
import { appBackends } from "../../../apps/server";

// Build the last shipped pair in an empty test directory. No user database or settings.
export async function seedModelUpgrade(directory: string) {
	const skip = new Set([
		"capabilities/0015-retire-parametric-models",
		"capabilities/0016-retire-kanban",
		"capabilities/0017-retire-web-research",
		"dialogue/0063-retire-parametric-models",
		"web-blender/0002-library",
	]);
	const store = openStore(
		join(directory, "db"),
		migrations.filter((m) => !skip.has(m.id)),
	);
	try {
		const caps = createCapabilities(
			store,
			new Set([...appBackends, "parametric3d"]),
			{ bundleHost: offlineBundleHost },
		);
		const old = capabilityBundleV1.parse(
			bundleFiles().find((b) => b.name === "web-blender.bundle.json")?.raw,
		);
		return await store.write((db) => {
			for (const bundle of [
				dormantBundleFile("parametric3d"),
				{
					...old,
					definitions: old.definitions.filter((d) => d.revision === 1),
					bindings: old.bindings?.filter((d) => d.revision === 1),
					artifacts: old.artifacts?.filter((d) => d.revision === 1),
				},
			]) {
				const result = caps.importBundleInTransaction(
					db,
					bundle,
					offlineBundleHost(),
				);
				if (result.issues.length)
					throw Error(JSON.stringify(result.issues).slice(0, 500));
			}
			const works = seedModels(db);
			seedModelSessions(db, works);
			return works;
		});
	} finally {
		await store.close();
	}
}
