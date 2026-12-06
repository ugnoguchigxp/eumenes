import { expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCapabilities } from "../../domains/capabilities";
import { createComputeHistory } from "../../domains/compute";
import { CONVERSATION_DEFAULT_PRINCIPAL } from "../../domains/conversation/contracts";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import { harness } from "../toolchain/toolchain.fixture";
import { retireComputeMigration } from "./retire-compute-migration";

const previousMigrations = migrations.filter(
	({ id }) => id !== retireComputeMigration.id,
);
const owner = CONVERSATION_DEFAULT_PRINCIPAL;
const legacyRevision = "toolchain:compute.python@1";
const oldArtifact = "artifact:compute.workspace@1";
const historyArtifact = "artifact:compute.workspace@2";

function insertJob(db: Database, state: string, jobOwner = owner) {
	const id = crypto.randomUUID();
	const png = new Uint8Array([137, 80, 78, 71]);
	const svg = new TextEncoder().encode("<svg/>");
	const files = [
		{
			id: crypto.randomUUID(),
			name: "graph.png",
			mime: "image/png",
			bytes: png.byteLength,
		},
		{
			id: crypto.randomUUID(),
			name: "graph.svg",
			mime: "image/svg+xml",
			bytes: svg.byteLength,
		},
		{
			id: crypto.randomUUID(),
			name: "missing.csv",
			mime: "text/csv",
			bytes: 10,
		},
	];
	db.run(
		`INSERT INTO compute_jobs
	 (id,owner,conversation_id,origin,request_id,idempotency_key,body_json,binding,service_url,
	  state,result_json,artifact_error,deadline,created_at,updated_at)
	 VALUES (?,?,'main','conversation',?,?,?,'fixture','http://fixture.invalid',?,?,?,?,1,1)`,
		[
			id,
			jobOwner,
			id,
			id,
			JSON.stringify({ code: "result = 42", inputs: {} }),
			state,
			JSON.stringify({
				value: 42,
				stdout: "",
				stderr: "",
				stdoutTruncated: false,
				stderrTruncated: false,
				artifacts: files,
			}),
			"artifact_unavailable",
			1,
		],
	);
	for (const [index, content] of [png, svg].entries()) {
		const file = files[index]!;
		db.run("INSERT INTO compute_artifacts VALUES (?,?,?,?,?,?)", [
			id,
			file.id,
			file.name,
			file.mime,
			file.bytes,
			content,
		]);
	}
	return { id, png, svg, files };
}

function legacyCatalog(db: Database) {
	db.run(
		"INSERT INTO capability_items(key,id,kind,active_revision_id) VALUES ('toolchain:compute.python','compute.python','toolchain',?)",
		[legacyRevision],
	);
	db.run(
		"INSERT INTO capability_revisions VALUES (?,'toolchain:compute.python',1,?,'old-hash',1)",
		[legacyRevision, JSON.stringify({ artifactRevisionId: oldArtifact })],
	);
	db.run(
		"INSERT INTO capability_documents VALUES (?,'artifact','compute.workspace',1,'old-artifact-digest','{}','compute',1)",
		[oldArtifact],
	);
	db.run(
		"INSERT INTO capability_search VALUES ('toolchain:compute.python','Python calculation')",
	);
	db.run(
		"INSERT INTO capability_toolchain_vectors VALUES (?,0,'space','text',?)",
		[legacyRevision, new Uint8Array([1])],
	);
}

