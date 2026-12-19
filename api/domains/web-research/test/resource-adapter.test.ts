import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { parseResourceUri, resourceRefSchema } from "../../resources";
import {
	createWebResearchResourceAdapter,
	forgetWebResearchRunInTransaction,
	migrations,
} from "..";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
	for (const c of cleanup.splice(0)) await c();
});
type Run = {
	id: string;
	operation?: "lookup" | "read";
	status?: string;
	input?: Record<string, unknown>;
	at?: number;
};
function setup() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-web-resource-"));
	const store = openStore(join(dir, "db"), migrations);
	cleanup.push(async () => {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const adapter = createWebResearchResourceAdapter({ store });
	const run = (r: Run) =>
		store.write((db) =>
			db
				.query(
					"INSERT INTO web_research_runs(id,request_id,input_digest,input_json,job_id,operation,status,created_at_ms,finished_at_ms) VALUES(?,?,?,?,?,?,?,?,?)",
				)
				.run(
					r.id,
					`req-${r.id}`,
					"digest",
					JSON.stringify(r.input ?? { query: "エージェント設計" }),
					`job-${r.id}`,
					r.operation ?? "lookup",
					r.status ?? "completed",
					r.at ?? Date.parse("2026-10-20T00:00:00.000Z"),
					r.at ?? Date.parse("2026-10-20T00:00:00.000Z"),
				),
		);
	return { store, adapter, run };
}
const signal = new AbortController().signal;

test("run ids map to finished runs only; failed, running, unknown ones and other shapes map to nothing", async () => {
	const { store, adapter, run } = setup();
	await run({ id: "r-done" });
	await run({ id: "r-partial", status: "partial" });
	await run({ id: "r-fail", status: "failed" });
	await run({ id: "r-run", status: "running" });
	const refs = (value: unknown) =>
		store.read((db) =>
			adapter.fromResultInTransaction(db, value, { conversationId: "main" }),
		);
	const [ref] = refs({ runId: "r-done" });
	expect(ref).toMatchObject({
		uri: "eumenes://report/web-research%3Ar-done",
		kind: "report",
		label: "Web検索: エージェント設計",
		createdAt: "2026-10-20T00:00:00.000Z",
	});
	expect(resourceRefSchema.safeParse(ref).success).toBe(true);
	expect(parseResourceUri(ref!.uri)?.id).toBe("web-research:r-done");
	expect(refs({ runIds: ["r-done", "r-partial", "r-done"] })).toHaveLength(2);
	expect(
		refs({ id: "r-done", operation: "lookup", status: "completed" }),
	).toHaveLength(1);
	expect(refs({ id: "r-done" })).toEqual([]);
	for (const runId of ["r-fail", "r-run", "nope"])
		expect(refs({ runId })).toEqual([]);
	expect(refs("x")).toEqual([]);
});

test("get serves only this domain's prefixed ids and offers read only", async () => {
	const { store, adapter, run } = setup();
	await run({
		id: "r-done",
		operation: "read",
		input: {
			url: "https://example.com/docs/page?token=secret",
			retention: "none",
		},
	});
	await run({ id: "r-fail", status: "failed" });
	const view = store.read((db) =>
		adapter.getInTransaction(db, "web-research:r-done"),
	);
	expect(view).toMatchObject({
		label: "Webページ: example.com/docs/page",
		targetRef: "web-research:r-done",
		actions: ["read"],
		preview: "ページ読み取り",
	});
	expect(view?.label).not.toContain("secret");
	for (const id of [
		"r-done",
		"web-research:r-fail",
		"web-research:nope",
		"other:r-done",
	])
		expect(store.read((db) => adapter.getInTransaction(db, id))).toBeNull();
});

test("search is newest first, filters by query text and period; a scrubbed input has no text to match", async () => {
	const { adapter, run } = setup();
	await run({
		id: "r-old",
		input: { query: "記憶 実装" },
		at: Date.parse("2026-10-01T00:00:00.000Z"),
	});
	await run({
		id: "r-new",
		input: { query: "world model 比較" },
		at: Date.parse("2026-10-20T00:00:00.000Z"),
	});
	await run({
		id: "r-mid",
		input: { query: "記憶 比較" },
		at: Date.parse("2026-10-10T00:00:00.000Z"),
	});
	await run({ id: "r-fail", status: "failed", input: { query: "記憶" } });
	await run({
		id: "r-scrubbed",
		input: {},
		at: Date.parse("2026-09-01T00:00:00.000Z"),
	});
	const ids = async (query: Parameters<typeof adapter.search>[0]) =>
		(await adapter.search(query, signal)).map(
			(r) => parseResourceUri(r.uri)!.id,
		);
	expect(await ids({ text: "", limit: 10 })).toEqual([
		"web-research:r-new",
		"web-research:r-mid",
		"web-research:r-old",
		"web-research:r-scrubbed",
	]);
	expect(await ids({ text: "記憶", limit: 10 })).toEqual([
		"web-research:r-mid",
		"web-research:r-old",
	]);
	expect(await ids({ text: "記憶 比較", limit: 10 })).toEqual([
		"web-research:r-mid",
	]);
	expect(await ids({ text: "", limit: 1 })).toEqual(["web-research:r-new"]);
	expect(
		await ids({
			text: "",
			since: "2026-10-05T00:00:00.000Z",
			until: "2026-10-15T00:00:00.000Z",
			limit: 10,
		}),
	).toEqual(["web-research:r-mid"]);
	expect(
		(
			await adapter.search(
				{
					text: "",
					since: "2026-08-01T00:00:00.000Z",
					until: "2026-09-30T00:00:00.000Z",
					limit: 1,
				},
				signal,
			)
		)[0]!.label,
	).toBe("Web検索（内容は期限切れ）");
});

test("read reports historical metadata and expired body; unknown or unprefixed ids throw", async () => {
	const { adapter, run } = setup();
	await run({ id: "r-done" });
	await run({ id: "r-partial", status: "partial" });
	const done = (await adapter.read("web-research:r-done", signal)).text;
	expect(done).toContain("Web検索（完了）");
	expect(done).toContain("対象: エージェント設計");
	expect(done).toContain("保持期限を過ぎています");
	const partial = (await adapter.read("web-research:r-partial", signal)).text;
	expect(partial).toContain("Web検索（一部のみ）");
	expect(partial).toContain("保持期限を過ぎています");
	await expect(adapter.read("web-research:nope", signal)).rejects.toThrow(
		"item_not_found",
	);
	await expect(adapter.read("r-done", signal)).rejects.toThrow(
		"item_not_found",
	);
});

test("forgetWebResearchRunInTransaction cancels its job and deletes the historical row", async () => {
	const { store, adapter, run } = setup();
	await run({ id: "r-forget" });
	const cancelled: Array<[string, string]> = [];
	const jobs = await store.write((db) =>
		forgetWebResearchRunInTransaction(
			db,
			{
				cancelInTransaction: (_db, jobId, reason) => {
					cancelled.push([jobId, reason]);
					return null;
				},
			},
			"r-forget",
		),
	);
	expect(jobs).toEqual(["job-r-forget"]);
	expect(cancelled).toEqual([["job-r-forget", "source_forgotten"]]);
	expect(
		store.read((db) => adapter.getInTransaction(db, "web-research:r-forget")),
	).toBeNull();
	expect(
		await store.write((db) =>
			forgetWebResearchRunInTransaction(
				db,
				{ cancelInTransaction: () => null },
				"r-missing",
			),
		),
	).toEqual([]);
});
