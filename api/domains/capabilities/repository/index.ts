import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type { Definition, FixedDefinition } from "../contracts";
const migration = `
CREATE TABLE capability_items (key TEXT PRIMARY KEY,id TEXT NOT NULL,kind TEXT NOT NULL,active_revision_id TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,generation INTEGER NOT NULL DEFAULT 0,UNIQUE(kind,id));
CREATE TABLE capability_revisions (id TEXT PRIMARY KEY,item_key TEXT NOT NULL,revision INTEGER NOT NULL,definition_json TEXT NOT NULL,definition_hash TEXT NOT NULL,created_at_ms INTEGER NOT NULL,UNIQUE(item_key,revision));
CREATE TABLE capability_dependencies (revision_id TEXT NOT NULL,dependency_revision_id TEXT NOT NULL,PRIMARY KEY(revision_id,dependency_revision_id));
CREATE VIRTUAL TABLE capability_search USING fts5(key UNINDEXED,content,tokenize='trigram');
`;
/** Appended migration: never fold into the first one. */
const learnedMigration = `
ALTER TABLE capability_items ADD COLUMN discovery_mode TEXT NOT NULL DEFAULT 'catalog';
ALTER TABLE capability_items ADD COLUMN origin TEXT NOT NULL DEFAULT 'builtin';
CREATE INDEX capability_items_origin ON capability_items(origin,kind);
`;
export function get(db: Database, revisionId: string): FixedDefinition | null {
	const row = db
		.query(
			"SELECT r.*,i.enabled,i.generation FROM capability_revisions r JOIN capability_items i ON i.key=r.item_key WHERE r.id=?",
		)
		.get(revisionId) as {
		id: string;
		definition_json: string;
		definition_hash: string;
		enabled: number;
		generation: number;
	} | null;
	if (!row?.enabled) return null;
	return {
		...(JSON.parse(row.definition_json) as Definition),
		revisionId: row.id,
		hash: row.definition_hash,
		generation: row.generation,
	};
}

/** Immutable revision metadata for cancellation/erasure after publication or availability was revoked. */
export function retainedDefinition(
	db: Database,
	revisionId: string,
): Definition | null {
	const row = db
		.query("SELECT definition_json FROM capability_revisions WHERE id=?")
		.get(revisionId) as { definition_json: string } | null;
	return row ? (JSON.parse(row.definition_json) as Definition) : null;
}

/** Passage embeddings of toolchains, per vector space. Appended migration. */
const toolchainVectorsMigration = `
CREATE TABLE capability_toolchain_vectors(
 revision_id TEXT NOT NULL,item INTEGER NOT NULL,space TEXT NOT NULL,
 text_digest TEXT NOT NULL,vector BLOB NOT NULL,
 PRIMARY KEY(revision_id,item,space));
CREATE INDEX capability_toolchain_vectors_space ON capability_toolchain_vectors(space);
`;
/**
 * Immutable binding, artifact and schema revisions shipped by bundles. A toolchain revision
 * refers to them by id; they are never updated, and an id never changes its digest.
 */
const documentsMigration = `
CREATE TABLE capability_documents(
 id TEXT PRIMARY KEY,
 kind TEXT NOT NULL CHECK(kind IN ('binding','http-binding','artifact','schema')),
 item_id TEXT NOT NULL,revision INTEGER NOT NULL,digest TEXT NOT NULL,
 document_json TEXT NOT NULL,bundle_id TEXT NOT NULL,created_at_ms INTEGER NOT NULL,
 UNIQUE(kind,item_id,revision));
`;
/**
 * The published revision of an artifact that is shown on its own (it has a `launcher`): a
 * pointer into `capability_documents`, switched by registering a newer revision or by an
 * explicit publish, as the active revision of a toolchain is.
 */
