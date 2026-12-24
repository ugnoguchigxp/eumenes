import sharp from "sharp";
import { waitFor } from "../../../infrastructure/wait-for";
import { z } from "zod";
import { MEMORY_REQUEST_TOOL, parseMemoryInput } from "../service/memory-tool";
import { afterEach, expect, test } from "bun:test";
import { testConversationAgent } from "./conversation-agent.fixture";
import { choice, reply, setup, type Harness } from "./generation.fixture";
import { defaults } from "../../settings";
import { preferenceSpan } from "../service/agent-self";

let h: Harness;
afterEach(async () => {
	await h?.close();
});
async function open() {
	const settings = defaults({});
	settings.general.persona = "butler";
	settings.general.avatarOutfit = "duffle";
	h = await setup({
		memory: true,
		settings,
		conversationAgent: { ...testConversationAgent, handsWork: () => false },
	});
	return settings.general;
}
const prompt = () =>
	h.state.calls
		.at(-1)!
		.messages.map((m) => m.content)
		.join("\n");
const facts = () =>
	h.store.read((db) => h.memory!.agentFacts.view(db, "main", {})).facts;

test("an outfit-independent portrait remains with memory off, and a current choice has a process and conversation boundary", async () => {
	await open();
	await h.memory!.setEnabled(false);
	h.state.steps.push(...reply("今は赤いニットです。"));
	await h.say("今日はどちらを着たい？");
	expect(prompt().match(/栗色の丸いボブ/gu)).toHaveLength(1);
	expect(prompt()).toContain("初期設定の見本（出典は製品の設定） AIメイドさん");
	expect(prompt()).toContain("今はその記憶を参照できない");
	expect(prompt()).toContain("表示設定はAIメイドさんのキャメル色");
	expect(prompt()).toContain("今の好みは未表明");
	const span = (key: string, now: number) =>
		h.store.read((db) => preferenceSpan(h.conversation, db, key, now));
	const until = span("main", Date.now())!.until;
	expect(span("main", until - 1_000)).toBeDefined();
	expect(span("main", until)).toBeUndefined();
	expect(span("other", until - 1)).toBeUndefined();
	expect(
		h.store.read((db) =>
			preferenceSpan({ ...h.conversation }, db, "main", until - 1),
		),
	).toBeUndefined();
	h.state.steps.push(...reply("ニットです。"));
	await h.say("一着なら？");
	expect(prompt()).toContain("直近のあなたの発言1件");
	h.state.offsetMs += 30 * 60_000;
	h.state.steps.push(...reply("先ほどはニットです。"));
	await h.say("前はどちらを選んだ？");
	expect(prompt()).toContain("今の好みは未表明");
	expect(prompt()).toContain("今は赤いニットです。");
	expect(await h.dialogue.clearRecent("main")).toBe(true);
	expect(span("main", Date.now() + h.state.offsetMs)).toBeUndefined();
	await h.memory!.setEnabled(true);
	h.state.steps.push(...reply("お手伝いします。"));
	await h.say("こんにちは");
	expect(prompt()).not.toContain("今はその記憶を参照できない");
	expect(h.memory!.list()).toEqual([]);
	expect(facts()).toEqual([]);
});

