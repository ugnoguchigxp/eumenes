import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PlanningChoice } from "../../domains/projects";
import { projectPlan } from "../../domains/projects/contracts";
import { waitFor } from "../../infrastructure/wait-for";
import { fixture, change } from "./consultation.fixture";
import { owner, trialFolders } from "./evaluation/kanban.fixture";
import { collectExternal } from "./preparation-external";
import { researchPublicDocumentation } from "./preparation-research";
import { preparedPlanner } from "./prepared-planner";
import { projectSessionPool } from "./session-pool";

test("preparation-only retains the selected worker for a later planning request", async () => {
	const dir = mkdtempSync(join(tmpdir(), "preparation-assignee-"));
	const pool = projectSessionPool({
		dataRoot: dir,
		codexExecutable: () => undefined,
		current: () => false,
		retired: async () => {},
		closed: () => true,
		reserve: async () => false,
	});
	try {
		const planner = preparedPlanner({
			pool,
			defaultAssignee: () => "claude-code",
			schema: projectPlan,
		});
		const saved = planner.select!({
			goal: "prepare",
			assignee: "codex-cli",
			externalResearch: "local_only",
		});
		expect(saved).toEqual({
			goal: "prepare",
			assignee: "codex-cli",
			externalResearch: "local_only",
		});
		expect(planner.select!({ ...saved, goal: "plan" })).toEqual({
			...saved,
			goal: "plan",
		});
	} finally {
		await pool.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("conversation retries retain scope, assignee and search permission until the user changes them", async () => {
	const dir = mkdtempSync(join(tmpdir(), "preparation-retry-"));
	const choices: PlanningChoice[] = [];
	const digest = "a".repeat(64);
	let sessions = 0;
	const searched: string[] = [];
	const research = researchPublicDocumentation(
		{
			async turn({ prompt, webSearch }) {
				expect(webSearch).toBe("live");
				searched.push(prompt);
				return { text: "[]", searches: 1, usage: null };
			},
		},
		() => "published",
	);
	const f = await fixture(dir, {
		conversationEntry: true,
		folderHost: trialFolders,
		preparation: {
			currentBasis: () => digest,
			async research(input, signal) {
				choices.push(input.choice);
				const { ready, external, externalStatus } = await collectExternal(
					input,
					[
						{
							topic: "zod:json-schema",
							reason: "案件の私的な調査理由",
							required: true,
						},
					],
					{ zod: "4.1.2" },
					research,
					signal,
				);
				return {
					ready,
					body: {
						sourceRevision: "fixture",
						basis: digest,
						scope: ["limit.ts"],
						requirements: [
							{
								id: "R1",
								source: input.original!.id,
								excerpt: input.original!.text,
								condition: "資料で確認する。",
								mandatory: true,
								kind: "outcome",
							},
						],
						internal: [
							{
								id: "I1",
								path: "limit.ts",
								symbol: "accepts",
								fact: "境界を判定する。",
								quote: "export const accepts",
								start: 1,
								end: 1,
								digest,
							},
						],
						external,
						externalStatus,
						assessment: [],
						design: "資料の確認後に計画する。",
						decisions: [
							{ id: "D1", text: "使用版を確認する。", basis: ["R1", "I1"] },
						],
						outside: [],
						unknowns: ["外部資料が必要です。"],
						instruction: "必要な資料を得てから計画してください。",
					},
					evaluation: {
						previous: input.evaluation?.stamp ?? null,
						snapshot: { stamp: "fixture", findings: [], scope: {} },
						changes: [],
					},
				};
			},
			async planPrepared() {
				sessions++;
				throw new Error("unexpected_worker");
			},
		},
	});
	try {
		const folder = await f.projects.folders.register(owner, {
			root: "/tmp/research-fixture",
		});
		const submit = async (
			input: string,
			answer: Parameters<typeof f.send>[1],
		) => {
			f.answers.push(answer);
			const response = await f.post(input, crypto.randomUUID(), {
				screen: null,
			});
			expect(response.status).toBe(202);
			const { id } = await response.json();
			await waitFor(() => f.host.intake(id)?.status === "completed");
			expect(f.host.intake(id)?.progress?.reason).toBe("external_unconfirmed");
			return f.projects.turns.read(owner, id)!.input;
		};
		const defaultChoice = {
			goal: "plan",
			assignee: "codex-cli",
			externalResearch: "local_only",
		} as const;
		const initial =
			"検索機能を直したい。外部検索は禁止し、Codexで実装計画まで作って。";
		const request = await submit(initial, (data) => ({
			...change(data, "plan"),
			excerpts: [initial],
			folderRef: folder.id,
			planning: defaultChoice,
		}));
		const direct = await f.request(
			`/api/projects/${request.projectId}/requests/${request.requestId}/plan`,
			"POST",
			{},
		);
		expect(direct.status).toBe(409);
		expect(await direct.json()).toMatchObject({
			error: "project_preparation_only",
		});
		await submit("同じ条件で計画を再試行して", (data) => {
			expect(data.currentPlanning).toEqual(defaultChoice);
			return { ...change(data, "plan"), planning: null };
		});
		await submit("もう一度試してください", (data) => ({
			...change(data, "plan"),
			planning: {
				goal: "implementation",
				assignee: "claude-code",
				externalResearch: "when_needed",
				evidence: {
					goal: "実装まで許可",
					assignee: null,
					externalResearch: "外部検索を許可",
				},
			},
		}));
		await submit(
			"公式資料の外部検索を許可します、という意味ではありません。",
			(data) => ({
				...change(data, "plan"),
				planning: {
					goal: "plan",
					assignee: null,
					externalResearch: "when_needed",
					evidence: {
						goal: null,
						assignee: null,
						externalResearch: "公式資料の外部検索を許可します",
					},
				},
			}),
		);
		expect(searched).toEqual([]);
		const permission = "公式資料の外部検索を許可します";
		await submit(permission + "。計画を再試行してください。", (data) => ({
			...change(data, "plan"),
			planning: {
				goal: "plan",
				assignee: null,
				externalResearch: "when_needed",
				evidence: { goal: null, assignee: null, externalResearch: permission },
			},
		}));
		expect(choices).toEqual([
			defaultChoice,
			defaultChoice,
			defaultChoice,
			defaultChoice,
			defaultChoice,
			{ ...defaultChoice, externalResearch: "when_needed" },
		]);
		expect(searched).toHaveLength(1);
		expect(searched[0]).toContain("zod 4.1.2");
		expect(searched[0]).not.toContain("案件の私的な調査理由");
		expect(sessions).toBe(0);
		expect(f.projects.list(owner)).toHaveLength(1);
	} finally {
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