const artifactPointersMigration = `
CREATE TABLE capability_artifact_pointers(
 artifact_id TEXT PRIMARY KEY,active_revision_id TEXT NOT NULL,
 generation INTEGER NOT NULL DEFAULT 0,updated_at_ms INTEGER NOT NULL);
`;
/** Named migrations of this domain; the SQL above is frozen once deployed. */
export const migrations: readonly Migration[] = [
	{ id: "capabilities/0001-init", sql: migration },
	{ id: "capabilities/0002-learned", sql: learnedMigration },
	{
		id: "capabilities/0003-toolchain-vectors",
		sql: toolchainVectorsMigration,
		after: ["capabilities/0002-learned"],
	},
	{
		id: "capabilities/0004-bindings",
		sql: documentsMigration,
		after: ["capabilities/0003-toolchain-vectors"],
	},
	{
		id: "capabilities/0005-artifact-pointers",
		sql: artifactPointersMigration,
		after: ["capabilities/0004-bindings"],
	},
	{
		// The Web research toolchain moved to a model-neutral id (`web.research.codex`). Its earlier item,
		// named after the model, keeps its revisions as history but no longer holds a function name,
		// a search entry or an embedding.
		id: "capabilities/0006-retire-model-named-web-research",
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (SELECT r.id FROM capability_revisions r JOIN capability_items i ON i.key=r.item_key WHERE i.kind='toolchain' AND i.id LIKE 'web.research.%' AND i.id<>'web.research.codex');
DELETE FROM capability_search WHERE key IN (SELECT key FROM capability_items WHERE kind='toolchain' AND id LIKE 'web.research.%' AND id<>'web.research.codex');
DELETE FROM capability_items WHERE kind='toolchain' AND id LIKE 'web.research.%' AND id<>'web.research.codex';`,
		after: ["capabilities/0005-artifact-pointers"],
	},
	{
		// The `steward.request` toolchain (the `memory_request` tool) is gone: the conversation agent's fixed memory
		// tool asks the steward directly. Its items (the toolchain and its package, profile, skill and tool) keep their
		// revisions as history but no longer hold a function name, a search entry or an embedding.
		id: "capabilities/0007-retire-steward-request",
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (SELECT id FROM capability_revisions WHERE item_key LIKE '%:steward.request');
DELETE FROM capability_search WHERE key IN (SELECT key FROM capability_items WHERE id='steward.request' AND kind IN ('toolchain','package','profile','skill','tool'));
DELETE FROM capability_items WHERE id='steward.request' AND kind IN ('toolchain','package','profile','skill','tool');`,
		after: ["capabilities/0006-retire-model-named-web-research"],
	},
	{
		// The `web.research.codex` toolchain (the `web_research` tool) is gone: research runs on the one LLM Eumenes is
		// configured with. Its revisions stay as history but the item no longer holds a function name, a search entry
		// or an embedding.
		id: "capabilities/0008-retire-web-research-codex",
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (SELECT id FROM capability_revisions WHERE item_key='toolchain:web.research.codex');
DELETE FROM capability_search WHERE key='toolchain:web.research.codex';
DELETE FROM capability_items WHERE key='toolchain:web.research.codex';`,
		after: ["capabilities/0007-retire-steward-request"],
	},
	{
		// The `resources.manage` toolchain (find, open, play and read a resource from the conversation) is gone: no
		// search led to it and no call of it succeeded. Playing goes to the music library with the track handed over,
		// and a link in a reply opens its resource. Its items (the toolchain and its package, profile, skill and tool)
		// keep their revisions as history but no longer hold a function name, a search entry or an embedding.
		id: "capabilities/0009-retire-resources-manage",
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (SELECT id FROM capability_revisions WHERE item_key LIKE '%:resources.manage');
DELETE FROM capability_search WHERE key IN (SELECT key FROM capability_items WHERE id='resources.manage' AND kind IN ('toolchain','package','profile','skill','tool'));
DELETE FROM capability_items WHERE id='resources.manage' AND kind IN ('toolchain','package','profile','skill','tool');`,
		after: ["capabilities/0008-retire-web-research-codex"],
	},
	{
		// The 外部作業 settings screen held only the coding supervisor's confirmation, which is gone with the Codex CLI
		// runner. Its revisions stay as history; the screen is no longer offered.
		id: "capabilities/0010-retire-external-work",
		sql: `DELETE FROM capability_artifact_pointers WHERE artifact_id='settings.external-work';`,
		after: ["capabilities/0009-retire-resources-manage"],
	},
	{
		id: "capabilities/0011-retire-legacy-research",
		after: ["capabilities/0010-retire-external-work"],
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (
			SELECT id FROM capability_revisions WHERE item_key IN ('toolchain:web.search','toolchain:web.research'));
DELETE FROM capability_search WHERE key IN ('toolchain:web.search','toolchain:web.research','package:web.search','package:web.quick','package:web.recipe','profile:web.guided','skill:web.guided','package:pursuit.research','profile:pursuit.research','skill:pursuit.research','tool:recipe.find');
DELETE FROM capability_items WHERE key IN ('toolchain:web.search','toolchain:web.research','package:web.search','package:web.quick','package:web.recipe','profile:web.guided','skill:web.guided','package:pursuit.research','profile:pursuit.research','skill:pursuit.research','tool:recipe.find');
DELETE FROM capability_artifact_pointers WHERE artifact_id='pursuit.report';`,
	},
	{
		id: "capabilities/0012-retire-older-web-packages",
		after: ["capabilities/0011-retire-legacy-research"],
		sql: `DELETE FROM capability_search WHERE key IN (
	SELECT key FROM capability_items WHERE origin='builtin' AND key IN (
		'package:web.research','package:web.lookup','package:web.read',
		'profile:web.quick','profile:web.recipe','profile:web.research',
		'skill:web.recipe','skill:web.research','skill:web.search','tool:web.forecast','tool:web.quote'
	));
DELETE FROM capability_items WHERE origin='builtin' AND key IN (
	'package:web.research','package:web.lookup','package:web.read',
	'profile:web.quick','profile:web.recipe','profile:web.research',
	'skill:web.recipe','skill:web.research','skill:web.search','tool:web.forecast','tool:web.quote'
);`,
	},
	{
		id: "capabilities/0013-retire-collaboration-task",
		after: ["capabilities/0012-retire-older-web-packages"],
		// Keep immutable revisions for history, but remove the generic session's public entries.
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (
	SELECT id FROM capability_revisions WHERE item_key='toolchain:collaboration.task');
DELETE FROM capability_search WHERE key IN (
	'toolchain:collaboration.task','package:collaboration.task','skill:collaboration.task','tool:collaboration.brave.image'
) OR key GLOB 'tool:collaboration.task.*';
DELETE FROM capability_items WHERE key IN (
	'toolchain:collaboration.task','package:collaboration.task','skill:collaboration.task','tool:collaboration.brave.image'
) OR key GLOB 'tool:collaboration.task.*';
DELETE FROM capability_artifact_pointers WHERE artifact_id='collaboration.task';`,
	},
	{
		// The TODOリスト screen (`agency.todos`) is gone with the TODO ledger: assigned work shows through the agent's
		// assignment items. Its registered revisions stay as history; the screen is no longer offered on the launcher.
		id: "capabilities/0014-retire-agency-todos",
		after: ["capabilities/0013-retire-collaboration-task"],
		sql: `DELETE FROM capability_artifact_pointers WHERE artifact_id='agency.todos';`,
	},
	{
		id: "capabilities/0015-retire-parametric-models",
		previousId: "capabilities/0015-retire-parametric3d",
		after: ["capabilities/0014-retire-agency-todos"],
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (SELECT id FROM capability_revisions WHERE item_key='toolchain:parametric3d.studio');
 DELETE FROM capability_search WHERE key IN ('profile:parametric3d.studio','skill:parametric3d.studio','tool:parametric3d.restore-version','tool:parametric3d.tilt-part','package:parametric3d.studio','toolchain:parametric3d.studio');
 DELETE FROM capability_items WHERE key IN ('profile:parametric3d.studio','skill:parametric3d.studio','tool:parametric3d.restore-version','tool:parametric3d.tilt-part','package:parametric3d.studio','toolchain:parametric3d.studio');
 DELETE FROM capability_artifact_pointers WHERE artifact_id='parametric3d.workspace';`,
	},
	{
		id: "capabilities/0016-retire-kanban",
		after: ["capabilities/0015-retire-parametric-models"],
		// Keep immutable definitions and documents for historical receipts. Only remove
		// publication and discovery records of the two former board agents.
		// Preserve the space after VALUES exactly as in the applied SQL.
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (
 SELECT id FROM capability_revisions WHERE item_key IN ('toolchain:kanban.manage','toolchain:codex-tasks.manage')
);
CREATE TEMP TABLE retired_board_keys (key TEXT PRIMARY KEY);
INSERT INTO retired_board_keys VALUES\x20
 ('package:codex-tasks.manage'),
 ('package:kanban.manage'),
 ('profile:codex-tasks.manage'),
 ('profile:codex-tasks.worker'),
 ('profile:kanban.manage'),
 ('skill:codex-tasks.manage'),
 ('skill:codex-tasks.worker'),
 ('skill:kanban.manage'),
 ('tool:codex-tasks.cancel'),
 ('tool:codex-tasks.followup'),
 ('tool:codex-tasks.list'),
 ('tool:codex-tasks.request'),
 ('tool:codex-tasks.stop'),
 ('tool:kanban.add'),
 ('tool:kanban.add-run'),
 ('tool:kanban.cancel'),
 ('tool:kanban.edit'),
 ('tool:kanban.followup'),
 ('tool:kanban.list'),
 ('tool:kanban.move'),
 ('tool:kanban.remove'),
 ('tool:kanban.run'),
 ('toolchain:codex-tasks.manage'),
 ('toolchain:kanban.manage');
DELETE FROM capability_search WHERE key IN (SELECT key FROM retired_board_keys);
DELETE FROM capability_items WHERE key IN (SELECT key FROM retired_board_keys);
DROP TABLE retired_board_keys;
DELETE FROM capability_artifact_pointers WHERE artifact_id IN ('kanban.board','codex-tasks.settings');`,
	},
	{
		id: "capabilities/0017-retire-web-research",
		after: ["capabilities/0016-retire-kanban"],
		// Keep immutable definitions and documents for historical receipts. Only remove
		// publication and discovery records of legacy web research and service search.
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (
	SELECT id FROM capability_revisions WHERE item_key='toolchain:web.service-search'
);
CREATE TEMP TABLE retired_web_research_keys (key TEXT PRIMARY KEY);
INSERT INTO retired_web_research_keys VALUES
	('toolchain:web.service-search'),
	('package:web.service-search'),
	('skill:web.service-search'),
	('profile:web.service-search'),
	('package:browser.service-search'),
	('skill:browser.service-search'),
	('tool:browser.research'),
	('tool:browser.page.collect'),
	('tool:web.lookup'),
	('tool:web.read'),
	('tool:web.find'),
	('tool:web.read_saved');
DELETE FROM capability_search WHERE key IN (SELECT key FROM retired_web_research_keys);
DELETE FROM capability_items WHERE key IN (SELECT key FROM retired_web_research_keys);
DROP TABLE retired_web_research_keys;`,
	},
	{
		id: "capabilities/0018-retire-modeling-person-pipeline",
		after: ["capabilities/0017-retire-web-research"],
		// Web Blender, the person model and 手順の共同編集 (with its review skills) were removed on
		// 2026-12-19. Revisions and documents stay as history; publication and discovery go.
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (
 SELECT id FROM capability_revisions WHERE item_key IN (
  'toolchain:web-blender.studio','toolchain:person-model.workspace','toolchain:collaboration.pipeline'));
CREATE TEMP TABLE retired_0018_keys (key TEXT PRIMARY KEY);
INSERT INTO retired_0018_keys VALUES
 ('toolchain:web-blender.studio'),('package:web-blender.studio'),('profile:web-blender.studio'),('skill:web-blender.studio'),
 ('tool:web-blender.read'),('tool:web-blender.propose'),('tool:web-blender.inspect'),('tool:web-blender.cancel'),
 ('resource-kind:resource.webblender.model'),('resource-kind:resource.parametric3d.model'),
 ('toolchain:person-model.workspace'),('package:person-model.workspace'),('profile:person-model.workspace'),
 ('skill:person-model.workspace'),('tool:person-model.status'),('resource-kind:resource.person.model'),
 ('toolchain:collaboration.pipeline'),('package:collaboration.pipeline'),('skill:collaboration.pipeline'),
 ('tool:collaboration.pipeline.start'),('tool:collaboration.pipeline.answer'),('tool:collaboration.pipeline.status'),
 ('tool:collaboration.pipeline.cancel'),('tool:collaboration.pipeline.review'),('tool:collaboration.pipeline.review.cancel'),
 ('skill:review.workflow'),('skill:review.human-factors');
DELETE FROM capability_search WHERE key IN (SELECT key FROM retired_0018_keys);
DELETE FROM capability_items WHERE key IN (SELECT key FROM retired_0018_keys);
DROP TABLE retired_0018_keys;
DELETE FROM capability_artifact_pointers WHERE artifact_id IN ('web-blender.workspace','person-model.workspace');`,
	},
	{
		id: "capabilities/0019-retire-kakudo",
		after: ["capabilities/0018-retire-modeling-person-pipeline"],
		// The Kakudo estimates and test plans were removed on 2026-12-23. Revisions stay as history;
		// publication and discovery go. The keys are gathered from the items: the search index is a
		// trigram table, whose own LIKE/GLOB does not match its unindexed key.
		sql: `DELETE FROM capability_toolchain_vectors WHERE revision_id IN (
 SELECT id FROM capability_revisions WHERE item_key GLOB 'toolchain:kakudo.*');
CREATE TEMP TABLE retired_0019_keys (key TEXT PRIMARY KEY);
INSERT INTO retired_0019_keys SELECT key FROM capability_items WHERE key GLOB '*:kakudo.*';
DELETE FROM capability_search WHERE key IN (SELECT key FROM retired_0019_keys);
DELETE FROM capability_items WHERE key IN (SELECT key FROM retired_0019_keys);
DROP TABLE retired_0019_keys;`,
	},
];