test("a shader change uses the last accepted reply once, expires and supersedes an in-flight choice", async () => {
	const general = await open();
	await h.memory!.setEnabled(false);
	const ask = async () => {
		h.state.steps.push(...reply("そうですね。"));
		await h.say("この見た目、どう？");
	};
	await ask();
	expect(prompt()).toContain("人物用シェーダーは標準");
	expect(prompt()).not.toContain("前の返答時の表示設定");
	general.avatarShader = "plush";
	const start = h.state.calls.length;
	let release!: () => void;
	h.state.gate = new Promise<void>((resolve) => (release = resolve));
	h.state.steps.push(...reply("ぬいぐるみですね。"), ...reply("漫画ですね。"));
	const run = await h.dialogue.submit({
		requestId: crypto.randomUUID(),
		conversationId: "main",
		text: "変わった？",
	});
	try {
		await waitFor(() => h.state.calls.length === start + 1);
		expect(prompt()).toContain("人物用シェーダーはぬいぐるみ");
		expect(prompt()).toMatch(
			/前の返答時の表示設定は[^\n]+人物用シェーダーは標準。/u,
		);
		general.avatarShader = "manga";
	} finally {
		release();
	}
	// This in-memory change has no commit notification. The adoption check must catch it too.
	expect(
		(await h.dialogue.waitForTerminal(run.id, { timeoutMs: 3000 }))?.status,
	).toBe("completed");
	expect(h.dialogue.answerText(run.id)).toBe("漫画ですね。");
	expect(prompt()).toContain("人物用シェーダーは漫画");
	expect(prompt()).not.toContain("ぬいぐるみ");
	expect(prompt()).toMatch(
		/前の返答時の表示設定は[^\n]+人物用シェーダーは標準。/u,
	);
	general.avatarVision = "rust";
	await ask();
	expect(prompt()).not.toContain("前の返答時の表示設定");
	expect(prompt()).not.toContain("シェーダーは錆");
	general.avatarShader = "pixel";
	await ask();
	expect(prompt()).toMatch(
		/前の返答時の表示設定は[^\n]+人物用シェーダーは漫画。/u,
	);
	h.state.offsetMs += 30 * 60_000;
	general.avatarShader = "clay";
	await ask();
	expect(prompt()).toContain("人物用シェーダーはクレイ");
	expect(prompt()).not.toContain("前の返答時の表示設定");
	expect(facts()).toEqual([]);
});

test("the advertised memory schema separates requests about the avatar from user facts and goals", () => {
	const schema = z.fromJSONSchema(MEMORY_REQUEST_TOOL.parameters);
	const req = {
		target: "agent",
		action: "remember",
		what: "姿の愛称",
		quote: "愛称はミナ",
		alias: "ミナ",
	};
	for (const parser of [schema, { safeParse: parseMemoryInput }]) {
		expect(parser.safeParse(req).success).toBe(true);
		expect(parser.safeParse({ ...req, target: undefined }).success).toBe(false);
		expect(parser.safeParse({ ...req, action: "goal_register" }).success).toBe(
			false,
		);
	}
});

test("agent operations use a verbatim user source and separate references in the immediate tool loop", async () => {
	await open();
	const request = async (quote: string, args: Record<string, unknown>) => {
		h.state.steps.push(
			choice({ choice: "none" }),
			{
				calls: [
					{
						name: "memory",
						args: {
							action: "remember",
							target: "agent",
							what: quote,
							quote,
							...args,
						},
					},
				],
			},
			{ text: "確認しました。" },
		);
		await h.say(quote);
		return h.state.calls
			.at(-1)!
			.messages.findLast((m) => String(m.role) === "tool")?.content;
	};
	expect(await request("メイド姿の愛称を覚えて", { alias: "ミナ" })).toContain(
		"invalid_alias",
	);
	expect(facts()).toHaveLength(0);
	expect(
		await request("メイド姿の愛称はミナ。覚えて", { alias: "ミナ" }),
	).toContain("applied");
	const ref = facts()[0]!.ref;
	expect(ref).toMatch(/^s[1-9]/u);
	h.state.steps.push(
		choice({ choice: "none" }),
		{
			calls: [
				{ name: "read_memory", args: { target: "agent", query: "ミナ" } },
			],
		},
		{ text: "ミナです。" },
	);
	await h.say("愛称は？");
	expect(
		h.state.calls.at(-1)!.messages.findLast((m) => String(m.role) === "tool")
			?.content,
	).toContain(ref + " AIメイドさんの愛称はミナ");
	expect(
		await request("愛称をユキに直して", {
			action: "correct",
			agentRef: ref,
			alias: "ユキ",
		}),
	).toContain("applied");
	expect(facts()[0]?.description).toEndWith("ユキ");
	// A full forget invalidates the original prompt. Only the regenerated answer can be adopted.
	const start = h.state.calls.length;
	await request("愛称を忘れて", { action: "forget", agentRef: ref });
	const regeneration = h.state.calls.slice(start);
	expect(regeneration.length).toBeGreaterThan(1);
	expect(prompt()).toContain("忘却は適用済み");
	expect(JSON.stringify(regeneration.at(0)?.messages)).toContain("ユキ");
	expect(prompt()).not.toContain("ユキ");
	expect(prompt()).not.toContain("ミナ");
	expect(facts()).toHaveLength(0);
	expect(h.memory!.list()).toEqual([]);
	h.state.steps.push(...reply("確認できません。"));
	await h.say("呼び名は？");
	expect(prompt()).not.toContain("ユキ");
	expect(prompt()).not.toContain("ミナ");
});

