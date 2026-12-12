import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256Hex } from "../../infrastructure/digest";
import { createInference } from "../../domains/inference";
import { createWorldQuery, type WorldApplyRequest } from "../../domains/world";
import {
	adoptPlan,
	claim,
	currentRef,
	entityOp,
	registerClaim,
	request,
	SCOPE,
} from "../../domains/world/test/fixture";
import { createToolchainHostLinks } from "../toolchain/toolchain-host";
import { createWorldAdapter } from "./world-adapter";
import { manualAccess } from "./world-claims.fixture";
import { boot, happy, QUESTION } from "./world-research.fixture";
import { openWorldHost } from "./world-startup.fixture";
import { resolveWorldMode } from "./world";

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
	for (const close of cleanup.splice(0).reverse()) await close();
});

function directory() {
	const dir = mkdtempSync(join(tmpdir(), "world-read-paths-"));
	cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

async function open(dir: string, enabled: boolean) {
	const host = await openWorldHost(dir, enabled);
	const { store, settings, conversation, world } = host;
	const inference = createInference(store, settings, {
		larmFactory: () => {
			throw new Error("unexpected_model_call");
		},
	});
	const close = async () => {
		const index = cleanup.indexOf(close);
		if (index !== -1) cleanup.splice(index, 1);
		await inference.close();
		await host.close();
	};
	cleanup.push(close);
	const { options } = createToolchainHostLinks({
		store,
		settings,
		inference,
		conversation,
		world,
	});
	const adapter = createWorldAdapter(options.world);
	// Availability needs no caller. Owner checks run on the actual agent path below.
	const research = options.worldResearch?.(() => {
		throw new Error("no_owner");
	});
	return {
		...host,
		close,
		names: () =>
			store.readSnapshot((db) =>
				world?.context.knownNamesInTransaction(db, {
					conversationId: "main",
					texts: [QUESTION],
				}),
			),
		research: () => store.read((db) => research?.available(db)),
		screen: (query = "query:world.claims-page@1") =>
			store.readSnapshot(
				(db) => adapter.sourceInTransaction(db, query, undefined)?.data,
			),
	};
}

async function seed(h: Awaited<ReturnType<typeof open>>) {
	await h.conversation.append({
		id: "origin",
		conversationId: "c",
		role: "user",
		text: "音声サービスは提供中。",
		createdAt: "2026-10-09T00:00:00Z",
		runId: null,
	});
	const apply = async (op: WorldApplyRequest) => {
		expect(
			(await h.world!.service.apply({ ...op, access: manualAccess() })).status,
		).toBe("applied");
	};
	await apply(entityOp());
	await apply(registerClaim("add", claim("one", [currentRef(h, "origin")])));
	await apply(
		request("adopt", {
			kind: "assertion.transition",
			plan: adoptPlan("one", 1),
		}),
	);
}

test("off has no ports, saving on takes effect only at the next assembly", async () => {
	const dir = directory();
	const h = await open(dir, false);
	expect(resolveWorldMode(h.store)).toBe("off");
	await h.saveEnabled(true);
	expect(resolveWorldMode(h.store)).toBe("on");
	expect(h.world).toBeUndefined();
	expect(h.names()).toBeUndefined();
	expect(h.research()).toBeUndefined();
	expect(h.screen()).toBeUndefined();
	await h.close();
	const next = await open(dir, true);
	expect(next.world?.status()).toMatchObject({
		mode: "on",
		initialSyncComplete: true,
	});
	expect(next.research()).toBe(true);
});

test("on resolves names and claim grounds, protect hides content but keeps forget progress", async () => {
	const dir = directory();
	const h = await open(dir, true);
	await seed(h);
	await h.saveEnabled(false);
	expect(resolveWorldMode(h.store)).toBe("protect");
	expect(h.world?.mode).toBe("on");
	expect(h.names()).toEqual(["音声サービス"]);
	expect(h.research()).toBe(true);
	expect(h.world?.context.recordsInTransaction).toBeUndefined();
	expect(h.screen()).toMatchObject({
		total: 1,
		items: [
			{
				id: "one",
				revision: 2,
				originLabel: "本人の報告",
				evidenceLabel: "本人の発言",
				condition: expect.stringContaining("未確認"),
				freshnessLabel: "不明",
				sourceVersions: expect.stringContaining("現在の版"),
			},
		],
	});
	await h.conversation.correct({
		messageId: "origin",
		text: "音声サービスは休止中。",
	});
	expect(h.screen()).toMatchObject({ items: [], stopped: 1 });
	await h.close();
	const next = await open(dir, false);
	expect(next.world?.mode).toBe("protect");
	expect(next.names()).toEqual([]);
	expect(next.world?.context.recordsInTransaction).toBeUndefined();
	expect(next.research()).toBe(false);
	expect(next.screen()).toMatchObject({
		items: [],
		unavailable: "world_disabled",
		unavailableText: expect.stringContaining("オフ"),
	});
	expect(next.screen("query:world.forgets@1")).toEqual({ items: [] });
});

test("the production context does not inject a name or offer read_world, the investigator reads and cites", async () => {
	const h = await boot(happy);
	const { execution } = await h.ask(QUESTION);
	expect(execution.status).toBe("completed");
	expect(h.talk.length).toBeGreaterThan(0);
	for (const call of h.talk) {
		expect(call.tools).toContain("read_history");
		expect(call.tools).not.toContain("read_world");
		expect(call.input).not.toMatch(
			/Worldに記録がある対象|svc-1|claim-1|launch_month/,
		);
	}
	expect(h.packets[2]!.operations.map((op) => op.tool)).toEqual([
		"world.find",
		"world.query",
	]);
	expect(h.reported()).toContain('"kind":"world_claim"');
});

test("a hidden Scope and a pending forget return no claim, recovery in protect completes the intake", async () => {
	const dir = directory();
	const h = await open(dir, true);
	await seed(h);
	const world = h.world!;
	const ctx = world.claimsContext();
	expect(
		world.claims.detail(ctx, { claimId: "one", scopeKey: "private" }),
	).toEqual({
		status: "failed",
		code: "not_found",
	});
	expect(
		world.claims.detail({ ...ctx, principal: "another" }, { claimId: "one" }),
	).toEqual({
		status: "failed",
		code: "not_found",
	});
	const query = createWorldQuery({ store: h.store, world: world.service });
	const snapshot = () =>
		query.query(ctx, { mode: "snapshot", entityIds: ["svc-1"] });
	expect(await snapshot()).toMatchObject({
		status: "ok",
		result: { entries: [{ id: "one" }] },
	});
	const accepted = await h.store.write((db) =>
		world.curation.forgetEntitiesInTransaction(db, {
			scope: SCOPE,
			entityIds: ["svc-1"],
		}),
	);
	if (accepted.status !== "accepted") throw new Error(accepted.status);
	const { forgetId } = accepted;
	expect(h.screen("query:world.forgets@1")).toMatchObject({
		items: [{ forgetId, display: "pending", inProgress: true }],
	});
	const pending = {
		names: h.names(),
		page: h.screen(),
		query: await snapshot(),
	};
	await h.close();
	const next = await open(dir, false);
	expect(next.world?.mode).toBe("protect");
	expect(next.screen("query:world.forgets@1")).toMatchObject({
		items: [{ forgetId, display: "complete", inProgress: false }],
	});
	expect(next.research()).toBe(false);
	expect(pending).toMatchObject({
		names: [],
		page: { items: [], unavailable: "world_unavailable" },
		query: { status: "blocked", code: "world_unavailable" },
	});
});

test("a protected store cannot present collected document excerpts or validate them for use", async () => {
	const dir = directory();
	const h = await open(dir, true);
	await seed(h);
	const content = "未公開の工程";
	const doc = {
		id: "doc",
		revision: "1",
		title: "資料",
		collection: "sample",
		content,
		manifestDigest: "a".repeat(64),
		digest: "sha256:" + sha256Hex(content),
	};
	await h.world!.documents.import(SCOPE, doc);
	const query = "query:world.documents-page@1";
	const lookup = (host: Awaited<ReturnType<typeof open>>) =>
		host.store.readSnapshot((db) =>
			host.world!.documents.lookupInTransaction(db, SCOPE, {
				documentId: doc.id,
			}),
		);
	const current = (host: Awaited<ReturnType<typeof open>>) =>
		host.store.readSnapshot((db) =>
			host.world!.documents.isCurrentInTransaction(
				db,
				SCOPE,
				doc.id,
				doc.revision,
			),
		);
	expect(h.screen(query)).toMatchObject({
		total: 1,
		items: [{ excerpt: content }],
	});
	expect(lookup(h)).toMatchObject({ text: content });
	expect(current(h)).toBe(true);
	await h.close();
	const off = await open(dir, false);
	expect(off.world?.mode).toBe("protect");
	expect({ screen: off.screen(query), current: current(off) }).toMatchObject({
		screen: {
			items: [],
			unavailable: "world_disabled",
			unavailableText: expect.stringContaining("オフ"),
		},
		current: false,
	});
	expect(() => lookup(off)).toThrow("world_disabled");
});