export type DocumentKind = "binding" | "artifact" | "schema";
export type StoredDocument = {
	revisionId: string;
	kind: DocumentKind;
	digest: string;
	document: unknown;
	bundleId: string;
};
export function getDocument(
	db: Database,
	revisionId: string,
): StoredDocument | null {
	const row = db
		.query(
			"SELECT id,kind,digest,document_json,bundle_id FROM capability_documents WHERE id=?",
		)
		.get(revisionId) as {
		id: string;
		kind: DocumentKind;
		digest: string;
		document_json: string;
		bundle_id: string;
	} | null;
	return row
		? {
				revisionId: row.id,
				kind: row.kind,
				digest: row.digest,
				document: JSON.parse(row.document_json),
				bundleId: row.bundle_id,
			}
		: null;
}
export function insertDocument(
	db: Database,
	row: {
		revisionId: string;
		kind: DocumentKind;
		itemId: string;
		revision: number;
		digest: string;
		document: unknown;
		bundleId: string;
		createdAtMs: number;
	},
) {
	db.query(
		"INSERT INTO capability_documents(id,kind,item_id,revision,digest,document_json,bundle_id,created_at_ms) VALUES(?,?,?,?,?,?,?,?)",
	).run(
		row.revisionId,
		row.kind,
		row.itemId,
		row.revision,
		row.digest,
		JSON.stringify(row.document),
		row.bundleId,
		row.createdAtMs,
	);
}

