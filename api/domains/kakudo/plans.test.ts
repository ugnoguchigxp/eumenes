import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../infrastructure/sqlite";
import { waitFor } from "../../infrastructure/wait-for";
import { createQueue, migrations as queueMigrations } from "../queue";
import type { TaskLifecyclePort } from "../tool-runtime";
import {
	type KakudoPort,
	type TestPlanResult,
	testPlanResult,
} from "./contracts";
import { createKakudoPlans, type PlanArtifacts } from "./plans";
import { migrations } from "./repository";

const request = "今の差分のテストを選んで。10分で終わる？";
const start: Parameters<TaskLifecyclePort["startInTransaction"]>[1] = {
	request,
	references: [],
	source: {
		conversationId: "case",
		messageId: "msg",
		runId: "run",
		digest: "digest",
		request,
	},
	arguments: { budgetSeconds: 600 },
};
const report: TestPlanResult = testPlanResult.parse({
	schemaVersion: "kakudo.mcp.test-plan.v1",
	status: "partial",
	assumptions: [],
	missingInputs: [],
	provenance: { kakudoVersion: "0.1", inputs: { budgetSeconds: 600 } },
	data: {
		projectId: "app",
		projectName: "App",
		plannedTime: null,
		plan: {
			git: { baseline: "4ba4", head: "4ba4", status: "ok" },
			scan: {
				status: "incomplete",
				unanalysed: [{ file: "app.py", reason: "changed" }],
			},
			selection: { ordered_tests: ["test_app.py::test_app"] },
			impact: { expanded_for: [] },
			full_runner_scope: false,
			execution: {
				commands: [
					{
						command: "python -m pytest @pytest-args.txt",
						args_file: "test_app.py::test_app\n",
					},
				],
				missing_javascript_parser: false,
			},
			unverified_files: ["app.py"],
			pytestArgs: "test_app.py::test_app\n",
		},
	},
});

