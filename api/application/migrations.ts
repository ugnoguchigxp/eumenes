import { migrations as knowledgeMigrations } from "eumenes-skill-smith/sqlite";
import { migrations as googleAccountsMigrations } from "../domains/google-accounts";
import { migrations as pursuitMigrations } from "../domains/pursuit";
import { migrations as developmentSupervisionMigrations } from "../domains/development-supervision";
import { migrations as projectsMigrations } from "../domains/projects";
import { migrations as claudeCodeMigrations } from "../domains/claude-code";
import { migrations as webNoteMigrations } from "../domains/web-note";
import { migrations as kakudoMigrations } from "../domains/kakudo";
import { migrations as ocrMigrations } from "../domains/ocr";
import { migrations as computeMigrations } from "../domains/compute";
import { migrations as imageVectorizationMigrations } from "../domains/image-vectorization";
import { migrations as videoMigrations } from "../domains/video";
import { migrations as model3dMigrations } from "../domains/model3d";
import { migrations as browserMigrations } from "../domains/browser";
import { interactMigrations as browserInteractMigrations } from "../domains/browser";
import { migrations as interactPackageSql } from "eumenes-interact/sqlite";
import { migrations as excalidrawMigrations } from "../domains/excalidraw";
import { migrations as objectRecognitionMigrations } from "../domains/object-recognition";
import { migrations as imageMigrations } from "../domains/image";
import { imageGrantMigrations } from "../domains/prototype";
import { migrations as markdownMigrations } from "../domains/markdown";
import { migrations as uiCompositionsMigrations } from "../domains/ui-compositions";
import { migrations as pipelinesMigrations } from "../domains/pipelines";
import { migrations as collaborationMigrations } from "../domains/collaboration";
import { migrations as musicMigrations } from "../domains/music";
import type { Migration } from "../infrastructure/sqlite";
import { orderMigrations } from "../infrastructure/sqlite";
import { migrations as agentRuntimeMigrations } from "../domains/agent-runtime";
import { migrations as capabilitiesMigrations } from "../domains/capabilities";
import { migrations as codexTasksMigrations } from "../domains/codex-tasks";
import { migrations as continuityMigrations } from "../domains/continuity";
import { migrations as conversationMigrations } from "../domains/conversation";
import { migrations as dialogueMigrations } from "../domains/dialogue";
import { migrations as goalsMigrations } from "../domains/goals";
import { goalMigrations } from "eumenes-agency/agenda/runtime";
import { thoughtPlanMigrations } from "eumenes-thought-plan";
import { migrations as inferenceMigrations } from "../domains/inference";
import { migrations as liveVoiceMigrations } from "../domains/live-voice";
import {
	migrations as memoryMigrations,
	memoryReviewMigration,
	reviewApplicabilityMigration,
	reviewProtectionMigration,
} from "../domains/memory";
import {
	migrations as stewardMigrations,
	memoryReviewUnitMigration,
} from "../domains/steward";
import { migrations as shellMigrations } from "../domains/shell";
import { migrations as terminalsMigrations } from "../domains/terminals";
import { migrations as kanbanMigrations } from "../domains/kanban";
import { migrations as queueMigrations } from "../domains/queue";
import { retiredAppDevelopmentMigrations } from "./retired-app-development-migrations";
import { retiredModelingMigrations } from "./retired-modeling-migrations";
import { retireCanvasMigration } from "./toolchain/retire-canvas-migration";
import { retireComputeMigration } from "./compute/retire-compute-migration";
import {
	retiredCodingMigrations,
	retiredCodingSupervisionMigrations,
	retiredResearchRoutesMigrations,
	retiredRouterPackageMigrations,
	retiredScreenMigrations,
} from "./retired-migrations";
import { migrations as toolchainHistoryMigrations } from "../domains/toolchain-history";
import { migrations as schedulerMigrations } from "../domains/scheduler";
import { migrations as serviceTestsMigrations } from "../domains/service-tests";
import { migrations as settingsMigrations } from "../domains/settings";
import { migrations as monitoringMigrations } from "../domains/monitoring";
import { migrations as taskReportsMigrations } from "../domains/task-reports";
import { migrations as dotsMigrations } from "../domains/dots";
import { migrations as tasksMigrations } from "../domains/tasks";
import { migrations as timersMigrations } from "../domains/timers";
import { migrations as toolRuntimeMigrations } from "../domains/tool-runtime";
import { migrations as ttsDictionaryMigrations } from "../domains/tts-dictionary";
import { migrations as usageMigrations } from "../domains/usage";
import { appMigrations } from "../../apps/server";
import { migrations as voiceMigrations } from "../domains/voice-dialogue";
import { migrations as webResearchMigrations } from "../domains/web-research";
import { migrations as worldMigrations } from "../domains/world";
import { migrations as memoryPackageSql } from "eumenes-memory/sqlite";
import { migrations as worldPackageSql } from "eumenes-world-model/sqlite";