export function setArtifactPointer(
	db: Database,
	artifactId: string,
	revisionId: string,
	nowMs: number,
) {
	db.query(
		"INSERT INTO capability_artifact_pointers(artifact_id,active_revision_id,updated_at_ms) VALUES(?,?,?) ON CONFLICT(artifact_id) DO UPDATE SET active_revision_id=excluded.active_revision_id,generation=generation+1,updated_at_ms=excluded.updated_at_ms",
	).run(artifactId, revisionId, nowMs);
}
export function clearArtifactPointer(db: Database, artifactId: string) {
	db.query("DELETE FROM capability_artifact_pointers WHERE artifact_id=?").run(
		artifactId,
	);
}
/** Published revision ids of the standalone artifacts, in id order. */
export function artifactPointers(db: Database): string[] {
	return (
		db
			.query(
				"SELECT active_revision_id r FROM capability_artifact_pointers ORDER BY artifact_id",
			)
			.all() as { r: string }[]
	).map((row) => row.r);
}
/** The published revision of a standalone artifact, or null when none is published. */
export function artifactPointer(db: Database, artifactId: string) {
	return (
		(
			db
				.query(
					"SELECT active_revision_id r FROM capability_artifact_pointers WHERE artifact_id=?",
				)
				.get(artifactId) as { r: string } | null
		)?.r ?? null
	);
}
