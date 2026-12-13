import {
	createBlenderAdapter,
	describeBlender,
} from "./web-blender/application/adapter";
import {
	adapterRef as blenderRef,
	createBlenderResource,
} from "./web-blender/application/resource";
import { migrations as blenderMigrations } from "./web-blender/domain";
import { registerBlender } from "./web-blender/application/routes";
export const legacyModelTarget = (id: string) => ({
	adapterRef: blenderRef,
	targetRef: "old-" + id,
});
export const appResources = (store: SqliteStore) => [
	createBlenderResource(store),
];
export const appRoutes = (
	store: SqliteStore,
	models?: import("./contracts").ModelArchive,
) => ({
	mount: (app: import("hono").Hono) => registerBlender(app, store, models),
});
import type { ObservedSources } from "../api/domains/memory";
import type { CancellablePlanningInference } from "../api/domains/inference";
import type { QueueService } from "../api/domains/queue";
import type { DomainAdapter } from "../api/domains/tool-runtime";
import type { SqliteStore } from "../api/infrastructure/sqlite";
import {
	CHESS_ADAPTER_REF,
	CHESS_RESULT_SOURCE,
	createChessAdapter,
	describeChessAdapter,
} from "./chess/application/chess-adapter";
import { migrations as chessMigrations } from "./chess/domain";
import type { AppDialogue, RecordObservedResult } from "./contracts";
import {
	createDropDuelAdapter,
	describeDropDuelAdapter,
	DROP_DUEL_ADAPTER_REF,
} from "./drop-duel/application/drop-duel-adapter";
import { migrations as dropDuelMigrations } from "./drop-duel/domain";
import {
	createOthelloAdapter,
	describeOthelloAdapter,
	OTHELLO_ADAPTER_REF,
	OTHELLO_RESULT_SOURCE,
} from "./othello/application/othello-adapter";
import { migrations as othelloMigrations } from "./othello/domain";

export type { AppDialogue, RecordObservedResult } from "./contracts";

/**
 * The apps on Eumenes, as the host's server sees them. The host names no app: it takes the apps' migrations,
 * backends, adapters and observed-result sources from here only (their tool input validators: `schemas.ts`).
 */

/** The apps' tables, after the host's own migrations. */
export const appMigrations = [
	...blenderMigrations,
	...othelloMigrations,
	...chessMigrations,
	...dropDuelMigrations,
];

/** The backends the apps' bundles run on; always enabled (the apps need no optional host service). */
export const appBackends = [
	"othello",
	"chess",
	"drop-duel",
	"web-blender",
] as const;

/** The apps' adapters as the bundle host checks them before any adapter exists. */
export const appAdapterDescriptions: Array<
	Pick<DomainAdapter, "ref" | "describe">
> = [
	{ ref: blenderRef, describe: describeBlender },
	{ ref: OTHELLO_ADAPTER_REF, describe: describeOthelloAdapter },
	{ ref: CHESS_ADAPTER_REF, describe: describeChessAdapter },
	{ ref: DROP_DUEL_ADAPTER_REF, describe: describeDropDuelAdapter },
];

/** The sources of results memory keeps from the apps' screens, with the label their evidence is shown under. */
export const appObservedSources: ObservedSources = new Map([
	["web-blender", "Web Blender の作品"],
	[OTHELLO_RESULT_SOURCE, "オセロの終局結果"],
	[CHESS_RESULT_SOURCE, "チェスの終局結果"],
]);

/** What the host passes to the apps once it exists. */
export type AppHostPorts = {
	models?: import("./contracts").ModelArchive;
	/** The conversation's notice input, once the dialogue exists (absent: nothing is told). */
	dialogue?: () => AppDialogue | undefined;
	recordObservedResult?: RecordObservedResult;
};
type AppPorts = AppHostPorts & {
	/** The writer, queue and inference the conversation's own moves use (absent: only the search AIs play). */
	store?: SqliteStore;
	queue?: QueueService;
	inference?: CancellablePlanningInference;
};

/** The apps' adapters. The games tell the screen's moves and phases through the same notice input. */
export const createAppAdapters = (ports: AppPorts): DomainAdapter[] => [
	createBlenderAdapter(ports),
	createOthelloAdapter(ports),
	createChessAdapter(ports),
	createDropDuelAdapter({ dialogue: ports.dialogue }),
];
