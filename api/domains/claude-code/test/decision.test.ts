import { expect, test } from "bun:test";
import { z } from "zod";
import { decisionSchema, type Decision, type Work } from "../contracts";
import { decide } from "../decision";
import {
	codexCompletionMessage,
	worksDevelopmentSource,
} from "../works-result";

/** A work whose last execution came back with a long report and many read results, as a goal's read does. */
const work = {
	id: "work-1",
	request:
		"設定画面の背景色の実装と関連する試験を読み取り、現状を報告してください。",
	references: [],
	profile: "利用者の目的と権限を保ち、Claude Code へまとまった作業を依頼する。",
	skills: ["元の依頼と途中の条件を保つ。"],
	deadline: Date.now() + 600_000,
	generation: 0,
	memo: "読取のみ",
	answers: [],
	amendments: [],
	calls: 2,
	maxCalls: 24,
	executions: 1,
	executionId: null,
	maxExecutions: 8,
	decisionMode: "work",
	mode: "read",
	eventExcerpts: [],
	knownEvidenceRefs: Array.from({ length: 24 }, (_, n) => `evidence:${n}`),
	observation: {
		executionId: "execution-1",
		state: "completed",
		summary: `読み取った結果：${"設定画面の表示設定に背景色の選択があり、保存と復元の試験がある。".repeat(160)}結論：既存の実装で条件を満たす。`,
		evidence: Array.from({ length: 8 }, (_, n) => ({
			ref: `read:${n}`,
			text: "背景色".repeat(200),
		})),
	},
} as unknown as Work;

test("a completed Codex review keeps the actual finding in the conversation report", () => {
	const subject: Work = {
		...work,
		engine: "codex",
		mode: "analysis",
		observation: { ...work.observation!, summary: 'message = "現在値"' },
	};
	expect(codexCompletionMessage(subject, "completed", "確認しました")).toEqual({
		completionMessage: 'message = "現在値"',
	});
	expect(codexCompletionMessage(subject, "partial", "確認が途中です")).toEqual({
		completionMessage: "確認が途中です",
	});
});

test("a long report of the last execution is shortened to its opening and end, not refused", async () => {
	let sent = "";
	const inference = {
		async executeControl(_id: string, messages: unknown) {
			sent = JSON.stringify(messages);
			return { value: { decision: { kind: "finish", summary: "済" } } };
		},
	} as never;
	await decide(
		inference,
		"decision-1",
		work,
		new AbortController().signal,
	).catch(() => {});
	expect(sent).not.toBe("");
	expect(Buffer.byteLength(sent)).toBeLessThanOrEqual(12_000);
	expect(sent).toContain("…");
	expect(sent).toContain("読み取った結果");
	expect(sent).toContain("結論：既存の実装で条件を満たす。");
	expect(sent).toContain('\\"executionActive\\":false');
	expect(sent).not.toContain("claude_work");
	expect(sent).not.toContain("workAuthorization");
});

test("strict decision output requires the nullable dependency and accepts older replies that omit it", () => {
	const askUser = decisionSchema.options.find(
		(option) => option.shape.action.value === "ask_user",
	)!;
	expect(z.toJSONSchema(askUser)).toMatchObject({
		required: expect.arrayContaining(["dependency"]),
		properties: {
			dependency: { anyOf: [{ type: "object" }, { type: "null" }] },
		},
	});
	const question = {
		action: "ask_user" as const,
		summary: "確認を待っています。",
		memo: "",
		question: "表示名を教えてください。",
	};
	expect(decisionSchema.parse(question)).toEqual({
		...question,
		dependency: null,
	});
});

test("Works completion decisions receive the reference and outcome of each registered check", async () => {
	const evidence = {
		executionId: "execution-1",
		targetRevision: "1:3.0",
		text: "tool output",
	};
	const subject: Work = {
		...work,
		works: {
			id: "work",
			generation: 1,
			root: "/workspace",
			environment: "3.0",
			runtime: "/runtime/3.0",
			name: "Example",
			include: [],
		},
		observation: {
			...work.observation!,
			state: "finished",
			structuredEvidence: [
				{
					...evidence,
					kind: "check",
					ref: "execution-1:2",
					passed: false,
					exitCode: 1,
					stderr: "type error",
				},
				{
					...evidence,
					kind: "check",
					ref: "execution-1:3",
					passed: true,
					exitCode: 0,
					stderr: "ignored",
				},
				{
					...evidence,
					kind: "check",
					ref: "execution-1:4",
					passed: true,
					exitCode: 0,
				},
			],
		},
	};
	const host = { works: { sourceRevision: () => "verified-preview" } };
	const decision: Extract<Decision, { action: "finish" }> = {
		action: "finish",
		status: "completed",
		summary: "背景色を変更しました。",
		memo: "",
		fulfilled: [],
		missing: [],
		refs: ["execution-1:3", "execution-1:4"],
	};
	expect(subject.executionId).toBeNull();
	expect(worksDevelopmentSource(host, subject, decision, true)).toMatchObject({
		attemptId: "execution-1",
		projectId: "work",
		targetRevision: "verified-preview",
		checks: [
			{ scope: "型検査", evidenceRef: "execution-1" },
			{ scope: "ビルド", evidenceRef: "execution-1" },
		],
	});
	let checks: unknown;
	const captured = new Error("checks captured");
	const inference = {
		async executeControl(_id: string, messages: { content: string }[]) {
			checks = JSON.parse(messages[1]!.content).checks;
			throw captured;
		},
	} as never;
	await expect(
		decide(inference, "decision-1", subject, new AbortController().signal),
	).rejects.toBe(captured);
	expect(checks).toEqual([
		{
			ref: "execution-1:2",
			passed: false,
			exitCode: 1,
			diagnostics: "type error",
		},
		{ ref: "execution-1:3", passed: true, exitCode: 0 },
		{ ref: "execution-1:4", passed: true, exitCode: 0 },
	]);
});