/**
 * The positional order the databases deployed before 2026-10-10 were built in. Row N of the old
 * `schema_migrations` table means `legacyOrder[N - 1]`. FROZEN: never reorder, insert into, or
 * edit this list (the golden test pins it). Anything added later is NOT listed here; it declares
 * `after` instead.
 */
export const legacyOrder: readonly string[] = [
	"conversation/0001-init",
	"dialogue/0001-init",
	"voice-dialogue/0001-init",
	"queue/0001-init",
	"scheduler/0001-init",
	"dialogue/0002-queue-link",
	"voice-dialogue/0002-sequence",
	// The earlier bookmark-style continuity domain was retired; its slot stays a no-op and its
	// old tables are left untouched. The new `continuity` domain has its own tables.
	"continuity-legacy/0001-retired",
	"settings/0001-init",
	"inference/0001-init",
	"settings/0002-epochs",
	"inference/0002-parents",
	"inference/0003-diagnostics",
	"tts-dictionary/0001-init",
	"conversation/0002-avatar-motion",
	"conversation/0003-answer-delivery",
	"continuity/0001-init",
	"memory/0001-init",
	"memory-package/0001",
	"memory-package/0002",
	"memory-package/0003",
	"memory-package/0004",
	"service-tests/0001-init",
	"memory-package/0005",
	"web-research/0001-init",
	"memory-package/0006",
	"capabilities/0001-init",
	"tool-runtime/0001-init",
	"agent-runtime/0001-init",
	"inference/0004-control",
	"dialogue/0003-agent-link",
	"conversation/0004-outbox",
	"goals/0001-init",
	"tasks/0001-init",
	"conversation/0005-retraction",
	"goals/0002-operation",
	"capabilities/0002-learned",
	"agent-runtime/0002-acquisition",
	"research-routes/0001-init",
	"web-research/0002-attempt-timeout",
	"tool-runtime/0002-route-grant",
	"tool-runtime/0003-supersede",
	"world-package/0001",
	"world-package/0002",
	"world-package/0003",
	"world-package/0004",
	"world-package/0005",
	"world-package/0006",
	"world-package/0007",
	"world/0001-host-state",
	"world/0002-lifecycle",
	"world/0003-usage",
	"timers/0001-init",
	"agent-runtime/0003-action-result",
	"tool-runtime/0004-action",
	"coding/0001-init",
	"world/0004-guard",
	"dialogue/0004-world-state",
	"inference/0005-background-control",
	"task-reports/0001-init",
	"coding-supervision/0001-init",
	"world/0005-extraction",
	"world/0006-runtime",
	"world/0007-gap-task",
];

const retiredContinuityMigration: Migration = {
	id: "continuity-legacy/0001-retired",
	sql: "SELECT 1",
};

/**
 * A package's migrations are an ordered list without names: they are named by position. The
 * ones deployed before the freeze keep their implicit place in `legacyOrder`; a later one runs
 * after the package migration before it.
 */
function packageMigrations(
	owner: string,
	sqls: readonly string[],
	firstAfter: readonly string[] = [],
): Migration[] {
	const ids = sqls.map((_, i) => `${owner}/${String(i + 1).padStart(4, "0")}`);
	return sqls.map((sql, i) => {
		const id = ids[i] as string;
		return legacyOrder.includes(id)
			? { id, sql }
			: { id, sql, after: i === 0 ? [...firstAfter] : [ids[i - 1] as string] };
	});
}