async function withLegacyDatabase<T>(
	prepare: (db: Database) => T,
	check: (dir: string, fixture: T) => Promise<void>,
) {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-compute-history-"));
	try {
		const store = openStore(join(dir, "db"), previousMigrations);
		let fixture: T;
		try {
			await createCapabilities(store).seed();
			fixture = await store.write((db) => {
				legacyCatalog(db);
				return prepare(db);
			});
		} finally {
			await store.close();
		}
		await check(dir, fixture);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("upgraded history keeps result links, owned files and the original catalog revisions", async () => {
	await withLegacyDatabase(
		(db) => ({
			saved: insertJob(db, "completed"),
			foreign: insertJob(db, "completed", "other-owner"),
		}),
		async (dir, { saved, foreign }) => {
			const h = await harness({
				directory: dir,
				resources: true,
				pipelines: true,
			});
			try {
				await h.toolchain.capabilities.seed();
				h.store.read((db) => {
					expect(() =>
						h.toolchain.capabilities.resolveToolchainInTransaction(
							db,
							legacyRevision,
						),
					).toThrow("toolchain_unavailable");
					expect(
						db
							.query(
								"SELECT key FROM capability_search WHERE key='toolchain:compute.python'",
							)
							.get(),
					).toBeNull();
					expect(
						db
							.query(
								"SELECT revision_id FROM capability_toolchain_vectors WHERE revision_id=?",
							)
							.get(legacyRevision),
					).toBeNull();
					expect(
						db
							.query(
								"SELECT definition_hash FROM capability_revisions WHERE id=?",
							)
							.get(legacyRevision),
					).toEqual({ definition_hash: "old-hash" });
					expect(
						db
							.query("SELECT digest FROM capability_documents WHERE id=?")
							.get(oldArtifact),
					).toEqual({ digest: "old-artifact-digest" });
				});
				const list = await (await h.request("/api/toolchain-artifacts")).json();
				expect(
					list.artifacts.filter(
						(a: { artifactId: string }) => a.artifactId === "compute.workspace",
					),
				).toMatchObject([
					{
						artifactRevisionId: historyArtifact,
						toolchainId: null,
						launcher: { label: "計算履歴" },
					},
				]);
				expect(
					(await h.request(`/api/toolchain-artifacts/${oldArtifact}`)).status,
				).toBe(404);
				const source = await (
					await h.request(
						`/api/toolchain-artifacts/${historyArtifact}/sources/compute`,
					)
				).json();
				const history = createComputeHistory(h.store);
				expect(source.data.jobs).toEqual(history.list(owner));
				expect(source.data.jobs).toHaveLength(1);
				const detail = await (
					await h.request(`/api/compute/jobs/${saved.id}`)
				).json();
				expect(detail).toMatchObject({
					id: saved.id,
					code: "result = 42",
					result: { value: 42 },
					artifactError: "artifact_unavailable",
					artifacts: [{ ready: true }, { ready: true }, { ready: false }],
				});
				const uri = `eumenes://compute.result/${saved.id}`;
				expect(
					await (
						await h.request(
							`/api/resources/resolve?uri=${encodeURIComponent(uri)}`,
						)
					).json(),
				).toMatchObject({
					ok: true,
					resource: {
						uri,
						targetRef: saved.id,
						adapterRef: "adapter:compute@1",
					},
				});
				const headers = {
					authorization: "Bearer fixture-token-for-toolchain-browser",
				};
				const path = `/api/compute/jobs/${saved.id}`;
				for (const [index, content] of [saved.png, saved.svg].entries()) {
					const response = await h.request(
						`${path}/artifacts/${saved.files[index]!.id}`,
					);
					expect(response.status).toBe(200);
					expect(response.headers.get("content-disposition")).toStartWith(
						index === 0 ? "inline" : "attachment",
					);
					expect(new Uint8Array(await response.arrayBuffer())).toEqual(content);
				}
				expect(
					(await h.app.request(`${path}/artifacts/${saved.files[0]!.id}`))
						.status,
				).toBe(401);
				expect(
					(await h.request(`/api/compute/jobs/${foreign.id}`)).status,
				).toBe(404);
				expect(
					(
						await h.request(
							`/api/compute/jobs/${foreign.id}/artifacts/${foreign.files[0]!.id}`,
						)
					).status,
				).toBe(404);
				for (const [method, route] of [
					["POST", "/api/compute/jobs"],
					["POST", `${path}/cancel`],
					["POST", `${path}/reconcile`],
					["DELETE", path],
				]) {
					expect(
						(await h.app.request(route!, { method, headers })).status,
					).toBe(404);
				}
				expect(history.list(owner)).toEqual(source.data.jobs);
			} finally {
				await h.close();
			}
		},
	);
});

test.each(["running", "collecting", "indeterminate"])(
	"retirement preserves the old catalog while a calculation is %s",
	async (state) => {
		await withLegacyDatabase(
			(db) => insertJob(db, state),
			async (dir, job) => {
				const path = join(dir, "db");
				expect(() => openStore(path, migrations)).toThrow(
					"compute_retirement_busy_or_referenced",
				);
				const store = openStore(path, previousMigrations);
				try {
					expect(createComputeHistory(store).get(owner, job.id).state).toBe(
						state,
					);
					expect(
						store.read((db) =>
							db
								.query(
									"SELECT active_revision_id FROM capability_items WHERE key='toolchain:compute.python'",
								)
								.get(),
						),
					).toEqual({ active_revision_id: legacyRevision });
				} finally {
					await store.close();
				}
			},
		);
	},
);

test("retirement checks a chosen future pipeline step even before it creates a compute job", async () => {
	await withLegacyDatabase(
		(db) => {
			db.run(
				`INSERT INTO agent_executions
		 (id,start_key,input_digest,conversation_id,request,state,state_json,deadline,created_at,updated_at)
		 VALUES ('pipeline','start','digest','main','fixture','waiting_user',?,1,1,1)`,
				[
					JSON.stringify({
						pipeline: {
							executionPlan: {
								steps: [
									{ entry: "compute.python", revisionId: legacyRevision },
								],
							},
						},
					}),
				],
			);
		},
		async (dir) => {
			expect(() => openStore(join(dir, "db"), migrations)).toThrow(
				"compute_retirement_busy_or_referenced",
			);
		},
	);
});
