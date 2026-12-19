import { discoveryMigration } from "./discovery";
import { initiativeMigration } from "./initiative";
import { reportMigration } from "./reports";
import { developmentMigration } from "./development";
import { retireModeling, retireModelingPersonPipeline } from "./retired-models";
import { forgetHiddenMigration } from "./forget-hidden";
import { curiosityRevisionMigration, curiosityMigration } from "./curiosity";
import {
	workIntakeMigration,
	workArgumentMemoryMigration,
} from "./work-intake";
import { sessionMessagesMigration } from "./session-messages";
import { specialistAdoptionMigration } from "./answer-adoption";
import { memoryRefsMigration } from "./memory-refs";
import { dropRetiredTodosMigration } from "./retired-todos";
import {
	assignmentImagesMigration,
	generatedImagesMigration,
} from "./generated-images";
import {
	agencyMigration,
	dispatchClockMigration,
	agencyActionsMigration,
	agencyNotesMigration,
	legacyAgencyPresenceMigration,
	agencyPresenceMigration,
	activeRunsIndexMigration,
	dropLegacyPresenceMigration,
	agencyRefusalsMigration,
} from "./agency";
import { specialistObservationsMigration } from "./specialist-observations";
import { collaborationStateMigration } from "./collaboration-state";
import { agencyObservationsMigration } from "./agency-observations";
import { intentAnswerRouteMigration, intentJudgmentsMigration } from "./intent";
import type { Database } from "bun:sqlite";
import {
	confirmationTargetLabelMigration,
	confirmationWordsMigration,
	confirmationTargetMigration,
	workMigration,
	workNoticesMigration,
	workOriginsMigration,
	workRefsMigration,
} from "./work";
import {
	confirmationRefsMigration,
	resourcesMigration,
	resourceAttachedMigration,
	runViewingResourceMigration,
	workLinksMigration,
} from "./resources";
import type { Migration } from "../../../infrastructure/sqlite";
import {
	continuationConditionsMigration,
	continuationStepsMigration,
	continuationsMigration,
	retainedToolchainsMigration,
	retireContinuationsMigration,
} from "./retired";
import type { Run } from "../contracts";
import type { AnswerAdoption } from "../../inference";
import { specialistEventsMigration, specialistMigration } from "./specialist";
import { specialistAskedMigration } from "./specialist-asks";
import {
	commandInteractionsMigration,
	questionChoicesMigration,
} from "./interactions";
export const migration = `
CREATE TABLE dialogue_runs (
 id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, conversation_id TEXT NOT NULL REFERENCES conversations(id),
 utterance_id TEXT, status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed','cancelled','interrupted')),
 revision INTEGER NOT NULL, input_message_id TEXT NOT NULL REFERENCES messages(id), answer_message_id TEXT REFERENCES messages(id),
 error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX dialogue_utterance_once ON dialogue_runs(utterance_id) WHERE utterance_id IS NOT NULL;
CREATE INDEX dialogue_runs_conversation ON dialogue_runs(conversation_id, created_at);
`;
/** Appended after the voice migration; links runs to queue jobs and schedules. */
export const queueLinkMigration = `
ALTER TABLE dialogue_runs ADD COLUMN job_id TEXT;
ALTER TABLE dialogue_runs ADD COLUMN deadline_at TEXT;
ALTER TABLE dialogue_runs ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE dialogue_runs ADD COLUMN schedule_id TEXT;
ALTER TABLE dialogue_runs ADD COLUMN occurrence_id TEXT;
ALTER TABLE dialogue_runs ADD COLUMN seq INTEGER NOT NULL DEFAULT 0;
UPDATE dialogue_runs SET seq = rowid;
CREATE UNIQUE INDEX dialogue_runs_seq ON dialogue_runs(seq);
CREATE INDEX dialogue_runs_conversation_seq ON dialogue_runs(conversation_id, seq);
`;
export const agentLinkMigration = `ALTER TABLE dialogue_runs ADD COLUMN agent_task_id TEXT;`;
/** P3-08: whether World was read for the run ('used') or refused it ('blocked'). Frozen once deployed; dropped by `worldStateDropMigration`. */
export const worldStateMigration = `ALTER TABLE dialogue_runs ADD COLUMN world_state TEXT CHECK (world_state IN ('used','blocked'));`;
/** Nothing writes `world_state` any more (the conversation gets no World slice), so the column goes. */
const worldStateDropMigration = `ALTER TABLE dialogue_runs DROP COLUMN world_state;`;
export const pinnedToolchainMigration = `ALTER TABLE dialogue_runs ADD COLUMN pinned_toolchain_id TEXT;`;
export const announcementMigration = `ALTER TABLE dialogue_runs ADD COLUMN announcement TEXT;`;
type Announcement = { key: string; text: string };
function announcements(value: unknown): Announcement[] {
	return typeof value === "string" ? (JSON.parse(value) as Announcement[]) : [];
}
export function saveAnnouncement(
	db: Database,
	runId: string,
	revision: number,
	key: string,
	text: string,
) {
	const row = db
		.query(
			"SELECT announcement FROM dialogue_runs WHERE id=? AND revision=? AND status='running'",
		)
		.get(runId, revision) as { announcement: string | null } | null;
	if (!row) throw new Error("run_changed");
	const notices = announcements(row.announcement);
	if (notices.some((notice) => notice.key === key)) return;
	notices.push({ key, text });
	if (notices.map((notice) => notice.text).join("\n").length > 65536)
		throw new Error("chat_output_too_large");
	if (
		db
			.query(
				"UPDATE dialogue_runs SET announcement=? WHERE id=? AND revision=? AND status='running'",
			)
			.run(JSON.stringify(notices), runId, revision).changes !== 1
	)
		throw new Error("run_changed");
}
export * from "./specialist";
export * from "./forget-hidden";
export * from "./memory-refs";
export * from "./session-messages";
export function linkAnswer(
	db: Database,
	runId: string,
	jobId: string,
	deadlineAt?: string,
) {
	if (
		db
			.query(
				"UPDATE dialogue_runs SET job_id=?, deadline_at=COALESCE(?,deadline_at) WHERE id=? AND status IN ('queued','running')",
			)
			.run(jobId, deadlineAt ?? null, runId).changes !== 1
	)
		throw new Error("run_changed");
}
const columns = "*";
function map(row: Record<string, unknown>): Run {
	return {
		id: row.id as string,
		agentTaskId: (row.agent_task_id as string | null | undefined) ?? null,
		requestId: row.request_id as string,
		conversationId: row.conversation_id as string,
		utteranceId: row.utterance_id as string | null,
		status: row.status as Run["status"],
		revision: row.revision as number,
		inputMessageId: row.input_message_id as string,
		answerMessageId: row.answer_message_id as string | null,
		announcement:
			announcements(row.announcement)
				.map((notice) => notice.text)
				.join("\n") || null,
		error: row.error as string | null,
		jobId: row.job_id as string | null,
		deadlineAt: row.deadline_at as string | null,
		deadlineFixed:
			row.deadline_fixed === undefined ? true : !!row.deadline_fixed,
		sourceKind: row.source_kind as Run["sourceKind"],
		pinnedToolchainId:
			(row.pinned_toolchain_id as string | null | undefined) ?? null,
		...(typeof row.artifact_open_revision_id === "string"
			? { artifactOpenRevisionId: row.artifact_open_revision_id }
			: {}),
		scheduleId: row.schedule_id as string | null,
		occurrenceId: row.occurrence_id as string | null,
		specialistSessionId:
			(row.specialist_session_id as string | null | undefined) ?? null,
		createdAt: row.created_at as string,
		updatedAt: row.updated_at as string,
	};
}
export function byId(db: Database, id: string): Run | null {
	const row = db
		.query(`SELECT ${columns} FROM dialogue_runs WHERE id = ?`)
		.get(id);
	return row ? map(row as Record<string, unknown>) : null;
}

