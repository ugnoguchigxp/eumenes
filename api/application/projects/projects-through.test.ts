import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	CONVERSATION_DEFAULT_PRINCIPAL,
	createConversationService,
} from "../../domains/conversation";
import type { DialogueService } from "../../domains/dialogue";
import type { Run } from "../../domains/dialogue/contracts";
import {
	createProjects,
	type PrivatePlanner,
	type ProjectPlan,
} from "../../domains/projects";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import { projectDialogue } from "./dialogue";
import { createProjectExecution, type TaskRuntime } from "./execution";
import type { ClaudeObservation } from "../../../packages/coding-runner/src/claude-contracts";

test.each([
	"normal",
	"evicted",
	"delegated",
	"no-delegation",
	"revise",
] as const)(
	"project conversation preserves approval, questions and reports (%s)",
	async (scenario) => {
		const dir = mkdtempSync(join(tmpdir(), "eumenes-project-through-"));
		const store = openStore(join(dir, "data.sqlite"), migrations);
		const owner = CONVERSATION_DEFAULT_PRINCIPAL;
		const conversation = createConversationService(store);
		const privateText = "fixture_approved_project_not_in_history";
		const file = "example.ts";
		let clock = Date.now();
		const now = () => clock;
		const failsFirst = scenario === "delegated" || scenario === "no-delegation";
		const common = {
			workspaceRef: "fixture",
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
			store,
			projects: () => projects,
			runtime,
			dropOutput: () => {},
			now,
		});
		const plannerInputs: Parameters<PrivatePlanner["prepare"]>[0][] = [];
		const projects = createProjects({
			store,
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
		const routed = projectDialogue(
			projects,
			async ({ text, pending, conversationId, projects }) => {
				if (conversationId === "b")
					return {
						action: "continue",
						projectId: projects[0]?.id ?? null,
						requestId: null,
						delegations: [],
					};
				const context = pending[0];
				const action =
					text === "こんにちは"
						? "ordinary"
						: !context
							? "new"
							: text === "実行中の計画を修正してください"
								? "revise"
								: context.question
									? "answer"
									: "approve";
				return {
					action,
					projectId: context?.request.projectId ?? null,
					requestId: context?.request.id ?? null,
					delegations:
						action === "approve" && scenario === "delegated" ? ["D1"] : [],
				};
			},
			() => [],
			{
				wake: () => {},
				answer: (input) => projects.workflow.answer(owner, input),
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
		const send = (text: string, conversationId = "a") =>
			routed.submit(
				{ conversationId, requestId: crypto.randomUUID(), text },
				ordinary,
			);
		try {
			await send("こんにちは");
			await send(privateText);
			await execution.step();
			expect(calls).toEqual([]);
			expect(
				routed
					.display(conversation.get("a"))
					.messages.map((m) => m.text)
					.join(" "),
			).toContain(payload.plan);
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
				await store.write((db) =>
					db.run("DELETE FROM kanban_workspace_guards"),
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
				store.read((db) =>
					projects.workflow.earlierCompletedRequest(db, continued),
				),
			).toBe(priorRequest.id);
		} finally {
			await execution.close();
			await store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	},
);
