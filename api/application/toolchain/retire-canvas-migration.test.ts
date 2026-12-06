import { expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCapabilities } from "../../domains/capabilities";
import { createConversationService } from "../../domains/conversation";
import { createQueue } from "../../domains/queue";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import { retireCanvasMigration } from "./retire-canvas-migration";

const previousMigrations = migrations.filter(
	({ id }) => id !== retireCanvasMigration.id,
);
const canvasRevision = "toolchain:canvas.app@2";
const canvasArtifact = "artifact:canvas.workspace@1";
const notice = {
	id: "canvas-notice:old-job",
	conversationId: "main",
	role: "assistant" as const,
	text: "Canvasアプリの候補を用意しました。",
	createdAt: "2026-11-23T14:00:00.000Z",
	runId: null,
};

function addLegacyJob(db: Database, state: "completed" | "queued") {
	db.run(
		`INSERT INTO queue_jobs
		 (id,scope,kind,payload_version,dedupe_key,payload_json,input_digest,subject_ref,
		  lane,state,available_at_ms,max_attempts,recovery_policy,created_seq,created_at_ms,updated_at_ms,result_ref)
		 VALUES ('old-job','canvas','canvas.produce',2,'request','{}','digest','main',
		  'interactive',?,1,1,'interrupt',1,1,1,'old-result')`,
		[state],
	);
}

async function withLegacyCatalog(
	check: (path: string) => Promise<void>,
	addRows: (db: Database) => void,
) {
	const dir = mkdtempSync(join(tmpdir(), "retire-canvas-"));
	try {
		const path = join(dir, "db");
		const store = openStore(path, previousMigrations);
		try {
			await createConversationService(store).append(notice);
			await store.write((db) => {
				db.run(`INSERT INTO capability_items(key,id,kind,active_revision_id)
				 VALUES ('toolchain:canvas.app','canvas.app','toolchain','toolchain:canvas.app@2')`);
				db.run(`INSERT INTO capability_revisions VALUES
				 ('toolchain:canvas.app@1','toolchain:canvas.app',1,'{}','first',1),
				 ('toolchain:canvas.app@2','toolchain:canvas.app',2,'{"artifactRevisionId":"artifact:canvas.workspace@1"}','second',2)`);
				db.run(`INSERT INTO capability_documents VALUES
				 ('artifact:canvas.workspace@1','artifact','canvas.workspace',1,'canvas-artifact','{}','canvas-app',1),
				 ('binding:canvas.app@2','binding','canvas.app',2,'canvas-binding','{}','canvas-app',2)`);
				db.run(
					`INSERT INTO capability_artifact_pointers VALUES ('canvas.workspace','artifact:canvas.workspace@1',0,1)`,
				);
				db.run(
					`INSERT INTO capability_search VALUES ('toolchain:canvas.app','Canvas')`,
				);
				db.run(
					"INSERT INTO capability_toolchain_vectors VALUES (?,0,'space','text',?)",
					[canvasRevision, new Uint8Array([1])],
				);
				addRows(db);
			});
		} finally {
			await store.close();
		}
		await check(path);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("retiring Canvas clears published entries and keeps the closed job and original notice", async () => {
	await withLegacyCatalog(
		async (path) => {
			const store = openStore(path, migrations);
			try {
				const capabilities = createCapabilities(store);
				await capabilities.seed();
				await capabilities.seed();
				const conversation = createConversationService(store);
				const queue = createQueue(store);
				expect(conversation.get("main").messages).toEqual([notice]);
				expect(queue.getDto("old-job")?.state).toBe("completed");
				store.read((db) => {
					expect(() =>
						capabilities.resolveToolchainInTransaction(db, canvasRevision),
					).toThrow("toolchain_unavailable");
					expect(
						capabilities
							.artifactsInTransaction(db)
							.map((a) => a.artifactRevisionId),
					).not.toContain(canvasArtifact);
					expect(
						db
							.query(
								"SELECT id FROM capability_documents WHERE bundle_id='canvas-app'",
							)
							.all(),
					).toEqual([]);
					expect(
						db
							.query("SELECT id FROM retired_canvas_documents ORDER BY id")
							.values(),
					).toEqual([[canvasArtifact], ["binding:canvas.app@2"]]);
					expect(
						db
							.query(
								"SELECT definition_hash FROM capability_revisions WHERE item_key='toolchain:canvas.app' ORDER BY revision",
							)
							.values(),
					).toEqual([["first"], ["second"]]);
					expect(
						db
							.query(
								"SELECT key FROM capability_search WHERE key='toolchain:canvas.app'",
							)
							.all(),
					).toEqual([]);
					expect(
						db
							.query(
								"SELECT revision_id FROM capability_toolchain_vectors WHERE revision_id=?",
							)
							.all(canvasRevision),
					).toEqual([]);
				});
			} finally {
				await store.close();
			}
		},
		(db) => addLegacyJob(db, "completed"),
	);
});

test.each([
	{ name: "an open job", add: (db: Database) => addLegacyJob(db, "queued") },
	{
		name: "a published screen that uses the Canvas adapter",
		add: (db: Database) => {
			db.run(`INSERT INTO capability_documents VALUES
			 ('artifact:fixture.screen@1','artifact','fixture.screen',1,'fixture',
			  '{"sourceBindings":[{"adapterRef":"adapter:canvas@1"}]}','fixture',1)`);
			db.run(
				`INSERT INTO capability_artifact_pointers VALUES ('fixture.screen','artifact:fixture.screen@1',0,1)`,
			);
		},
	},
])(
	"retirement preserves the old catalog when there is $name",
	async ({ add }) => {
		await withLegacyCatalog(async (path) => {
			expect(() => openStore(path, migrations)).toThrow(
				"canvas_retirement_busy_or_referenced",
			);
			const store = openStore(path, previousMigrations);
			try {
				store.read((db) => {
					expect(
						db
							.query(
								"SELECT active_revision_id FROM capability_items WHERE key='toolchain:canvas.app'",
							)
							.values(),
					).toEqual([[canvasRevision]]);
					expect(
						db
							.query(
								"SELECT active_revision_id FROM capability_artifact_pointers WHERE artifact_id='canvas.workspace'",
							)
							.values(),
					).toEqual([[canvasArtifact]]);
					expect(
						db
							.query(
								"SELECT name FROM sqlite_master WHERE name='retired_canvas_documents'",
							)
							.get(),
					).toBeNull();
				});
			} finally {
				await store.close();
			}
		}, add);
	},
);
