import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
	createConversationService,
	CONVERSATION_DEFAULT_PRINCIPAL as owner,
} from "../../domains/conversation";
import { registerDialogue, type DialogueService } from "../../domains/dialogue";
import { createProjects, type ProjectPlan } from "../../domains/projects";
import { projectStorageFixture } from "./storage.fixture";
import { createApp } from "../app";
import { projectDialogue, type ProjectIntent } from "./dialogue";

// The legacy binding remains available on rollback. Exercise it separately from the new consultation path.
test("the previous intake omits a project beyond the first 30 and a ninth request and cannot continue a clarification", async () => {
	const dir = mkdtempSync(join(tmpdir(), "project-baseline-"));
	const storage = await projectStorageFixture(join(dir, "baseline.sqlite"));
	try {
		const conversation = createConversationService(storage.main);
		let clock = Date.now();
		let plans = 0;
		const projects = createProjects({
			...storage,
			now: () => ++clock,
			planner: {
				verifiedInTransaction: () => true,
				async prepare(): Promise<ProjectPlan> {
					plans++;
					return {
						design: "履歴の期間指定",
						plan: `期間解除の検査 第${plans}版`,
						conditions: [{ id: "C1", text: "解除後に全件が表示される" }],
						delegations: [],
						tasks: [
							{
								id: "T1",
								label: "件数照合",
								workspaceRef: "test",
								assignee: "codex-cli",
								mode: "verify",
								conditions: ["C1"],
								after: [],
								readablePaths: ["search.test.ts"],
								writablePaths: [],
								checks: [["test", "./search.test.ts"]],
							},
						],
					};
				},
			},
		});
		async function add(
			title: string,
			conversationId = "here",
			question?: string,
		) {
			const requestId = crypto.randomUUID();
			await projects.stage(owner, { requestId, conversationId, text: title });
			return projects.settleProject(owner, requestId, {
				title,
				requirements: question ? { replyTo: null, question } : undefined,
			});
		}
		const target = await add("履歴検索");
		const plan = () =>
			projects.plan(
				owner,
				target.projectId,
				target.requestId,
				AbortSignal.timeout(2000),
			);
		const previous = await plan();
		const current = await plan();
		expect(current.version.previousId).toBe(previous.version.id);
		const ref = {
			projectId: target.projectId,
			requestId: target.requestId,
			versionId: current.version.id,
		};
		expect(
			await storage.store.write((db) =>
				projects.workflow.finishInTransaction(db, ref, {
					complete: false,
					body: "解除後の全件表示が未確認",
				}),
			),
		).toBe(true);
		for (let i = 0; i < 28; i++)
			await add(`案件${i}`, i < 6 ? "here" : "elsewhere");
		const other = await add("履歴検索", "elsewhere");
		const requirements = await add(
			"注文検索",
			"here",
			"どの項目で検索しますか？",
		);
		const waiting = await add("日報");
		await storage.store.write((db) =>
			projects.workflow.questionInTransaction(db, {
				id: crypto.randomUUID(),
				projectId: waiting.projectId,
				requestId: waiting.requestId,
				prompt: "表の設定を維持しますか？",
				taskId: "T1",
				executionId: crypto.randomUUID(),
				deadline: clock + 60_000,
				createdAt: new Date(clock).toISOString(),
			}),
		);
		const list = projects.list(owner);
		expect(list).toHaveLength(32);
		expect(list.at(-1)?.id).toBe(target.projectId);
		expect(projects.list(owner, "履歴検索").map((p) => p.id)).toEqual([
			other.projectId,
			target.projectId,
		]);
		const before = projects.detail(owner, target.projectId);
		expect(before.reports[0]?.status).toBe("remaining");
		expect(before.versions).toHaveLength(2);
		const offered: Parameters<ProjectIntent>[0][] = [];
		const effects: string[] = [];
		const dialogue = projectDialogue(
			projects,
			async (input) => {
				offered.push(input);
				return {
					action: "clarify",
					projectId: null,
					requestId: null,
					delegations: [],
				};
			},
			() => [],
			{
				wake: () => {
					effects.push("wake");
				},
				async dispatch(op) {
					effects.push(op);
					throw new Error("unexpected_operation");
				},
			},
		);
		const service = {
			async submit() {
				effects.push("ordinary");
				throw new Error("unexpected_general");
			},
		} as unknown as DialogueService;
		const app = createApp({
			token: "test-project",
			origin: "http://localhost",
			modules: [
				{
					mount(router) {
						registerDialogue(router, service, dialogue);
					},
				},
			],
		});
		const sessionId = crypto.randomUUID();
		const select = (projectId: string, generation: number) => {
			const { project, requests } = projects.detail(owner, projectId);
			const request = requests[0]!;
			return projects.screens.issue(owner, {
				conversationId: "here",
				sessionId,
				generation,
				view: {
					kind: "workspace",
					query: "",
					folderId: null,
					history: list.map((p) => p.id),
					project: {
						id: project.id,
						updatedAt: project.updatedAt,
						requestId: request.id,
						versionId: request.versionId,
						contactGeneration: request.contactGeneration,
					},
					requirements: [],
					tasks: [],
				},
			});
		};
		const first = select(other.projectId, 1);
		const second = select(target.projectId, 2);
		const sent = {
			...second,
			sessionId,
			sequence: 2,
			phase: "ready",
			selection: "selected",
		};
		const resolved = storage.store.read((db) =>
			projects.screens.resolveInTransaction(
				db,
				owner,
				"here",
				sent,
				sent,
				true,
			),
		);
		expect(resolved.target).toMatchObject({
			project: {
				id: target.projectId,
				requestId: target.requestId,
				versionId: current.version.id,
			},
		});
		expect(resolved.order?.history?.[31]).toBe(target.projectId);
		for (const [index, text] of [
			"次は何をすべき？",
			"これなら？",
			"二つ目で",
		].entries()) {
			const response = await app.request("/api/runs", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: "Bearer test-project",
				},
				body: JSON.stringify({
					requestId: crypto.randomUUID(),
					conversationId: "here",
					text,
					viewing: {
						screen: {
							artifactRevisionId: "artifact:projects.workspace@2",
							sessionId,
							sequence: index + 1,
							observedAt: new Date(clock).toISOString(),
							phase: "ready",
							selection: "selected",
							...(index === 0 ? first : second),
						},
					},
				}),
			});
			expect(response.status).toBe(409);
			expect(await response.json()).toEqual({
				error: "project_intent_unavailable",
			});
		}
		expect(offered).toHaveLength(3);
		for (const input of offered) {
			expect(input.projects).toHaveLength(30);
			expect(input.projects.some((p) => p.id === target.projectId)).toBe(false);
			expect(input.projects.some((p) => p.id === other.projectId)).toBe(true);
			expect(input.pending).toHaveLength(8);
			expect(input.pending.some((p) => p.request.id === target.requestId)).toBe(
				false,
			);
			expect(
				input.pending.find((p) => p.request.id === requirements.requestId)
					?.requirements?.question.text,
			).toBe("どの項目で検索しますか？");
			expect(
				input.pending.find((p) => p.request.id === waiting.requestId)?.question
					?.delivery,
			).toBe("waiting");
			expect(input).not.toHaveProperty("viewing");
		}
		expect(plans).toBe(2);
		expect(projects.detail(owner, target.projectId)).toEqual(before);
		expect(conversation.get("here").messages).toHaveLength(0);
		expect(projects.workspace(owner).active).toHaveLength(0);
		expect(effects).toEqual([]);
	} finally {
		await storage.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
