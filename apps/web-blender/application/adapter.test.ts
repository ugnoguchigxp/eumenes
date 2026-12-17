import { searchThenDelegate } from "../../../api/application/toolchain/conversation-script.fixture";
import { test, expect } from "bun:test";
import { harness } from "../../../api/application/toolchain/toolchain.fixture";
import { createFeed, createStudioClient } from "./client";
import { modelMemory, type Job } from "../domain";
const pin = "a".repeat(32),
	id = crypto.randomUUID(),
	hash = "f".repeat(64);
const job: Job = {
	id,
	sceneId: pin,
	viewId: crypto.randomUUID(),
	operation: "manual",
	candidateId: id,
	selectedId: "part-1-rest",
	conversationId: "main",
	revision: 1,
	proposal: {
		change: { type: "params", values: { angle: 10 } },
		expectations: [],
	},
};
const item = {
	id,
	hash,
	selectedId: job.selectedId,
	baseRevision: 1,
	status: "ready",
	adoptedRevision: null,
	label: "test",
	error: null,
	report: null,
	differences: [],
	outsideScope: [],
};
test("UI retries recover a committed revision even when adoption response is lost", async () => {
	let commits = 0;
	const client = createStudioClient(async (url, init) => {
		const path = new URL(url);
		expect(path.searchParams.get("sceneId")).toBe(pin);
		if (path.pathname.endsWith("adopt")) {
			commits++;
			throw Error("dropped");
		}
		if (path.pathname.endsWith("/2"))
			return Response.json({
				sceneId: pin,
				revision: 2,
				source: "s",
				sourceHash: hash,
				glbHash: hash,
				partIds: {},
				params: {},
				label: "saved",
				report: { parts: {}, checks: [], contacts: [] },
				constraints: [],
			});
		if (init.body)
			expect(JSON.parse(String(init.body))).toMatchObject({
				scope: [job.selectedId],
				id,
			});
		return Response.json(
			commits ? { ...item, status: "adopted", adoptedRevision: 2 } : item,
		);
	});
	const run = () =>
		client.execute(job, new AbortController().signal, () => true);
	expect(await run()).toMatchObject({ revision: 2, status: "adopted" });
	expect(await run()).toMatchObject({ revision: 2, status: "adopted" });
	expect(commits).toBe(1);
});
test("a closed screen cancels running work and cannot authorize an adoption", async () => {
	let open = true;
	const paths: string[] = [];
	const client = createStudioClient(async (url) => {
		const path = new URL(url).pathname;
		paths.push(path);
		open = false;
		return Response.json({
			...item,
			status: path.endsWith("cancel") ? "cancelled" : "running",
			hash: null,
		});
	});
	await expect(
		client.execute(job, new AbortController().signal, () => open),
	).rejects.toThrow("screen_closed");
	expect(paths.at(-1)).toEndWith("/cancel");
	expect(paths.some((p) => p.endsWith("adopt"))).toBe(false);
});
test("the published artifact is registered twice without duplicating tools, reads require authentication and no session means no UI write", async () => {
	const h = await harness({ resources: true });
	try {
		await h.toolchain.capabilities.seed();
		const base =
			"/api/toolchain-artifacts/" +
			encodeURIComponent("artifact:web-blender.workspace@2");
		const registration = await (await h.request(base)).json();
		expect(registration.scopeRef).toBeString();
		expect((await h.request(base.replace("%402", "%401"))).status).not.toBe(
			200,
		);
		expect((await h.app.request("/api/web-blender/events")).status).toBe(401);
		const res = await h.request("/api/toolchain-actions", {
			version: 1,
			eventId: crypto.randomUUID(),
			eventCreatedAt: new Date().toISOString(),
			eventExpiresAt: new Date(Date.now() + 60000).toISOString(),
			artifactId: "fixture",
			artifactRevisionId: "artifact:web-blender.workspace@2",
			sourceRevision: 1,
			scopeRef: registration.scopeRef,
			source: "blender",
			actionId: "manual",
			conversationId: "main",
			input: {
				type: "translate",
				x: "0",
				y: "1",
				z: "0",
				pivot: "center",
				viewId: job.viewId,
				selectedId: job.selectedId,
				sceneId: pin,
				baseRevision: "1",
			},
		});
		expect((await res.json()).status).toBe("rejected");
	} finally {
		await h.close();
	}
});

