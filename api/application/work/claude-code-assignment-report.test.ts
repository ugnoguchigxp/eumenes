import { expect, test } from "bun:test";
import type { ClaudeObservation } from "../../domains/coding";
import {
	ask,
	assignmentAgenda,
	items,
	notes,
	reportLine,
	until,
	userWords,
	works,
} from "../media/assignment.fixture";

test("the agent reports its Claude Code assignment once, through its work report", async () => {
	const details = [
		"scripts.start は bun api/application/server.ts です。",
		"起動先の api/application/server.ts は存在します。",
	];
	const summary = details.join(" ");
	let observation: ClaudeObservation | null = null;
	const fixture = await assignmentAgenda({
		harness: {
			claudeRunner: {
				ready: () => true,
				async start({ id }) {
					observation = {
						executionId: id,
						seq: 1,
						state: "finished",
						managedExecutionStopped: true,
						summary,
						evidence: [{ ref: `${id}:1`, text: summary }],
					};
					return observation;
				},
				inspect: async () => observation,
				reply: async () => {
					throw new Error("unexpected_reply");
				},
				stop: async () => null,
			},
			structuredResponse(messages) {
				const data = JSON.parse(messages.at(-1)!.content);
				if (data.executionsLeft === undefined) return;
				return {
					decision: data.observation
						? {
								action: "finish",
								status: "completed",
								summary,
								memo: "",
								fulfilled: details,
								missing: [],
								refs: [data.observation.evidence[0].ref],
							}
						: {
								action: "invoke",
								instruction: data.request,
								summary,
								memo: "",
							},
				};
			},
		},
	});
	try {
		const { h } = fixture;
		await fixture.start();
		await ask(
			fixture,
			"claude-code.request",
			"Claude Code に起動設定の調査を依頼して。",
		);
		await until(fixture, () => Boolean(reportLine(fixture)));
		expect(works(fixture)).toHaveLength(1);
		expect(works(fixture)[0]?.returned).toBe(1);
		expect(notes(fixture)).toHaveLength(1);
		expect(notes(fixture)[0]?.markdown).toContain(summary);
		for (const detail of details)
			expect(notes(fixture)[0]?.summary).toContain(detail);
		expect(
			h.conversation
				.get("ao")
				.messages.filter((m) => m.id.startsWith("agency:")),
		).toHaveLength(1);
		const runs = await (await h.request("/api/conversations/ao/runs")).json();
		expect(
			runs.filter((run: { sourceKind: string }) => run.sourceKind === "notice"),
		).toHaveLength(0);
	} finally {
		await fixture.close();
	}
}, 25_000);

test("an emotion-only reply to a pending Claude Code question retries the same user turn and delivers one answer", async () => {
	const answer = "起動用の scripts.start を確認してください。";
	const prompt = "scripts.start と scripts.dev のどちらを確認しますか？";
	const summary = "scripts.start の値と起動先の存在を確認しました。";
	const questionId = crypto.randomUUID();
	let observation: ClaudeObservation | null = null;
	let assignmentId: string;
	let modelStarts = 0;
	const starts: string[] = [];
	const replies: string[] = [];
	const fixture = await assignmentAgenda({
		connectAssignments: true,
		dialogue: {
			firstRound(_tools, utterance, messages) {
				if (utterance !== answer) return { text: "承知しました。" };
				if (messages.at(-1)?.role === "tool") {
					expect(messages.at(-1)?.content).toContain("answered:");
					return { text: "担当に回答を渡しました。" };
				}
				if (++modelStarts === 1) return { text: "🙂" };
				return {
					calls: [
						{
							name: "delegate",
							args: {
								assignment: { id: assignmentId, action: "answer" },
								request: "scripts.start",
							},
						},
					],
				};
			},
		},
		harness: {
			claudeRunner: {
				ready: () => true,
				async start({ id, deadline }) {
					starts.push(id);
					observation = {
						executionId: id,
						seq: 1,
						state: "waiting",
						managedExecutionStopped: false,
						question: {
							id: questionId,
							prompt,
							expiresAt: deadline,
							inputSchema: { type: "string" },
						},
					};
					return observation;
				},
				inspect: async () => observation,
				async reply(id, _operationId, question, value) {
					expect(question).toBe(questionId);
					expect(value).toBe("scripts.start");
					replies.push(id);
					observation = {
						executionId: id,
						seq: 2,
						state: "finished",
						managedExecutionStopped: true,
						summary,
						evidence: [{ ref: `${id}:2`, text: summary }],
					};
					return observation;
				},
				stop: async () => null,
			},
			structuredResponse(messages) {
				const data = JSON.parse(messages.at(-1)!.content);
				if (data.executionsLeft === undefined) return;
				return {
					decision: data.observation
						? {
								action: "finish",
								status: "completed",
								summary,
								memo: "",
								fulfilled: [summary],
								missing: [],
								refs: [data.observation.evidence[0].ref],
							}
						: {
								action: "invoke",
								instruction: data.request,
								summary: "起動スクリプトを確認します。",
								memo: "",
							},
				};
			},
		},
	});
	try {
		const { h } = fixture;
		const settings = h.settings.get();
		settings.agency.emotion = true;
		await h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: settings.revision,
			settings,
			keys: [],
		});
		await fixture.start();
		const assignment = await ask(fixture, "claude-code.request", prompt);
		assignmentId = assignment.id;
		await until(fixture, () => items(fixture)[0]?.question === prompt);
		const response = await userWords(fixture, answer);
		await until(
			fixture,
			() => h.dialogue.get(response.runId)?.status === "completed",
		);
		expect(h.dialogue.answerText(response.runId)).toBe(
			"担当に回答を渡しました。",
		);
		await until(fixture, () => notes(fixture).length === 1);
		expect(modelStarts).toBe(2);
		expect(starts).toHaveLength(1);
		expect(replies).toEqual(starts);
		expect(works(fixture)).toHaveLength(1);
		expect(notes(fixture)[0]?.summary).toContain(summary);
	} finally {
		await fixture.close();
	}
}, 25_000);
