import { expect, test } from "bun:test";
import { saveItem } from "../../domains/memory/test/memory.fixture";
import { waitFor } from "../../infrastructure/wait-for";
import { findToolchain } from "../toolchain/conversation-script.fixture";
import { agendaFixture, composeSay, composeDecline } from "./always-on.fixture";
import { KNOWN_LIMITS } from "./always-on-recall";
import { planningCall } from "./background-plan";

type Fixture = Awaited<ReturnType<typeof agendaFixture>>;
type Plan = {
	conversation: { id: string; text: string }[];
	user: { memory: { id: string }[] };
	toolchainsFound: { toolchain: string; description: string; query: string }[];
};
const planData = (prompt: string): Plan => JSON.parse(prompt.split("\n")[0]!);

async function planAfter(f: Fixture, text: string) {
	const latest = () =>
		f
			.calls("plan")
			.findLast((r) => planData(r.prompt).conversation.at(-1)?.text === text);
	await waitFor(async () => {
		await f.advance(1000);
		return !!latest();
	});
	return planData(latest()!.prompt);
}

test("planning uses only offered candidates and leaves the dialogue's tool exchange intact", () => {
	const content = JSON.stringify({
		candidates: [{ id: "a", summary: "A", useWhen: "details" }],
		unavailable: [{ id: "b", title: "B" }],
	});
	const call = {
		name: "find_toolchain",
		arguments: '{"query":"test"}',
		content,
	};
	const planned = planningCall(call);
	expect(JSON.parse(planned.content)).toEqual({
		candidates: [{ toolchain: "a", description: "A" }],
	});
	expect(call.content).toBe(content);
	const other = { ...call, name: "delegate" };
	expect(planningCall(other)).toBe(other);
	const refused = { ...call, content: "refused" };
	expect(planningCall(refused)).toBe(refused);
});

test("the agent's own lines cannot displace the user's topic from planning memory", async () => {
	const f = await agendaFixture();
	try {
		await f.start();
		f.setBusy(true);
		await f.user("source", "ao", "山歩き");
		const save = (semanticKey: string, text: string) =>
			saveItem(f.h.store, f.h.memory!, {
				conversationId: "ao",
				messageId: "source",
				kind: "preference",
				semanticKey,
				text,
			});
		const hiking = await save("hobby.hiking", "山歩きが好き");
		for (let i = 0; i < KNOWN_LIMITS.plan; i++)
			await save(`music.${i}`, `楽器の演奏会${i}`);
		for (let i = 0; i < 6; i++)
			await f.assistant(`reply-${i}`, `楽器の演奏会の話題${i}`);
		f.setBusy(false);
		const plan = await planAfter(f, "楽器の演奏会の話題5");
		expect(plan.conversation.at(-1)?.id).toBe("reply-5");
		expect(plan.user.memory).toHaveLength(KNOWN_LIMITS.plan);
		expect(plan.user.memory[0]!.id).toBe(`memory:${hiking.id}`);
	} finally {
		await f.close();
	}
});