test("reconnecting the SSE loads a new database even when the revision is unchanged", async () => {
	const second = "b".repeat(32);
	let connection = 0;
	const seen: string[] = [];
	const { resolve, promise } = Promise.withResolvers<void>();
	const client = createStudioClient(async (url, init) => {
		const { pathname, searchParams } = new URL(url);
		const current = connection === 1 ? pin : second;
		if (pathname.endsWith("/events")) {
			const sceneId = ++connection === 1 ? pin : second;
			return new Response(
				new ReadableStream({
					start(controller) {
						const data = JSON.stringify({
							sceneId,
							revision: 1,
							candidateVersion: 0,
						});
						controller.enqueue(new TextEncoder().encode(`data: ${data}\n\n`));
						if (connection === 1) controller.close();
						else
							init.signal?.addEventListener("abort", () => controller.close(), {
								once: true,
							});
					},
				}),
			);
		}
		expect(searchParams.get("sceneId")).toBe(current);
		if (pathname.endsWith("/candidates")) return Response.json([]);
		return Response.json({
			sceneId: current,
			revision: 1,
			source: "units",
			sourceHash: hash,
			glbHash: hash,
			partIds: {},
			params: {},
			label: "test",
			report: { parts: {}, checks: [], contacts: [] },
			constraints: [],
		});
	});
	const feed = createFeed(client);
	const off = feed.subscribe(() => {
		const current = feed.latest()?.scene.sceneId;
		seen.push(current ?? "offline");
		if (current === second) resolve();
	});
	try {
		await promise;
		expect(seen).toEqual(["offline", pin, "offline", second]);
	} finally {
		off();
	}
	expect(feed.latest()).toBeUndefined();
});

test("a conversation can open Web Blender before the first scene subscription", async () => {
	const h = await harness({
		routeTool: "web_blender_studio",
		firstRound: (_tools, _question, messages) =>
			searchThenDelegate(
				(c) => c.id === "web-blender.studio",
				"Web Blender を開いて",
				{ announcement: "共同モデリングを開きます。", impact: "none" },
			)(messages),
		specialist: () => ({
			action: "reply",
			text: "Web Blender の画面で部品を選んでください。",
		}),
	});
	try {
		const response = await h.request("/api/runs", {
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text: "Web Blender を開いて",
		});
		expect(response.status).toBe(202);
		const run = await response.json();
		const done = await h.dialogue.waitForTerminal(run.id, { timeoutMs: 6000 });
		expect(done?.status, done?.error ?? "").toBe("completed");
		const owner = (
			await (await h.request("/api/conversations/main/specialist")).json()
		).session;
		expect(owner).toMatchObject({
			toolchainId: "web-blender.studio",
			adapterRef: "adapter:web-blender@1",
			state: "active",
		});
	} finally {
		await h.close();
	}
});

test("observations follow the learning switch and keep a single memory per work", async () => {
	const h = await harness({ resources: true, memory: true });
	try {
		const memory = h.memory!;
		const write = (revision: number, status = "adopted") =>
			h.store.write((db) =>
				memory.recordObservedResultInTransaction(
					db,
					modelMemory(pin + "-1", revision, {
						projectId: 1,
						projectTitle: "台座",
						status,
						revision,
						size: [80, 80, 5],
					}),
				),
			);
		const facts = () =>
			h.store.read((db) =>
				memory.observedResultItemsInTransaction(db, "web-blender"),
			);
		await memory.setEnabled(false);
		await write(1);
		expect(facts()).toHaveLength(0);
		await memory.setEnabled(true);
		await write(2);
		await write(2);
		expect(facts().map((r) => r.resultId)).toEqual([pin + "-1"]);
		await write(3);
		expect(
			memory.list().filter((item) => item.status === "active"),
		).toHaveLength(1);
		await write(4, "deleted");
		expect(
			memory.list().filter((item) => item.status === "active"),
		).toHaveLength(1);
		expect(
			JSON.stringify(memory.list().filter((i) => i.status === "active")),
		).toContain("一覧から削除");
		expect([...new Set(facts().map((r) => r.resultId))]).toEqual([pin + "-1"]);
	} finally {
		await h.close();
	}
});

test("saved span checks survive loading without accepting invalid axes or tolerances", async () => {
	const expected = {
		kind: "span" as const,
		part: "rest",
		axis: "z" as const,
		mm: 42,
		toleranceMm: 0.5,
	};
	const read = (measurement: unknown) =>
		createStudioClient(async () =>
			Response.json({
				sceneId: pin,
				revision: 2,
				label: "measured",
				source: "s",
				sourceHash: hash,
				glbHash: hash,
				partIds: {},
				params: {},
				report: {
					parts: {},
					contacts: [],
					checks: [{ expected: measurement, actual: 42.1, passed: true }],
				},
				constraints: [measurement],
			}),
		).read(pin, 2);
	const saved = await read(expected);
	expect(saved.report.checks).toEqual([
		{ expected, actual: 42.1, passed: true },
	]);
	expect(saved.constraints).toEqual([expected]);
	await expect(read({ ...expected, axis: "bad" })).rejects.toThrow();
	await expect(read({ ...expected, toleranceMm: -1 })).rejects.toThrow();
});