test("a correction while the reply is being generated invalidates its draft before adoption", async () => {
	await open();
	const facts = h.memory!.agentFacts;
	async function teach(alias: string) {
		const id = crypto.randomUUID();
		await h.conversation.append({
			id,
			role: "user",
			text: alias,
			conversationId: "teach",
			runId: "x-" + alias,
			createdAt: new Date().toISOString(),
		});
		await h.store.write((db) =>
			facts.save(
				db,
				facts.view(db, "teach", {}),
				id,
				{ alias, quote: alias },
				"teach",
			),
		);
	}
	await teach("ミナ");
	let release!: () => void;
	h.state.gate = new Promise<void>((resolve) => (release = resolve));
	h.state.steps.push(...reply("ミナです。"), ...reply("ユキです。"));
	const run = await h.dialogue.submit({
		requestId: crypto.randomUUID(),
		conversationId: "main",
		text: "愛称は？",
	});
	try {
		await waitFor(() => h.state.calls.length === 1);
		expect(prompt()).toContain("愛称はミナ");
		await teach("ユキ");
	} finally {
		release();
	}
	await waitFor(() => h.dialogue.get(run.id)?.status === "completed");
	expect(h.dialogue.answerText(run.id)).toBe("ユキです。");
	expect(h.state.calls).toHaveLength(2);
	expect(prompt()).toContain("愛称はユキ");
	expect(prompt()).not.toContain("ミナ");
	expect(h.conversation.get("main").messages.map((m) => m.text)).not.toContain(
		"ミナです。",
	);
});

test("an image-only turn can be taught on the next turn, recognized on reshare, corrected and forgotten", async () => {
	await open();
	const send = async (
		conversationId: string,
		text: string,
		background?: string,
		operation?: Record<string, unknown>,
	) => {
		const attachmentIds: string[] = [];
		if (background) {
			const png = await sharp({
				create: { width: 2, height: 2, channels: 3, background },
			})
				.png()
				.toBuffer();
			const file = new File([png], "image.png", { type: "image/png" });
			attachmentIds.push(
				(
					await h.conversation.uploadAttachment(
						conversationId,
						crypto.randomUUID(),
						file,
					)
				).id,
			);
		}
		const start = h.state.calls.length;
		h.state.steps.push(choice({ choice: "none" }));
		if (operation)
			h.state.steps.push({
				calls: [
					{
						name: "memory",
						args: {
							action: "remember",
							target: "agent",
							what: text,
							quote: text,
							...operation,
						},
					},
				],
			});
		h.state.steps.push({ text: "確認しました。" });
		const r = await h.dialogue.submit({
			conversationId,
			requestId: crypto.randomUUID(),
			text,
			attachmentIds,
		});
		const done = await h.dialogue.waitForTerminal(r.id, { timeoutMs: 5000 });
		expect(done?.status).toBe("completed");
		const first = h.state.calls[start]!.messages.at(-1)!;
		expect(first.attachments?.length ?? 0).toBe(attachmentIds.length);
		if (!operation) expect(h.state.calls.length - start).toBe(1);
		return first.content;
	};
	expect(await send("a", "", "red")).toContain(" i1");
	expect(
		await send("a", "さっきの左の子はあなたです。覚えて", undefined, {
			image: "pi1",
			person: "左",
		}),
	).toContain(" pi1");
	expect(await send("b", "この絵は？", "red")).toContain(
		"s1 画像i1の左はあなたを描いた姿",
	);
	expect(await send("c", "この絵は？", "blue")).not.toContain("画像i1の左");
	await send("b", "左は別人です。訂正して", undefined, {
		action: "correct",
		agentRef: "s1",
		negated: true,
	});
	expect(await send("d", "この絵は？", "red")).toContain(
		"画像i1の左はあなたではない",
	);
	await send("d", "前の絵の左の子の情報を消して", undefined, {
		action: "forget",
		agentRef: "s1",
	});
	expect(await send("e", "この絵は？", "red")).not.toContain("画像i1の左");
	expect(h.memory!.list()).toEqual([]);
});