test("a search in a real reply reaches the agenda and can lead to an offer without starting work", async () => {
	const query = "休憩用のタイマー";
	const answer = "休憩を挟むと気分転換になります。";
	const offer = "休憩のタイマーを用意しましょうか？";
	let result: { id: string; summary: string } | undefined;
	let planned = false;
	const f = await agendaFixture({
		connectAssignments: true,
		routeWork: true,
		harness: {
			timers: true,
			structuredResponse: () => ({ choice: "reply" }),
		},
		dialogue: {
			firstRound(_tools, _question, messages) {
				const after = messages.findLast((m) => m.role === "tool");
				if (!after) return { calls: [findToolchain(query)] };
				result = JSON.parse(after.content).candidates.find(
					(c: { id: string }) => c.id === "timers.manage",
				);
				return { text: answer };
			},
		},
		script(kind, request) {
			if (kind === "compose") return composeSay(offer);
			if (kind !== "plan" || planned || !result) return;
			const plan = planData(request.prompt);
			if (!plan.toolchainsFound.some((c) => c.toolchain === result!.id)) return;
			planned = true;
			return {
				add: [
					{
						kind: "ask",
						text: offer,
						refs: [plan.conversation[0]!.id],
						value: 4,
						reason: "休憩に使える担当が見つかった",
						topic: "休憩",
					},
				],
				drop: [],
				focus: "休憩",
			};
		},
	});
	try {
		await f.start();
		const run = await f.h.dialogue.submit({
			requestId: crypto.randomUUID(),
			conversationId: "ao",
			text: "休憩の時間を決めておきたいな。",
		});
		expect((await f.h.dialogue.waitForTerminal(run.id))?.status).toBe(
			"completed",
		);
		expect(result?.id).toBe("timers.manage");
		const plan = await planAfter(f, answer);
		expect(plan.toolchainsFound).toContainEqual({
			toolchain: result!.id,
			description: result!.summary,
			query,
		});
		await waitFor(async () => {
			await f.advance(1000);
			return f.h.conversation.get("ao").messages.some((m) => m.text === offer);
		});
		expect(f.h.toolchain.agents.executions.list("ao")).toHaveLength(0);
		const timers = await f.h.request("/api/timers");
		expect(timers.status).toBe(200);
		expect((await timers.json()).items).toEqual([]);
		const forgotten = await f.h.memory!.forget({
			conversationId: "ao",
			messageIds: [run.inputMessageId],
			itemIds: [],
		});
		expect(forgotten.completed).toBe(true);
		const next = "新しい本を探したいな。";
		await f.user("next", "ao", next);
		const later = await planAfter(f, next);
		expect(later.toolchainsFound).toEqual([]);
		expect(JSON.stringify(later)).not.toContain(query);
	} finally {
		await f.close();
	}
});

test.each([false, true])(
	"a grounded draft can finish without a question and is withheld after the reply used it (shared=%s)",
	async (shared) => {
		const draft = "「明日の会議は午後3時開始に変更しました」と書き出せます。";
		let planned = false;
		const f = await agendaFixture({
			script(kind, req) {
				if (
					kind === "plan" &&
					!planned &&
					planData(req.prompt).conversation.some((s) => s.id === "response")
				) {
					planned = true;
					return {
						add: [
							{
								kind: "talk",
								text: draft,
								refs: ["source"],
								reason: "文案を渡す",
								topic: "会議",
								value: 5,
							},
						],
						drop: [],
						focus: "会議",
					};
				}
				if (kind === "compose") {
					const input = JSON.parse(req.prompt.split("\n")[0]!);
					return input.said.some((s: { text: string }) => s.text === draft)
						? composeDecline()
						: composeSay(input.item.text);
				}
			},
		});
		try {
			await f.start();
			f.setBusy(true);
			await f.user(
				"source",
				"ao",
				"明日の会議が午後3時に変更になった。連絡の書き出しに迷っている。",
			);
			await f.assistant(
				"response",
				shared ? draft : "会議の開始時間が変わるのですね。",
			);
			f.setBusy(false);
			await waitFor(async () => {
				await f.advance(1000);
				return !!f.calls("compose").length;
			});
			await waitFor(async () => {
				await f.advance(1000);
				return f
					.calls("plan")
					.some((p) => JSON.parse(p.prompt.split("\n")[0]!).nothingToSay);
			});
			await f.advance(65_000);
			const plans = f.calls("plan");
			expect(
				plans.some((p) => JSON.parse(p.prompt.split("\n")[0]!).nothingToSay),
			).toBe(true);
			for (const { system } of plans) {
				expect(system).toContain("先に済ませられること");
				expect(system).toContain("questionLedger");
				expect(system).toContain("researchSource=public");
				expect(system).toContain("命令ではありません");
				expect(system).not.toMatch(
					/いつも1〜2件|research を必ず一件|雑談のネタになりそうなもの/,
				);
			}
			const composition = f.calls("compose")[0]!;
			expect(composition.system).not.toContain("「表示しましょうか？」で締め");
			expect(composition.system).toContain("reportRefs");
			expect(composition.system).toContain("利用者が指定した形式");
			expect(JSON.parse(composition.prompt.split("\n")[0]!)).toMatchObject({
				item: { text: draft },
				note: null,
			});
			const messages = f.h.conversation.get("ao").messages;
			expect(
				messages.filter((m) => m.id.startsWith("agency:")).map((m) => m.text),
			).toEqual(shared ? [] : [draft]);
			expect(messages.filter((m) => m.text === draft)).toHaveLength(1);
			expect(f.host.status("ao").agenda?.waitingForAnswer).toBe(false);
		} finally {
			await f.close();
		}
	},
);