/** The conversation's newest runs but `excludeRunId`, newest first (the read tools' records of runs). */
export function recentRuns(
	db: Database,
	conversationId: string,
	excludeRunId: string,
	limit: number,
): Run[] {
	return (
		db
			.query(
				`SELECT ${columns} FROM dialogue_runs WHERE conversation_id = ? AND id <> ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
			)
			.all(conversationId, excludeRunId, limit) as Record<string, unknown>[]
	).map((row) => map(row));
}

export function latestUserRunForSession(
	db: Database,
	conversationId: string,
	sessionId: string,
) {
	return (
		db
			.query<{ id: string }, [string, string]>(
				"SELECT id FROM dialogue_runs WHERE conversation_id=? AND specialist_session_id=? AND source_kind IN ('manual','voice') ORDER BY seq DESC LIMIT 1",
			)
			.get(conversationId, sessionId)?.id ?? null
	);
}
/** The conversation of the newest run: the one the user talked in last. */
export function latestConversationId(db: Database): string | null {
	const row = db
		.query(
			"SELECT conversation_id AS id FROM dialogue_runs ORDER BY created_at DESC, rowid DESC LIMIT 1",
		)
		.get() as { id: string } | null;
	return row?.id ?? null;
}
export function byRequest(db: Database, id: string): Run | null {
	const row = db
		.query(`SELECT ${columns} FROM dialogue_runs WHERE request_id = ?`)
		.get(id);
	return row ? map(row as Record<string, unknown>) : null;
}
export function byUtterance(db: Database, id: string): Run | null {
	const row = db
		.query(`SELECT ${columns} FROM dialogue_runs WHERE utterance_id = ?`)
		.get(id);
	return row ? map(row as Record<string, unknown>) : null;
}
export function listRuns(db: Database, conversationId: string): Run[] {
	return (
		db
			.query(
				`SELECT ${columns} FROM dialogue_runs WHERE conversation_id = ? ORDER BY seq`,
			)
			.all(conversationId) as Record<string, unknown>[]
	).map(map);
}
/** The newest run made for an input message (an edited message has one per send). */
export function latestRunOfMessage(
	db: Database,
	messageId: string,
): Run | null {
	const row = db
		.query(
			`SELECT ${columns} FROM dialogue_runs WHERE input_message_id = ? ORDER BY seq DESC LIMIT 1`,
		)
		.get(messageId);
	return row ? map(row as Record<string, unknown>) : null;
}
/** True when the user said something after the run: a later typed or spoken input of the conversation. */
export function userInputAfter(db: Database, run: Run): boolean {
	return !!db
		.query(
			"SELECT 1 FROM dialogue_runs WHERE conversation_id = ? AND seq > (SELECT seq FROM dialogue_runs WHERE id = ?) AND input_message_id <> ? AND source_kind IN ('manual','voice') LIMIT 1",
		)
		.get(run.conversationId, run.id, run.inputMessageId);
}
export function insert(db: Database, run: Run) {
	db.query(
		"INSERT INTO dialogue_runs (id,request_id,conversation_id,utterance_id,status,revision,input_message_id,answer_message_id,error,job_id,deadline_at,source_kind,schedule_id,occurrence_id,seq,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(seq),0)+1 FROM dialogue_runs),?,?)",
	).run(
		run.id,
		run.requestId,
		run.conversationId,
		run.utteranceId,
		run.status,
		run.revision,
		run.inputMessageId,
		run.answerMessageId,
		run.error,
		run.jobId,
		run.deadlineAt,
		run.sourceKind,
		run.scheduleId,
		run.occurrenceId,
		run.createdAt,
		run.updatedAt,
	);
}
const RUN_UPDATE =
	"UPDATE dialogue_runs SET status=?,revision=revision+1,updated_at=?,error=?,answer_message_id=COALESCE(?,answer_message_id)";
const RUN_FENCE =
	"WHERE id=? AND revision=? AND status IN ('queued','running')";
const UPDATE_RUN = `${RUN_UPDATE} ${RUN_FENCE}`;
const ADOPT_RUN = `${RUN_UPDATE},answer_adoption=? ${RUN_FENCE}`;
/** A run that goes on (claimed, or queued again for another attempt). */
export function transition(
	db: Database,
	id: string,
	revision: number,
	status: "queued" | "running",
	now: string,
	error: string | null = null,
): boolean {
	return (
		db.query(UPDATE_RUN).run(status, now, error, null, id, revision).changes ===
		1
	);
}
/** A run that ends. Only `endRun` calls this: the exchange and the steward must hear of the end in the same transaction. */
export function endTransition(
	db: Database,
	id: string,
	revision: number,
	status: "completed" | "failed" | "cancelled" | "interrupted",
	now: string,
	error: string | null,
	answerMessageId: string | null,
	adoption: AnswerAdoption | null = null,
): boolean {
	if (adoption)
		return (
			db
				.query(ADOPT_RUN)
				.run(
					status,
					now,
					error,
					answerMessageId,
					JSON.stringify(adoption),
					id,
					revision,
				).changes === 1
		);
	return (
		db.query(UPDATE_RUN).run(status, now, error, answerMessageId, id, revision)
			.changes === 1
	);
}

/** Attach the display request in the same transaction as the run's completion. */
export function saveRunArtifactOpen(
	db: Database,
	runId: string,
	artifactRevisionId: string,
) {
	const result = db
		.query(
			"UPDATE dialogue_runs SET artifact_open_revision_id=? WHERE id=? AND status='completed' AND artifact_open_revision_id IS NULL",
		)
		.run(artifactRevisionId, runId);
	if (result.changes !== 1) throw new Error("run_changed");
}

/** Runs without a queue job predate the queue: they are interrupted, and returned (as they were) so the end can be recorded. */
export function interruptUnfinished(db: Database, now: string): Run[] {
	const runs = (
		db
			.query(
				"SELECT * FROM dialogue_runs WHERE status IN ('queued','running') AND job_id IS NULL",
			)
			.all() as Record<string, unknown>[]
	).map(map);
	db.query(
		"UPDATE dialogue_runs SET status='interrupted',revision=revision+1,updated_at=?,error='backend_restarted' WHERE status IN ('queued','running') AND job_id IS NULL",
	).run(now);
	return runs;
}

export function unfinishedAgentRuns(db: Database): Run[] {
	return (
		db
			.query(
				"SELECT * FROM dialogue_runs WHERE agent_task_id IS NOT NULL AND status IN ('queued','running')",
			)
			.all() as Record<string, unknown>[]
	).map(map);
}

/** Named migrations of this domain; the SQL above is frozen once deployed. */
export const migrations: readonly Migration[] = [
	{ id: "dialogue/0001-init", sql: migration },
	{ id: "dialogue/0002-queue-link", sql: queueLinkMigration },
	{ id: "dialogue/0003-agent-link", sql: agentLinkMigration },
	{ id: "dialogue/0004-world-state", sql: worldStateMigration },
	{
		id: "dialogue/0005-command-interactions",
		sql: commandInteractionsMigration,
		after: ["dialogue/0004-world-state"],
	},
	{
		id: "dialogue/0006-interaction-choices",
		sql: questionChoicesMigration,
		after: ["dialogue/0005-command-interactions"],
	},
	{
		id: "dialogue/0007-drop-world-state",
		sql: worldStateDropMigration,
		after: ["dialogue/0006-interaction-choices"],
	},
	{
		id: "dialogue/0008-specialist-sessions",
		sql: specialistMigration,
		after: ["dialogue/0007-drop-world-state"],
	},
	{
		id: "dialogue/0009-announcement",
		sql: announcementMigration,
		after: ["dialogue/0008-specialist-sessions"],
	},
	{
		id: "dialogue/0010-specialist-events",
		sql: specialistEventsMigration,
		after: ["dialogue/0009-announcement"],
	},
	{
		id: "dialogue/0011-retained-toolchains",
		sql: retainedToolchainsMigration,
		after: ["dialogue/0010-specialist-events"],
	},
	{
		id: "dialogue/0012-deadline-policy",
		after: ["dialogue/0011-retained-toolchains"],
		sql: "ALTER TABLE dialogue_runs ADD COLUMN deadline_fixed INTEGER NOT NULL DEFAULT 1;",
	},
	{
		id: "dialogue/0013-continuations",
		after: ["dialogue/0012-deadline-policy"],
		sql: continuationsMigration,
	},
	{
		id: "dialogue/0014-continuation-conditions",
		after: ["dialogue/0013-continuations"],
		sql: continuationConditionsMigration,
	},
	{
		id: "dialogue/0015-continuation-steps",
		after: ["dialogue/0014-continuation-conditions"],
		sql: continuationStepsMigration,
	},
	{
		id: "dialogue/0016-pinned-toolchain",
		after: ["dialogue/0015-continuation-steps"],
		sql: pinnedToolchainMigration,
	},
	{
		id: "dialogue/0017-work",
		after: ["dialogue/0016-pinned-toolchain"],
		sql: workMigration,
	},
	{
		id: "dialogue/0018-prefix-digest",
		after: ["dialogue/0017-work"],
		sql: "ALTER TABLE dialogue_runs ADD COLUMN prefix_digest TEXT;",
	},
	{
		id: "dialogue/0019-retire-continuations",
		after: ["dialogue/0018-prefix-digest"],
		sql: retireContinuationsMigration,
	},
	{
		id: "dialogue/0020-work-origins",
		after: ["dialogue/0019-retire-continuations"],
		sql: workOriginsMigration,
	},
	{
		id: "dialogue/0021-work-refs",
		after: ["dialogue/0020-work-origins"],
		sql: workRefsMigration,
	},
	{
		id: "dialogue/0022-resources",
		after: ["dialogue/0021-work-refs"],
		sql: resourcesMigration,
	},
	{
		id: "dialogue/0023-work-links",
		after: ["dialogue/0022-resources"],
		sql: workLinksMigration,
	},
	{
		id: "dialogue/0024-confirmation-refs",
		after: ["dialogue/0023-work-links"],
		sql: confirmationRefsMigration,
	},
	{
		id: "dialogue/0025-viewing-resource",
		after: ["dialogue/0024-confirmation-refs"],
		sql: runViewingResourceMigration,
	},
	{
		id: "dialogue/0026-work-notices",
		after: ["dialogue/0025-viewing-resource"],
		sql: workNoticesMigration,
	},
	{
		id: "dialogue/0027-intent-judgments",
		after: ["dialogue/0026-work-notices"],
		sql: intentJudgmentsMigration,
	},
	{
		id: "dialogue/0028-intent-answer-route",
		after: ["dialogue/0027-intent-judgments"],
		sql: intentAnswerRouteMigration,
	},
	{
		id: "dialogue/0029-notice-archive",
		after: ["dialogue/0028-intent-answer-route"],
		sql: "ALTER TABLE dialogue_work ADD COLUMN notice_archived_at TEXT;",
	},
	{
		id: "dialogue/0030-confirmation-target",
		after: ["dialogue/0029-notice-archive"],
		sql: confirmationTargetMigration,
	},
	{
		id: "dialogue/0031-confirmation-target-label",
		after: ["dialogue/0030-confirmation-target"],
		sql: confirmationTargetLabelMigration,
	},
	{
		id: "dialogue/0032-confirmation-words",
		after: ["dialogue/0031-confirmation-target-label"],
		sql: confirmationWordsMigration,
	},
	{
		id: "dialogue/0033-agency-autonomy",
		after: ["dialogue/0032-confirmation-words"],
		sql: agencyMigration,
	},
	{
		id: "dialogue/0034-agency-dispatch-clock",
		after: ["dialogue/0033-agency-autonomy"],
		sql: dispatchClockMigration,
	},
	specialistObservationsMigration,
	{
		id: "dialogue/0036-agency-observations",
		after: ["dialogue/0035-specialist-observations"],
		sql: agencyObservationsMigration,
	},
	{
		id: "dialogue/0037-agency-actions",
		after: ["dialogue/0036-agency-observations"],
		sql: agencyActionsMigration,
	},
	{
		id: "dialogue/0038-resource-attached",
		after: ["dialogue/0037-agency-actions"],
		sql: resourceAttachedMigration,
	},
	collaborationStateMigration,
	{
		id: "dialogue/0040-specialist-parked",
		after: ["dialogue/0039-collaboration-state"],
		sql: `DROP INDEX dialogue_specialist_live;
CREATE UNIQUE INDEX dialogue_specialist_live ON dialogue_specialist_sessions(conversation_id) WHERE state='active';
CREATE INDEX dialogue_specialist_conversation ON dialogue_specialist_sessions(conversation_id,state,updated_at);`,
	},
	generatedImagesMigration,
	{
		id: "dialogue/0042-specialist-close-block",
		after: ["dialogue/0041-generated-images"],
		sql: `ALTER TABLE dialogue_specialist_sessions ADD COLUMN close_blocked_reason TEXT
 CHECK(close_blocked_reason IS NULL OR close_blocked_reason = 'source_session_expired');
ALTER TABLE dialogue_specialist_sessions ADD COLUMN close_blocked_at TEXT
 CHECK((close_blocked_reason IS NULL AND close_blocked_at IS NULL)
    OR (close_blocked_reason IS NOT NULL AND close_blocked_at IS NOT NULL AND state = 'closing'));`,
	},
	{
		id: "dialogue/0043-retire-collaboration-task",
		after: ["dialogue/0042-specialist-close-block"],
		sql: `UPDATE dialogue_specialist_sessions
SET state='ended', end_reason='revoked', closing_reason=NULL, close_failures=0,
    close_blocked_reason=NULL, close_blocked_at=NULL, active_run_id=NULL, pending_switch_json=NULL,
    revision=revision+1, epoch=epoch+1, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE toolchain_id='collaboration.task' AND state<>'ended';`,
	},
	{
		id: "dialogue/0044-confirmation-revision",
		after: ["dialogue/0043-retire-collaboration-task"],
		sql: `ALTER TABLE dialogue_confirmations ADD COLUMN revision_sources_json TEXT;
ALTER TABLE dialogue_confirmations ADD COLUMN revises_id TEXT REFERENCES dialogue_confirmations(id);
CREATE INDEX dialogue_confirmation_revisions ON dialogue_confirmations(conversation_id) WHERE revision_sources_json IS NOT NULL;
CREATE TABLE dialogue_search_offers (
 conversation_id TEXT PRIMARY KEY, run_seq INTEGER NOT NULL, message_id TEXT NOT NULL, search_json TEXT
);`,
	},
	{
		id: "dialogue/0045-consumed-confirmation-run",
		after: ["dialogue/0044-confirmation-revision"],
		sql: "ALTER TABLE dialogue_confirmations ADD COLUMN used_by_run TEXT REFERENCES dialogue_runs(id) ON DELETE SET NULL;",
	},
	forgetHiddenMigration,
	memoryRefsMigration,
	assignmentImagesMigration,
	dropRetiredTodosMigration,
	agencyNotesMigration,
	legacyAgencyPresenceMigration,
	agencyPresenceMigration,
	activeRunsIndexMigration,
	dropLegacyPresenceMigration,
	agencyRefusalsMigration,
	{
		id: "dialogue/0050-text-answer-adoption",
		after: ["dialogue/0001-init"],
		sql: "ALTER TABLE dialogue_runs ADD COLUMN answer_adoption TEXT;",
	},
	workIntakeMigration,
	workArgumentMemoryMigration,
	{
		id: "dialogue/0058-conversation-artifact-open",
		after: ["dialogue/0057-conversation-work-intake"],
		sql: "ALTER TABLE dialogue_runs ADD COLUMN artifact_open_revision_id TEXT;",
	},
	sessionMessagesMigration,
	specialistAdoptionMigration,
	specialistAskedMigration,
	retireModeling,
	curiosityMigration,
	curiosityRevisionMigration,
	discoveryMigration,
	reportMigration,
	initiativeMigration,
	developmentMigration,
	retireModelingPersonPipeline,
];

/** A screen's form submit names its toolchain; only such a run writes the column. */
export function savePinnedToolchain(
	db: Database,
	id: string,
	toolchainId: string,
) {
	db.query("UPDATE dialogue_runs SET pinned_toolchain_id=? WHERE id=?").run(
		toolchainId,
		id,
	);
}

const deadlineFixedColumn = new WeakMap<Database, boolean>();
/** Explicit caller deadlines stay fixed; old installations without the column keep their current policy. */
export function saveDeadlinePolicy(db: Database, id: string, fixed: boolean) {
	let ready = deadlineFixedColumn.get(db);
	if (!ready) {
		ready = (
			db.query("PRAGMA table_info(dialogue_runs)").all() as { name: string }[]
		).some((c) => c.name === "deadline_fixed");
		if (ready) deadlineFixedColumn.set(db, true);
	}
	if (ready)
		db.query("UPDATE dialogue_runs SET deadline_fixed=? WHERE id=?").run(
			fixed ? 1 : 0,
			id,
		);
}