function setup(overrides: Partial<KakudoPort> = {}, failArgs = false) {
	let clock = Date.now();
	const now = () => clock;
	const dir = mkdtempSync(join(tmpdir(), "eumenes-kakudo-plans-"));
	const store = openStore(join(dir, "db"), [...queueMigrations, ...migrations]);
	const queue = createQueue(store, { now, pollMs: 5 });
	const files = new Map<string, { conversationId: string; text: string }>();
	const artifacts: PlanArtifacts = {
		async put(input) {
			if (failArgs && input.kind === "args") throw new Error("no_space");
			files.set(input.id, input);
		},
		link(id, conversationId) {
			return files.get(id)?.conversationId === conversationId
				? `eumenes://scratch/${id}`
				: undefined;
		},
		forget(id, conversationId) {
			if (files.get(id)?.conversationId === conversationId) files.delete(id);
		},
	};
	const client: KakudoPort = {
		ready: () => true,
		projects: [{ id: "app", name: "App" }],
		testPlan: async () => report,
		effort: async () => {
			throw new Error("unexpected");
		},
		slo: async () => {
			throw new Error("unexpected");
		},
		...overrides,
	};
	const answers = new Map([
		["reply", "Appでお願いします"],
		["ambiguous", "App か Docs で迷っています"],
	]);
	const plans = createKakudoPlans({
		queue,
		store,
		client,
		artifacts,
		now,
		authorizeStart: () => true,
		answerText: (_db, _conversationId, messageId) => answers.get(messageId),
	});
	const { task } = plans;
	return {
		queue,
		store,
		files,
		task,
		plans,
		advance: (ms: number) => {
			clock += ms;
		},
		submit: (overrides: Partial<typeof start> = {}) =>
			store.write((db) =>
				task.startInTransaction(db, { ...start, ...overrides }),
			),
		view: (id: string) => store.read((db) => task.viewInTransaction(db, id)),
		async close() {
			await queue.close(500);
			await plans.close();
			await store.close();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}

test("a guessed project waits for a verified answer, then starts one job and publishes both files", async () => {
	const calls: unknown[] = [];
	const h = setup({
		projects: [
			{ id: "app", name: "App" },
			{ id: "docs", name: "Docs" },
		],
		async testPlan(args, { signal, timeout }) {
			expect(signal.aborted).toBe(false);
			calls.push({ args, timeout });
			return report;
		},
	});
	try {
		const waiting = await h.submit({
			request: "Docs でテスト計画を作る",
			arguments: { ...start.arguments, projectId: "docs" },
		});
		expect(waiting.status).toBe("waiting_user");
		expect(waiting.question?.inputSchema.enum).toEqual(["app", "docs"]);
		expect(h.queue.list({ scope: "kakudo" }).items).toHaveLength(0);
		expect(calls).toHaveLength(0);
		const answer = {
			workRef: waiting.id,
			expectedRevision: waiting.revision,
			action: "answer",
			questionRef: waiting.question?.id,
			input: "app",
		};
		await expect(
			h.store.write((db) =>
				h.task.controlInTransaction(db, "foreign", answer, "reply"),
			),
		).rejects.toThrow("kakudo_plan_not_found");
		for (const [messageId, input] of [
			["missing", "app"],
			["ambiguous", "app"],
			["reply", "docs"],
		] as const) {
			await expect(
				h.store.write((db) =>
					h.task.controlInTransaction(
						db,
						"case",
						{ ...answer, input },
						messageId,
					),
				),
			).rejects.toThrow("invalid_answer");
		}
		expect(h.view(waiting.id)?.status).toBe("waiting_user");
		expect(h.queue.list({ scope: "kakudo" }).items).toHaveLength(0);
		await h.store.write((db) =>
			h.task.controlInTransaction(db, "case", answer, "reply"),
		);
		await expect(
			h.store.write((db) =>
				h.task.controlInTransaction(db, "case", answer, "reply"),
			),
		).rejects.toThrow("execution_revision_conflict");
		h.queue.start();
		await waitFor(() => h.view(waiting.id)?.status === "partial");
		expect(calls).toEqual([
			{
				args: {
					projectId: "app",
					baseline: "HEAD",
					mode: "standard",
					budgetSeconds: 600,
					scanSeconds: 585,
				},
				timeout: 600_000,
			},
		]);
		expect(h.queue.list({ scope: "kakudo" }).items).toHaveLength(1);
		const view = h.view(waiting.id)!;
		expect(view.result?.summary).toContain("python -m pytest @pytest-args.txt");
		expect(view.result?.completionMessage).toContain(
			"この会話に kakudo-test-plan.json と pytest-args.txt を添付しました。",
		);
		expect(view.result?.completionMessage).toContain(
			"添付の pytest-args.txt をダウンロードして作業ツリーのルートに置き",
		);
		expect(view.result?.links).toHaveLength(2);
		expect(
			[...h.files.values()].some(
				({ text }) => text === "test_app.py::test_app\n",
			),
		).toBe(true);
		expect(
			[...h.files.values()].some(({ text }) => text.startsWith("{\n")),
		).toBe(true);
		h.files.clear();
		const expired = h.view(waiting.id)!;
		expect(expired.result?.links).toEqual([]);
		expect(expired.result?.summary).not.toContain("@pytest-args.txt");
		expect(expired.result?.completionMessage).not.toContain("を添付しました");
		expect(expired.result?.missing.join()).toContain("失効");
	} finally {
		await h.close();
	}
});

test.each([
	["appを対象に、差分のテストを選んで", "app", "queued"],
	["検証用ツリーで差分のテストを選んで", "app-docs", "queued"],
	["app-docsを対象に、差分のテストを選んで", "app", "waiting_user"],
	["app と app-docs の差分のテストを選んで", "app", "waiting_user"],
] as const)(
	"checks the proposed project against the user request %s",
	async (request, projectId, status) => {
		const h = setup({
			projects: [
				{ id: "app", name: "本体" },
				{ id: "app-docs", name: "検証用ツリー" },
			],
		});
		try {
			const view = await h.submit({
				source: { ...start.source, request },
				arguments: { projectId },
			});
			expect(view.status).toBe(status);
			expect(h.queue.list({ scope: "kakudo" }).items).toHaveLength(
				status === "queued" ? 1 : 0,
			);
		} finally {
			await h.close();
		}
	},
);

test("late results cannot publish after cancel or deadline", async () => {
	for (const end of ["cancelled", "failed"] as const) {
		const entered = Promise.withResolvers<AbortSignal>();
		const release = Promise.withResolvers<TestPlanResult>();
		const h = setup({
			testPlan: async (_args, { signal }) => {
				entered.resolve(signal);
				return release.promise;
			},
		});
		try {
			const view = await h.submit();
			h.queue.start();
			const signal = await entered.promise;
			if (end === "cancelled")
				await h.store.write((db) =>
					h.task.cancelInTransaction!(db, "case", view.id),
				);
			else h.advance(600_001);
			if (end === "cancelled") expect(signal.aborted).toBe(true);
			release.resolve(report);
			await waitFor(() => h.view(view.id)?.status === end);
			expect(h.view(view.id)?.result?.links).toBeUndefined();
			expect(h.files.size).toBe(0);
		} finally {
			await h.close();
		}
	}
});

test("file write failure preserves the plan and forget removes its files", async () => {
	const h = setup({}, true);
	try {
		const started = await h.submit();
		h.queue.start();
		await waitFor(() => h.view(started.id)?.status === "partial");
		const { result } = h.view(started.id)!;
		expect(result?.links).toHaveLength(1);
		expect(result?.summary).not.toContain("@pytest-args.txt");
		expect(result?.completionMessage).toContain(
			"この会話に kakudo-test-plan.json を添付しました。",
		);
		expect(result?.missing.join()).toContain(
			"引数ファイルを保存できませんでした",
		);
		await h.store.write((db) => h.task.forgetInTransaction!(db, started.id));
		expect(h.view(started.id)).toBeNull();
		expect(h.files.size).toBe(0);
	} finally {
		await h.close();
	}
});

test("recovery interrupts a running scan and never submits a replacement job", async () => {
	const entered = Promise.withResolvers<void>();
	const h = setup({
		async testPlan(_args, { signal }) {
			entered.resolve();
			await new Promise<void>((resolve) =>
				signal.addEventListener("abort", () => resolve(), { once: true }),
			);
			signal.throwIfAborted();
			return report;
		},
	});
	try {
		const started = await h.submit();
		h.queue.start();
		await entered.promise;
		expect(h.view(started.id)?.status).toBe("waiting_child");
		await h.queue.close(100);
		await h.queue.recover();
		await h.plans.recover();
		expect(h.view(started.id)?.result?.code).toBe("kakudo_interrupted");
		expect(h.queue.list({ scope: "kakudo" }).items).toHaveLength(1);
		expect(h.files.size).toBe(0);
	} finally {
		await h.close();
	}
});
