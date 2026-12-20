import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	CONVERSATION_DEFAULT_PRINCIPAL,
	createConversationService,
	registerConversation,
} from "../../domains/conversation";
import { registerDialogue, type DialogueService } from "../../domains/dialogue";
import type { Run } from "../../domains/dialogue/contracts";
import {
	createProjects,
	createProjectDocumentResource,
	projectDocumentInTransaction,
	workspaceLocks,
	registerProjects,
	type PrivatePlanner,
	type ProjectPlan,
} from "../../domains/projects";
import { createCapabilities } from "../../domains/capabilities";
import { localWorkspaceGuards } from "../../domains/kanban";
import { offlineBundleHost } from "../toolchain/toolchain-adapters";
import { createProjectToolDispatch } from "./toolchain";
import { parseResourceUri } from "../../domains/resources/contracts";
import {
	createActionRequests,
	createAdapterRegistry,
	registerToolchainActions,
} from "../../domains/tool-runtime";
import {
	createProjectDocumentsAdapter,
	createProjectsAdapter,
} from "./adapter";
import { registerResourceRoutes } from "../resources";
import { createResourceAccess } from "../resources/access";
import { createApp } from "../app";
import { openStore } from "../../infrastructure/sqlite";
import { openProjectStorage } from "./storage";
import { migrations } from "../migrations";
import { projectDialogue } from "./dialogue";
import { createProjectExecution, type TaskRuntime } from "./execution";
import type { ClaudeObservation } from "../../../packages/coding-runner/src/claude-contracts";