/** Every migration of the product, in no meaningful order. */
const catalog: readonly Migration[] = [
	...pursuitMigrations,
	...webNoteMigrations,
	...kakudoMigrations,
	...claudeCodeMigrations,
	...developmentSupervisionMigrations,
	...projectsMigrations,
	{
		id: "application/0001-project-storage",
		after: [
			"projects/0016-conversation-notices",
			"development-supervision/0003-project",
		],
		sql: `CREATE TABLE eumenes_store_links(
			name TEXT PRIMARY KEY, identity TEXT NOT NULL, migrated INTEGER NOT NULL DEFAULT 0, decision TEXT
		);`,
	},
	...liveVoiceMigrations,
	retiredContinuityMigration,
	...conversationMigrations,
	...dialogueMigrations,
	...voiceMigrations,
	...queueMigrations,
	...knowledgeMigrations.map((migration, i) => ({
		...migration,
		after: [i ? knowledgeMigrations[i - 1]!.id : "queue/0001-init"],
	})),
	...terminalsMigrations,
	...shellMigrations,
	...kanbanMigrations,
	...codexTasksMigrations,
	...schedulerMigrations,
	...settingsMigrations,
	...monitoringMigrations,
	...inferenceMigrations,
	...ttsDictionaryMigrations,
	...continuityMigrations,
	...memoryMigrations,
	memoryReviewMigration,
	reviewApplicabilityMigration,
	reviewProtectionMigration,
	...stewardMigrations,
	memoryReviewUnitMigration,
	...packageMigrations("memory-package", memoryPackageSql),
	...serviceTestsMigrations,
	...musicMigrations,
	...imageMigrations,
	...imageGrantMigrations,
	...uiCompositionsMigrations,
	...retiredModelingMigrations,
	...markdownMigrations,
	...pipelinesMigrations,
	...retiredAppDevelopmentMigrations,
	retireCanvasMigration,
	...collaborationMigrations,
	...excalidrawMigrations,
	...objectRecognitionMigrations,
	...ocrMigrations,
	...model3dMigrations,
	...videoMigrations,
	...computeMigrations,
	retireComputeMigration,
	...imageVectorizationMigrations,
	...browserMigrations,
	...packageMigrations("interact-package", interactPackageSql, [
		browserMigrations.at(-1)!.id,
	]),
	...browserInteractMigrations,
	...webResearchMigrations,
	...capabilitiesMigrations,
	...toolRuntimeMigrations,
	...agentRuntimeMigrations,
	...goalsMigrations,
	...goalMigrations,
	// The ledger of the goal thought plans (eumenes-thought-plan): every stage's input and output. The package
	// orders its own migrations; the first comes after the goal ledger it records turns for.
	...thoughtPlanMigrations.map((migration) =>
		migration.after?.length
			? migration
			: { ...migration, after: [goalMigrations.at(-1)!.id] },
	),
	...tasksMigrations,
	...dotsMigrations,
	...retiredResearchRoutesMigrations,
	...toolchainHistoryMigrations,
	...retiredRouterPackageMigrations,
	...packageMigrations("world-package", worldPackageSql),
	...worldMigrations,
	...timersMigrations,
	...retiredScreenMigrations,
	...retiredCodingMigrations,
	...taskReportsMigrations,
	...retiredCodingSupervisionMigrations,
	...googleAccountsMigrations,
	...usageMigrations,
	...appMigrations,
];

/**
 * Legacy migrations depend on their predecessor in `legacyOrder`, which reproduces the
 * deployed order exactly. Every other migration must declare `after` itself.
 */
function resolve(all: readonly Migration[]): Migration[] {
	const byId = new Map(all.map((m) => [m.id, m]));
	if (byId.size !== all.length) throw new Error("migration_duplicate_id");
	const legacy = legacyOrder.map((id, i) => {
		const m = byId.get(id);
		if (!m) throw new Error(`migration_legacy_missing:${id}`);
		const previous = legacyOrder[i - 1];
		return { ...m, after: m.after ?? (previous ? [previous] : []) };
	});
	const added = all
		.filter((m) => !legacyOrder.includes(m.id))
		.map((m) => {
			if (!m.after?.length) throw new Error(`migration_after_required:${m.id}`);
			return { ...m, after: [...m.after, legacyOrder.at(-1)!] };
		});
	return orderMigrations([...legacy, ...added]);
}

/** Everything, ordered topologically (for the frozen part: exactly the legacy order). */
export const migrations: readonly Migration[] = resolve(catalog);
