import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectsClient } from "../../../client/projects";
import { createTransport } from "../../../client/transport";
import {
	CONVERSATION_DEFAULT_PRINCIPAL,
	createConversationService,
} from "../../domains/conversation";
import {
	createProjectOutput,
	createProjects,
	registerProjects,
} from "../../domains/projects";
import { openStore } from "../../infrastructure/sqlite";
import { createApp } from "../app";
import { migrations } from "../migrations";

test("the authenticated API saves and opens a project from a second conversation without indexing it in ordinary history", async () => {
	const directory = mkdtempSync(join(tmpdir(), "eumenes-project-route-"));
	const store = openStore(join(directory, "state.sqlite"), migrations);
	const projects = createProjects({ store });
	const app = createApp({
		origin: "http://localhost",
		token: "fixture-access",
		modules: [
			{
				mount: (app) =>
					registerProjects(app, projects, CONVERSATION_DEFAULT_PRINCIPAL),
			},
		],
	});
	const request = (path: string, init?: RequestInit) => app.request(path, init);
	const auth = { Authorization: "Bearer fixture-access" };
	const post = (path: string, data: unknown) =>
		request(path, {
			method: "POST",
			headers: { ...auth, "Content-Type": "application/json" },
			body: JSON.stringify(data),
		});
	try {
		expect((await request("/api/projects")).status).toBe(401);
		const first = await post("/api/projects/intake", {
			requestId: crypto.randomUUID(),
			conversationId: "first",
			text: "PROJECT_ROUTE_MARKER",
		});
		expect(first.status).toBe(201);
		expect(first.headers.get("cache-control")).toBe("no-store");
		const created = await first.json();
		const shown = {
			conversationId: "first",
			sessionId: crypto.randomUUID(),
			generation: 1,
			view: {
				kind: "workspace" as const,
				folderId: null,
				project: null,
				query: "",
				history: [created.projectId],
				requirements: [],
				tasks: [],
			},
		};
		const receipt = await post("/api/projects/screen", shown);
		expect(receipt.status).toBe(200);
		expect(receipt.headers.get("cache-control")).toBe("no-store");
		const ref = await receipt.json();
		expect(ref).toEqual({
			focus: expect.stringMatching(/^[a-z0-9]{32}$/),
			contentRevision: expect.any(Number),
		});
		expect(JSON.stringify(ref)).not.toContain(created.projectId);
		expect(
			(await post("/api/projects/screen", { ...shown, owner: "someone" }))
				.status,
		).toBe(400);
		expect(
			(
				await post("/api/projects/screen", {
					...shown,
					view: { ...shown.view, history: [] },
				})
			).status,
		).toBe(409);
		const client = projectsClient({
			...createTransport("http://localhost/"),
			call: async (path, options) =>
				request(path, {
					...options,
					headers: { ...auth, "Content-Type": "application/json" },
				}),
		});
		expect(await client.projects.screen(shown)).toEqual(ref);
		expect((await request("/api/projects/change-control")).status).toBe(401);
		expect(await client.projects.setChangesStopped(true)).toEqual({
			stopped: true,
		});
		expect(await client.projects.changeControl()).toEqual({ stopped: true });
		expect(
			(
				await post("/api/projects/intake", {
					requestId: crypto.randomUUID(),
					conversationId: "second",
					text: "new",
				})
			).status,
		).toBe(409);
		expect(await client.projects.screen(shown)).toEqual(ref);
		expect(await client.projects.setChangesStopped(false)).toEqual({
			stopped: false,
		});
		const second = await post("/api/projects/intake", {
			requestId: crypto.randomUUID(),
			conversationId: "second",
			projectId: created.projectId,
			text: "Continue",
		});
		expect(second.status).toBe(201);
		expect(await second.json()).toMatchObject({
			projectId: created.projectId,
			conversationId: "second",
		});
		expect(
			(
				await post(
					`/api/projects/${created.projectId}/requests/${created.requestId}/plan`,
					{},
				)
			).status,
		).toBe(503);
		const detail = await request(`/api/projects/${created.projectId}`, {
			headers: auth,
		});
		expect(await detail.json()).toMatchObject({
			requests: [
				{ conversationId: "second", previousId: created.requestId },
				{ conversationId: "first", id: created.requestId },
			],
		});
		const conversation = createConversationService(store);
		expect(conversation.get("first").messages).toEqual([]);
		expect(conversation.get("second").messages).toEqual([]);
	} finally {
		await store.close();
		rmSync(directory, { recursive: true });
	}
});

test("the project stream exposes only the requested active execution and closes after release", async () => {
	const directory = mkdtempSync(join(tmpdir(), "eumenes-project-stream-"));
	const store = openStore(join(directory, "state.sqlite"), migrations);
	const owner = CONVERSATION_DEFAULT_PRINCIPAL;
	const output = createProjectOutput();
	let active = true;
	let linkedProject = "";
	const projects = createProjects({
		store,
		output,
		execution: {
			verifiedInTransaction: () => false,
			acceptInTransaction: () => {
				throw new Error("unexpected_execution");
			},
			activeInTransaction(_db, id) {
				return active && id === linkedProject
					? [
							{
								projectId: id,
								requestId: "test-request",
								taskId: "test-task",
								executionId: "test-execution",
								label: "境界日の作業",
								projectTitle: "履歴検索",
								assignee: "codex-cli",
								status: "running",
								observedAt: "2026-12-19",
							},
						]
					: [];
			},
			forgetInTransaction: () => {
				active = false;
			},
		},
	});
	const app = createApp({
		origin: "http://localhost",
		token: "fixture-access",
		modules: [{ mount: (app) => registerProjects(app, projects, owner) }],
	});
	try {
		const intake = await projects.stage(owner, {
			requestId: crypto.randomUUID(),
			conversationId: "first",
			text: "Work request",
		});
		linkedProject = (await projects.settleProject(owner, intake.requestId))
			.projectId;
		output.push("test-execution", "VISIBLE_EVENT");
		output.push("unrelated", "OTHER_EVENT");
		const response = await app.request(
			`/api/projects/${linkedProject}/executions/test-execution/events`,
			{ headers: { Authorization: "Bearer fixture-access" } },
		);
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(response.headers.get("content-type")).toBe("text/event-stream");
		await projects.forget(owner, linkedProject);
		const frames = await response.text();
		expect(frames).toContain("VISIBLE_EVENT");
		expect(frames).not.toContain("OTHER_EVENT");
		expect(frames).toContain('"type":"ended"');
		expect(projects.workspace(owner).active).toEqual([]);
	} finally {
		output.drop("test-execution");
		output.drop("unrelated");
		await store.close();
		rmSync(directory, { recursive: true });
	}
});
