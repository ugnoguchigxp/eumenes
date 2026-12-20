import { initialSyncMigration } from "./initial-sync";
import { workingSetMigration } from "./working-set";
import { reviewMigration } from "./reviews";
import { consolidationMigration } from "./consolidation";
import { documentsMigration } from "./documents";
import type { Migration } from "../../../infrastructure/sqlite";
import { extractionMigration } from "./extraction";
import { extractionHoldMigration } from "./extraction-hold";
import {
	extractionStewardMigration,
	forgetOriginMigration,
} from "./extraction-steward";
import { gapTaskMigration } from "./gap-task";
import { guardMigration } from "./guard";
import { hostStateMigration } from "./index";
import { lifecycleMigration } from "./lifecycle";
import { runtimeMigration } from "./runtime";
import { usageMigration } from "./usage";

/** Host-owned World tables; the SQL in the sibling files is frozen once deployed. */
export const migrations: readonly Migration[] = [
	{ id: "world/0001-host-state", sql: hostStateMigration },
	{ id: "world/0002-lifecycle", sql: lifecycleMigration },
	{ id: "world/0003-usage", sql: usageMigration },
	{ id: "world/0004-guard", sql: guardMigration },
	{ id: "world/0005-extraction", sql: extractionMigration },
	{ id: "world/0006-runtime", sql: runtimeMigration },
	{ id: "world/0007-gap-task", sql: gapTaskMigration },
	{
		id: "world/0008-extraction-hold",
		after: ["world/0007-gap-task"],
		sql: extractionHoldMigration,
	},
	{
		id: "world/0009-extraction-steward",
		after: ["world/0008-extraction-hold"],
		sql: extractionStewardMigration,
	},
	{
		id: "world/0010-forget-origin",
		after: ["world/0009-extraction-steward"],
		sql: forgetOriginMigration,
	},
	{
		id: "world/0011-documents",
		after: ["world/0010-forget-origin"],
		sql: documentsMigration,
	},
	{
		id: "world/0012-initial-source-sync",
		after: ["world/0011-documents"],
		sql: initialSyncMigration,
	},
	{
		id: "world/0013-working-set",
		after: ["world/0012-initial-source-sync"],
		sql: workingSetMigration,
	},
	{
		id: "world/0014-review",
		after: ["world/0013-working-set"],
		sql: reviewMigration,
	},
	{
		id: "world/0015-consolidation",
		after: ["world/0014-review"],
		sql: consolidationMigration,
	},
];
