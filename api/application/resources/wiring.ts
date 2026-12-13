import { appResources, legacyModelTarget } from "../../../apps/server";
import {
	createMarkdownResourceAdapter,
	type MarkdownService,
} from "../../domains/markdown";
import {
	createScratchResourceAdapter,
	SCRATCH_RESOURCE_KIND,
	type ScratchStore,
} from "../../domains/scratch";
import { sharedFiles } from "../scratch/scratch-composition";
import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../infrastructure/sqlite";
import {
	AGENT_REPORT_RESOURCE_PREFIX,
	createAgentReportResourceAdapter,
} from "../../domains/agent-runtime";
import { createBrowserResourceAdapter } from "../../domains/browser";
import type { Capabilities } from "../../domains/capabilities";
import {
	CODEX_RESOURCE_PREFIX,
	createCodexTasksResourceAdapter,
} from "../../domains/codex-tasks";
import { createComputeResourceAdapter } from "../../domains/compute";
import type { EventStore } from "../../domains/continuity";
import { CONVERSATION_DEFAULT_PRINCIPAL } from "../../domains/conversation/contracts";
import { createDrawingResourceAdapter } from "../../domains/excalidraw";
import { createImageResourceAdapter } from "../../domains/image";
import { createImageVectorizationResourceAdapter } from "../../domains/image-vectorization";
import {
	CODE_TASK_RESOURCE_KIND,
	createKanbanResourceAdapter,
	KANBAN_RESOURCE_PREFIX,
} from "../../domains/kanban";
import type { LarmPlayground } from "../../domains/larm";
import { createModel3dResourceAdapter } from "../../domains/model3d";
import { createParametric3dResourceAdapter } from "../../domains/parametric3d";
import { createMusicResourceAdapters } from "../../domains/music";
import { createOcrResourceAdapter } from "../../domains/ocr";
import {
	createPursuitReportResourceAdapter,
	PURSUIT_REPORT_RESOURCE_PREFIX,
} from "../../domains/pursuit";
import {
	combineKindAdapters,
	type ResourceKind,
} from "../../domains/resources";
import type { ShellService } from "../../domains/shell";
import { createUiCompositionResourceAdapter } from "../../domains/ui-compositions";
import {
	createWebResearchResourceAdapter,
	type WebResearchService,
} from "../../domains/web-research";
import { createResourceAccess } from "./access";
import { createEventResourceAdapter } from "./adapters/event";
import {
	createShellResourceAdapter,
	SHELL_RESOURCE_PREFIX,
} from "./adapters/shell";

/** The only conversation the application holds today (drawings and events are read in it). */
const CONVERSATIONS = ["main"] as const;

/**
 * The resource registry with every owner's adapter (spec resource-uri-implementation-plan-2026-10-25.md §3). A kind with several owners is combined by id prefix.
 */
export function buildResources(deps: {
	works?: PrototypeService;
	retireUiCompositions?: boolean;
	store: SqliteStore;
	capabilities: Pick<
		Capabilities,
		"resourceKindsInTransaction" | "producesInTransaction"
	>;
	gateway: () => LarmPlayground;
	events: Pick<EventStore, "eventInTransaction" | "logInTransaction">;
	webResearch: Pick<WebResearchService, "get">;
	shell?: Pick<ShellService, "runInTransaction" | "recentInTransaction">;
	scratch?: ScratchStore;
	personModel?: import("../../domains/resources").ResourceAdapter;
	markdown?: Pick<MarkdownService, "generated"> &
		Partial<Pick<MarkdownService, "noteSearch">>;
}) {
	const { store } = deps;
	const owner = CONVERSATION_DEFAULT_PRINCIPAL;
	const [track, playlist] = createMusicResourceAdapters({
		store,
		gateway: deps.gateway,
	});
	const codeTasks = combineKindAdapters(CODE_TASK_RESOURCE_KIND, [
		{
			prefix: KANBAN_RESOURCE_PREFIX,
			adapter: createKanbanResourceAdapter({ store }),
		},
		{
			prefix: CODEX_RESOURCE_PREFIX,
			adapter: createCodexTasksResourceAdapter({ store }),
		},
		...(deps.shell
			? [
					{
						prefix: SHELL_RESOURCE_PREFIX,
						adapter: createShellResourceAdapter({ store, shell: deps.shell }),
					},
				]
			: []),
	]);
	const webReport = createWebResearchResourceAdapter({
		store,
		get: (runId) => deps.webResearch.get(runId),
	});
	const reports = combineKindAdapters(webReport.kind, [
		{ prefix: "web-research", adapter: webReport },
		{
			prefix: AGENT_REPORT_RESOURCE_PREFIX,
			adapter: createAgentReportResourceAdapter({ store }),
		},
		{
			prefix: PURSUIT_REPORT_RESOURCE_PREFIX,
			adapter: createPursuitReportResourceAdapter(store),
		},
	]);
	const access = createResourceAccess({
		store,
		kinds: () =>
			store.read((db) =>
				deps.capabilities.resourceKindsInTransaction(db),
			) as ResourceKind[],
		adapters: [
			...appResources(store),
			...(deps.works ? [prototypeResource(deps.works)] : []),
			createImageResourceAdapter({ store }),
			createImageVectorizationResourceAdapter(store),
			track,
			playlist,
			createModel3dResourceAdapter({ store, owner }),
			createParametric3dResourceAdapter({ store, target: legacyModelTarget }),
			...(deps.personModel ? [deps.personModel] : []),
			createDrawingResourceAdapter({ store, conversationId: CONVERSATIONS[0] }),
			...(deps.retireUiCompositions
				? []
				: [createUiCompositionResourceAdapter({ store })]),
			createMarkdownResourceAdapter(
				store,
				(id) => !!deps.scratch?.get(id),
				deps.markdown?.generated,
				deps.markdown?.noteSearch,
			),
			...(deps.scratch ? [createScratchResourceAdapter(deps.scratch)] : []),
			reports,
			createComputeResourceAdapter({ store, owner }),
			createBrowserResourceAdapter({ store, owner, includeInteract: true }),
			createOcrResourceAdapter({ store }),
			codeTasks,
			createEventResourceAdapter({
				store,
				events: deps.events,
				conversationIds: (_db: Database) => CONVERSATIONS,
			}),
		],
	});
	return {
		access,
		/** What the dialogue reaches: the registry, the kinds each toolchain makes, and the shared files. */
		dialogue: {
			registry: access.registry,
			// Any toolchain may return a shared file it wrote (spec/server-scratch-cache-design-2026-11-07.md §3).
			producesInTransaction: (db: Database, toolchainId: string) => {
				const kinds = deps.capabilities.producesInTransaction(db, toolchainId);
				return deps.scratch && !kinds.includes(SCRATCH_RESOURCE_KIND)
					? [...kinds, SCRATCH_RESOURCE_KIND]
					: kinds;
			},
			...(deps.scratch ? { sharedFiles: sharedFiles(deps.scratch) } : {}),
		},
	};
}
export type Resources = ReturnType<typeof buildResources>;
import {
	prototypeResource,
	type PrototypeService,
} from "../../domains/prototype";