test.each([
	"normal",
	"evicted",
	"delegated",
	"no-delegation",
	"stale-approval",
	"revise",
	"requirements",
] as const)(
	"project conversation preserves approval, questions and reports (%s)",
	async (scenario) => {
		const dir = mkdtempSync(join(tmpdir(), "eumenes-project-through-"));
		const store = openStore(join(dir, "data.sqlite"), migrations);
		const storage = await openProjectStorage(store, join(dir, "data.sqlite"));
		const owner = CONVERSATION_DEFAULT_PRINCIPAL;
		const conversation = createConversationService(store);
		const privateText = "fixture_approved_project_not_in_history";
		const ambiguous = "案件検索を使いやすくして";
		const firstQuestion = "どんな検索で、期待した案件が見つかりませんか？";
		const firstAnswer = "終了日を指定した検索で、当日の案件が出ません。";
		const nextQuestion = "終了日当日は、時刻を問わずすべて表示しますか？";
		const nextAnswer = "はい、当日中の案件はすべて表示してください。";
		const file = "example.ts";
		let clock = Date.now();
		const now = () => clock;
		const failsFirst = scenario === "delegated" || scenario === "no-delegation";
		const common = {
			workspaceRef: scenario === "normal" ? "eumenes" : "fixture",
			conditions: ["C1"],
			readablePaths: [file],
			writablePaths: [],
		};
		const payload: ProjectPlan = {
			design: "末尾の境界を含める",
			plan: "検索を修正して登録済みの試験で確認する。",
			conditions: [{ id: "C1", text: "末尾の日が検索に含まれる" }],
			delegations: failsFirst
				? [
						{
							id: "D1",
							description: "境界の修正と検査",
							tasks: ["T1"],
							verificationTasks: ["T2"],
							conditions: ["C1"],
							maxAttempts: 1,
							expiresAt: now() + 600_000,
						},
					]
				: [],
			tasks: [
				{
					...common,
					id: "T1",
					label: "検索実装",
					assignee: "claude-code",
					mode: "edit",
					after: [],
					writablePaths: [file],
				},
				{
					...common,
					id: "T2",
					label: "登録済みの検査",
					assignee: "codex-cli",
					mode: "verify",
					after: ["T1"],
					checks: [["test", "./example.test.ts"]],
				},
			],
		};
		const calls: string[] = [];
		let verifications = 0;
		const observations = new Map<string, ClaudeObservation>();
		const questionId = crypto.randomUUID();
		const observation = (
			id: string,
			state: ClaudeObservation["state"],
			seq: number,
			done = false,
		): ClaudeObservation => ({
			executionId: id,
			state,
			seq,
			managedExecutionStopped: done,
		});
		const runtime: TaskRuntime = {
			available: () => true,
			async start(
				task,
				_run,
				item,
				_material,
				answers,
				edits,
				_authorized,
				repair,
			) {
				if (scenario === "normal") {
					expect(task.workspace).toBe("eumenes");
					expect(
						storage.store.read((db) => workspaceLocks.read(db, task.workspace)),
					).toMatchObject({
						epoch: task.executionId,
						state: "held",
					});
					expect(
						store.read((db) => localWorkspaceGuards(db, task.workspace)),
					).toEqual([]);
					expect(
						storage.store.read((db) =>
							db
								.query(
									"SELECT workspace FROM development_supervision_project_tasks WHERE execution_id=?",
								)
								.get(task.executionId),
						),
					).toEqual({ workspace: "eumenes" });
				}
				calls.push(task.assignee);
				if (repair) {
					expect(repair).toMatchObject({
						ref: "checked",
						check: ["test", "./example.test.ts"],
						exitCode: 1,
					});
					expect(edits).toEqual([
						{
							path: file,
							digest: "edited-by-fixture",
							targetRevision: "working",
						},
					]);
					const result: ClaudeObservation = {
						...observation(task.executionId, "finished", 1, true),
						structuredEvidence: [
							{
								ref: "repaired",
								executionId: task.executionId,
								targetRevision: "working",
								inputDigest: "v3",
								text: "Corrected",
								kind: "edit",
								path: file,
							},
						],
					};
					observations.set(task.executionId, result);
					return result;
				}
				if (task.assignee === "codex-cli" && answers.length === 1) {
					expect(answers[0]?.answer).toBe("はい、末尾も含めてください");
					const asked = {
						...observation(task.executionId, "finished", 1, true),
						summary: JSON.stringify({
							question: "登録済み試験で確認してよいですか？",
						}),
					};
					observations.set(task.executionId, asked);
					return asked;
				}
				if (task.assignee === "codex-cli")
					expect(answers.map(({ answer }) => answer)).toEqual([
						"はい、末尾も含めてください",
						"はい、登録済み試験を使ってください",
					]);
				const failed =
					item.mode === "verify" && ++verifications === 1 && failsFirst;
				const value =
					item.mode === "edit"
						? {
								...observation(task.executionId, "waiting", 1),
								question: {
									id: questionId,
									prompt: "この条件でよいですか？",
									expiresAt: Date.now() + 30_000,
									inputSchema: {},
								},
							}
						: {
								...observation(
									task.executionId,
									failed ? "failed" : "finished",
									1,
									true,
								),
								structuredEvidence: [
									{
										ref: "checked",
										executionId: task.executionId,
										targetRevision: "working",
										inputDigest: "v2",
										text: "Check ran",
										kind: "check" as const,
										passed: !failed,
										exitCode: failed ? 1 : 0,
										check: {
											executable: "/bun",
											args: ["test", "./example.test.ts"],
											cwd: "/fixture",
										},
									},
								],
							};
				observations.set(task.executionId, value);
				return value;
			},
			async inspect(task) {
				return observations.get(task.executionId) ?? null;
			},
			async stop(task) {
				return observation(task.executionId, "stopped", 100, true);
			},
			async answer(task, id, _operation, answer) {
				expect(id).toBe(questionId);
				expect(answer).toBe("はい、末尾も含めてください");
				const executionId = task.executionId;
				observations.set(executionId, {
					...observation(executionId, "finished", 2, true),
					structuredEvidence: [
						{
							ref: "edited",
							executionId,
							targetRevision: "working",
							inputDigest: "v2",
							text: "Edit",
							kind: "edit",
							path: file,
						},
					],
				});
			},
			current: () => true,
			editDigest: () => "edited-by-fixture",
		};
		const execution = createProjectExecution({
			store: storage.store,
			workspaceOccupied: storage.workspaceOccupied,
			projects: () => projects,
			runtime,
			dropOutput: () => {},
			now,
		});
		const plannerInputs: Parameters<PrivatePlanner["prepare"]>[0][] = [];
		const projects = createProjects({
			store: storage.store,
			transactions: storage.transactions,
			now,
			execution: execution.port,
			planner: {
				verifiedInTransaction: () => true,
				async prepare(input) {
					plannerInputs.push(input);
					return payload;
				},
			},
		});
		const capabilities = createCapabilities(store, new Set(["projects"]), {
			bundleHost: offlineBundleHost,
		});
		await capabilities.seed();
		// Reproduce the previous publication, including its document route, after upgrading.
		await store.write((db) => {
			capabilities.publishToolchainRevisionInTransaction(
				db,
				"projects.manage",
				"toolchain:projects.manage@2",
			);
			capabilities.publishArtifactRevisionInTransaction(
				db,
				"projects.workspace",
				"artifact:projects.workspace@2",
			);
			capabilities.publishArtifactRevisionInTransaction(
				db,
				"projects.document",
				"artifact:projects.document@1",
			);
		});
		const routed = projectDialogue(
			projects,
			async ({ text, pending, conversationId, projects: candidates }) => {
				if (conversationId === "b")
					return {
						action: "continue",
						projectId: candidates[0]?.id ?? null,
						requestId: null,
						delegations: [],
						requirementsQuestion: null,
					};
				const context = pending[0];
				const action =
					text === "こんにちは"
						? "ordinary"
						: !context
							? "new"
							: context.requirements
								? "requirements"
								: text === "実行中の計画を修正してください"
									? "revise"
									: context.question
										? "answer"
										: "approve";
				if (context?.requirements && text === nextAnswer) {
					expect(context.requirements.question.text).toBe(nextQuestion);
					expect(context.requirements.history.map((m) => m.text)).toEqual([
						ambiguous,
						firstQuestion,
						firstAnswer,
					]);
				}
				if (scenario === "stale-approval" && action === "approve" && context)
					await projects.plan(
						owner,
						context.request.projectId,
						context.request.id,
						AbortSignal.timeout(2000),
					);
				return {
					action,
					projectId: context?.request.projectId ?? null,
					requestId: context?.request.id ?? null,
					requirementsQuestion:
						text === ambiguous
							? firstQuestion
							: text === firstAnswer
								? nextQuestion
								: null,
					delegations:
						action === "approve" && scenario === "delegated" ? ["D1"] : [],
				};
			},
			() => [],
			{
				wake: () => {},
				dispatch: createProjectToolDispatch(
					storage.store,
					projects,
					() => capabilities,
					store,
				),
			},
		);
		const ordinary: DialogueService["submit"] = async (input, accept) => {
			const id = crypto.randomUUID();
			await store.write((db) => {
				accept?.(db);
				conversation.appendInTransaction(db, {
					id,
					conversationId: input.conversationId,
					role: "user",
					text: input.text,
					runId: id,
					createdAt: new Date().toISOString(),
				});
			});
			return { id } as Run;
		};
		const actions = createActionRequests({
			store,
			scope: owner,
			capabilities,
			registry: createAdapterRegistry([
				createProjectsAdapter(projects),
				createProjectDocumentsAdapter(projects),
			]),
		});
		const access = createResourceAccess({
			store,
			kinds: () => store.read(capabilities.resourceKindsInTransaction),
			adapters: [createProjectDocumentResource(owner, storage.transactions)],
		});
		const app = createApp({
			token: "fixture-access",
			origin: "http://localhost",
			modules: [
				{
					mount(router) {
						registerDialogue(
							router,
							{
								submit: ordinary,
								conversationResources: () => ({ messages: [], resources: [] }),
							} as unknown as DialogueService,
							routed,
						);
						registerConversation(router, conversation, routed.display);
						registerProjects(router, projects, owner);
						registerResourceRoutes(router, { access });
						registerToolchainActions(router, actions);
					},
				},
			],
		});
		const auth = { Authorization: "Bearer fixture-access" };
		const submit = (
			text: string,
			conversationId: string,
			requestId = crypto.randomUUID(),
		) =>
			app.request("/api/runs", {
				method: "POST",
				headers: { ...auth, "Content-Type": "application/json" },
				body: JSON.stringify({ conversationId, requestId, text }),
			});
		const send = async (text: string, conversationId = "a") => {
			const response = await submit(text, conversationId);
			expect(response.status).toBe(202);
			return (await response.json()) as Run;
		};
		const resolve = (uri: string) =>
			app.request("/api/resources/resolve?uri=" + encodeURIComponent(uri), {
				headers: auth,
			});
		const artifact = (target: string) =>
			app.request(
				"/api/toolchain-artifacts/artifact%3Aprojects.document%401/sources/document?" +
					new URLSearchParams({ target }),
				{ headers: auth },
			);
		try {
			await send("こんにちは");
			if (scenario === "requirements") {
				const id = crypto.randomUUID();
				const first = await submit(ambiguous, "a", id);
				expect(first.status).toBe(202);
				const firstRun = (await first.json()) as Run;
				expect(await (await submit(ambiguous, "a", id)).json()).toEqual(
					firstRun,
				);
				const [project] = projects.list(owner);
				const [request] = projects.detail(owner, project!.id).requests;
				const workspace = async () =>
					(await app.request("/api/projects", { headers: auth })).json();
				const waiting = [
					{
						projectId: project!.id,
						requestId: request!.id,
						title: ambiguous,
						folderId: null,
					},
				];
				expect(await workspace()).toMatchObject({
					requirementsPending: waiting,
					active: [],
				});
				expect(
					routed
						.display(conversation.get("a"))
						.messages.find(({ id }) => id === firstRun.answerMessageId)?.text,
				).toBe(firstQuestion);
				const blocked = await app.request(
					`/api/projects/${project!.id}/requests/${request!.id}/plan`,
					{ method: "POST", headers: auth },
				);
				expect(blocked.status).toBe(409);
				expect(await blocked.json()).toEqual({
					error: "project_requirements_pending",
				});
				const partial = await send(firstAnswer);
				expect(
					routed
						.display(conversation.get("a"))
						.messages.find(({ id }) => id === partial.answerMessageId)?.text,
				).toBe(nextQuestion);
				expect(await workspace()).toMatchObject({
					requirementsPending: waiting,
					active: [],
				});
				expect(plannerInputs).toEqual([]);
				expect(routed.resources("a").resources).toEqual([]);
				await execution.step();
				expect(calls).toEqual([]);
				await send(nextAnswer);
				expect(await workspace()).toMatchObject({
					requirementsPending: [],
					active: [],
				});
				expect(projects.detail(owner, project!.id).requests).toHaveLength(1);
				expect(
					plannerInputs.map(({ messages }) => messages.map(({ text }) => text)),
				).toEqual([
					[ambiguous, firstQuestion, firstAnswer, nextQuestion, nextAnswer],
				]);
				const ordinaryHistory = conversation
					.get("a")
					.messages.map((m) => m.text);
				for (const body of [
					ambiguous,
					firstQuestion,
					firstAnswer,
					nextQuestion,
					nextAnswer,
				])
					expect(ordinaryHistory).not.toContain(body);
			} else {
				await send(privateText);
			}
			await execution.step();
			expect(calls).toEqual([]);
			expect(
				routed
					.display(conversation.get("a"))
					.messages.map((m) => m.text)
					.join(" "),
			).toContain("この計画で実装を始めていいですか？");
			const [planChip] = routed.resources("a").resources;
			expect(planChip).toMatchObject({
				label: "設計・実装計画書",
				actions: ["open"],
			});
			const planTarget = parseResourceUri(planChip!.uri)!.id;
			const openedPlan = await artifact(planTarget);
			expect(openedPlan.status).toBe(200);
			expect(openedPlan.headers.get("cache-control")).toBe("no-store");
			expect(await openedPlan.json()).toMatchObject({
				data: { kind: "plan", plan: payload },
			});
			expect(await (await resolve(planChip!.uri)).json()).toMatchObject({
				ok: true,
				resource: {
					adapterRef: "adapter:project-documents@1",
					targetRef: planTarget,
				},
			});
			expect(
				storage.store.read((db) =>
					projectDocumentInTransaction(db, owner, planTarget),
				),
			).toMatchObject({ kind: "plan", plan: payload });
			expect(JSON.stringify(routed.resources("a"))).not.toContain(payload.plan);
			if (scenario === "stale-approval") {
				const id = crypto.randomUUID();
				for (let delivery = 0; delivery < 2; delivery++) {
					const rejected = await submit(
						"その内容で実装を始めてください",
						"a",
						id,
					);
					expect(rejected.status).toBe(409);
					expect(await rejected.json()).toEqual({
						error: "project_revision_changed",
					});
				}
				await execution.step();
				expect(calls).toEqual([]);
				return;
			}
			await send("その内容で実装を始めてください");
			await execution.step();
			expect(calls).toEqual(["claude-code"]);
			if (scenario === "revise") {
				const id = projects.list(owner)[0]!.id;
				const original = projects.detail(owner, id).requests[0]!;
				await send("実行中の計画を修正してください");
				await execution.step();
				const [revised, prior] = projects.detail(owner, id).requests;
				expect(revised).toMatchObject({
					previousId: original.id,
					sourceState: "current",
				});
				expect(prior).toMatchObject({
					id: original.id,
					sourceState: "superseded",
				});
				expect(projects.turns.context(owner, "a")).toHaveLength(1);
				expect(calls).toEqual(["claude-code"]);
				expect(projects.workspace(owner).active).toEqual([]);
				return;
			}
			expect(
				routed
					.display(conversation.get("a"))
					.messages.some((m) => m.id === questionId),
			).toBe(true);
			await send("はい、末尾も含めてください");
			await execution.step();
			await execution.step();
			expect(calls).toEqual(["claude-code", "codex-cli"]);
			expect(
				routed
					.display(conversation.get("a"))
					.messages.some(
						({ text }) => text === "登録済み試験で確認してよいですか？",
					),
			).toBe(true);
			if (scenario === "evicted") {
				const codex = projects
					.workspace(owner)
					.active.find(({ assignee }) => assignee === "codex-cli")!;
				const receipt = observations.get(codex.executionId!);
				observations.set(codex.executionId!, {
					...receipt!,
					summary: undefined,
				});
				clock += 61_000;
				await execution.step();
				expect(projects.turns.context(owner, "a")[0]?.question?.id).toBe(
					codex.executionId!,
				);
			}
			await send("はい、登録済み試験を使ってください");
			if (scenario === "evicted")
				await storage.store.write((db) =>
					db.run("DELETE FROM project_workspace_guards"),
				);
			await execution.step();
			await execution.step();
			if (scenario === "delegated") {
				await execution.step();
				await execution.step();
				expect(calls).toEqual([
					"claude-code",
					"codex-cli",
					"codex-cli",
					"claude-code",
					"codex-cli",
				]);
			}
			const detail = projects.detail(owner, projects.list(owner)[0]!.id);
			if (scenario === "no-delegation") {
				expect(detail.reports[0]?.status).toBe("remaining");
				expect(calls).toEqual(["claude-code", "codex-cli", "codex-cli"]);
				return;
			}
			if (scenario !== "delegated")
				expect(calls).toEqual(["claude-code", "codex-cli", "codex-cli"]);
			expect(detail.reports).toHaveLength(1);
			expect(detail.reports[0]?.status).toBe("completed");
			expect(detail.reports[0]?.body).toContain(
				"合格 Bun test ./example.test.ts",
			);
			expect(detail.reports[0]?.body).toContain("変更 example.ts");
			expect(conversation.get("a").messages.map(({ text }) => text)).toEqual([
				"こんにちは",
			]);
			expect(
				routed
					.display(conversation.get("a"))
					.messages.some((m) => m.id === detail.reports[0]?.id),
			).toBe(true);
			expect(
				projects
					.list(owner, "計画の必須条件を検証しました")
					.map(({ id }) => id),
			).toEqual([detail.project.id]);
			await send("この案件の続きを計画してください", "b");
			const [priorRequest] = detail.requests;
			const [priorVersion] = detail.versions;
			const [priorReport] = detail.reports;
			if (!priorRequest || !priorVersion || !priorReport)
				throw new Error("fixture project has no completed request");
			expect(plannerInputs[1]?.previous?.id).toBe(priorVersion.id);
			expect(plannerInputs[1]?.previousOutcome).toEqual({
				requestId: priorRequest.id,
				answers: expect.arrayContaining([
					expect.objectContaining({
						prompt: "この条件でよいですか？",
						answer: "はい、末尾も含めてください",
					}),
					expect.objectContaining({
						prompt: "登録済み試験で確認してよいですか？",
						answer: "はい、登録済み試験を使ってください",
					}),
				]),
				decision: "approve",
				report: {
					versionId: priorVersion.id,
					status: "completed",
					body: priorReport.body,
				},
			});
			expect(projects.workspace(owner).active).toEqual([]);
			const continued = projects.detail(owner, detail.project.id).requests[0]!;
			expect(
				storage.store.read((db) =>
					projects.workflow.earlierCompletedRequest(db, continued),
				),
			).toBe(priorRequest.id);
			const [reportChip] = routed
				.resources("a")
				.resources.filter(({ label }) => label === "完了報告");
			expect(routed.resources("b").resources).toEqual(
				expect.arrayContaining([planChip!, reportChip!]),
			);
			const reportTarget = parseResourceUri(reportChip!.uri)!.id;
			expect(
				storage.store.read((db) =>
					projectDocumentInTransaction(db, owner, reportTarget),
				),
			).toMatchObject({ kind: "report", body: priorReport.body });
			const responses = "/api/conversations/b/resources";
			const continuedResources = await app.request(responses, {
				headers: auth,
			});
			expect(await continuedResources.json()).toMatchObject({
				resources: expect.arrayContaining([planChip!, reportChip!]),
			});
			expect(await (await artifact(reportTarget)).json()).toMatchObject({
				data: { body: priorReport.body },
			});
			const forgotten = await app.request(
				`/api/projects/${detail.project.id}/sources/${priorRequest.inputId}`,
				{
					method: "DELETE",
					headers: auth,
				},
			);
			expect(forgotten.status).toBe(204);
			expect(
				await (await app.request(responses, { headers: auth })).json(),
			).toEqual({ messages: [], resources: [] });
			for (const chip of [planChip!, reportChip!]) {
				expect((await resolve(chip.uri)).status).toBe(404);
				const opened = await artifact(parseResourceUri(chip.uri)!.id);
				expect(opened.status).toBe(404);
				expect(await opened.json()).toEqual({ error: "target_not_found" });
			}
			expect(routed.resources("a").resources).toEqual([]);
			expect(routed.resources("b").resources).toEqual([]);
			for (const ref of [planTarget, reportTarget]) {
				expect(
					storage.store.read((db) =>
						projectDocumentInTransaction(db, owner, ref),
					),
				).toBeNull();
			}
		} finally {
			await execution.close();
			await storage.close();
			await store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	},
);
