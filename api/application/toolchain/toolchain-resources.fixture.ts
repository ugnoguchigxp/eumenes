import { createParametric3dResourceAdapter } from "../../domains/parametric3d";
import { appResources, legacyModelTarget } from "../../../apps/server";
import { createMarkdownResourceAdapter } from "../../domains/markdown";
import { createScratchResourceAdapter } from "../../domains/scratch";
import type { HarnessOptions } from "./toolchain-harness-options.fixture";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { Capabilities } from "../../domains/capabilities";
import { createResourceAccess } from "../resources/access";
import { createImageResourceAdapter } from "../../domains/image";
import { createComputeResourceAdapter } from "../../domains/compute";
import { CONVERSATION_DEFAULT_PRINCIPAL } from "../../domains/conversation/contracts";
import { createImageVectorizationResourceAdapter } from "../../domains/image-vectorization";
import { createMusicResourceAdapters } from "../../domains/music";
import { createPursuitReportResourceAdapter } from "../../domains/pursuit";
import type { ResourceKind } from "../../domains/resources";
export function fixtureResources(
	store: SqliteStore,
	capabilities: Capabilities,
	options: HarnessOptions,
	image: unknown,
	music: unknown,
	generated?: Parameters<typeof createMarkdownResourceAdapter>[2],
	noteSearch?: Parameters<typeof createMarkdownResourceAdapter>[3],
) {
	const resources = options.resources
		? createResourceAccess({
				store,
				kinds: () =>
					store.read((db) =>
						capabilities.resourceKindsInTransaction(db),
					) as ResourceKind[],
				adapters: [
					...appResources(store),
					createParametric3dResourceAdapter({
						store,
						target: legacyModelTarget,
					}),
					...(options.works ? [options.works.resource] : []),
					createPursuitReportResourceAdapter(store),
					createComputeResourceAdapter({
						store,
						owner: CONVERSATION_DEFAULT_PRINCIPAL,
					}),
					...(options.markdown
						? [
								createMarkdownResourceAdapter(
									store,
									(id) => !!options.scratch?.get(id),
									generated,
									noteSearch,
								),
							]
						: []),
					...(options.scratch
						? [createScratchResourceAdapter(options.scratch)]
						: []),
					...(image ? [createImageResourceAdapter({ store })] : []),
					...(options.imageVectorization
						? [createImageVectorizationResourceAdapter(store)]
						: []),
					...(music
						? createMusicResourceAdapters({
								store,
								gateway: options.musicGateway!,
							})
						: []),
				],
			})
		: undefined;
	return resources;
}
