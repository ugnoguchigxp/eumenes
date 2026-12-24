import { expect, test } from "bun:test";
import sharp from "sharp";
import { choice, setup } from "./generation.fixture";
import { testConversationAgent } from "./conversation-agent.fixture";
import { defaults } from "../../settings";

async function start() {
	const settings = defaults({});
	settings.general.background = "glb-batler";
	const h = await setup({
		memory: true,
		settings,
		conversationAgent: { ...testConversationAgent, handsWork: () => false },
	});
	const facts = () =>
		h.store.read((db) =>
			h.memory!.agentFacts.view(db, "other", {}, { all: true }),
		).facts;
	async function turn(
		key: string,
		text: string,
		background?: string,
		operations: Record<string, unknown>[] = [],
		answer = "承知しました。",
	) {
		const attachmentIds: string[] = [];
		if (background) {
			const png = await sharp({
				create: { width: 8, height: 8, channels: 3, background },
			})
				.png()
				.toBuffer();
			const file = new File([png], "same.png", { type: "image/png" });
			attachmentIds.push(
				(await h.conversation.uploadAttachment(key, crypto.randomUUID(), file))
					.id,
			);
		}
		const start = h.state.calls.length;
		h.state.steps.push(choice({ choice: "none" }));
		for (const args of operations)
			h.state.steps.push({
				calls: [
					{
						name: "memory",
						args: {
							target: "agent",
							action: "remember",
							quote: text,
							what: text,
							...args,
						},
					},
				],
			});
		h.state.steps.push({ text: answer });
		if (operations.some((op) => op.action === "forget"))
			h.state.steps.push(choice({ choice: "none" }), { text: "忘れました。" });
		const run = await h.dialogue.submit({
			requestId: crypto.randomUUID(),
			text,
			conversationId: key,
			attachmentIds,
		});
		const done = await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 });
		expect(done?.status).toBe("completed");
		const input = h.state.calls[start]!.messages.at(-1)!;
		const result = h.state.calls
			.at(-1)!
			.messages.filter((m) => String(m.role) === "tool")
			.map((m) => m.content)
			.join(" ");
		expect(input.attachments?.length ?? 0).toBe(attachmentIds.length);
		return {
			input: input.content,
			result,
			id: run.inputMessageId,
			answerId: done?.answerMessageId,
		};
	}
	return { h, facts, turn };
}

test("novel pictures receive different forms, multiple observations and scoped names but no foreign positions", async () => {
	const { h, facts, turn } = await start();
	try {
		const sample = {
			image: "i1",
			person: "左",
			form: "執事",
			traits: "片眼鏡と額の白い毛束",
			variant: "白いシャツ",
		};
		const bird = {
			image: "i1",
			person: "全体",
			form: "鳥形ロボット",
			traits: "真四角な頭に一本のアンテナ",
			variant: "雪の中",
		};
		const first = await turn("one", "この左の執事があなた", "red", [sample]);
		expect(first.result).toContain("applied");
		expect(facts()[0]?.traits).toBe(sample.traits);
		await turn("two", "これは鳥形ロボットのあなた", "blue", [bird]);
		await turn("three", "これは同じ執事です", "green", [
			{
				...sample,
				person: "右",
				traits: "片眼鏡と銀の鎖",
				variant: "横向きのコート姿",
			},
		]);
		await turn("alias", "執事の愛称はシロ", "", [
			{ form: sample.form, alias: "シロ" },
		]);
		await turn("alias2", "鳥形ロボットの愛称はアオ", "", [
			{ form: bird.form, alias: "アオ" },
		]);
		expect(facts()).toHaveLength(5);
		const novel = await turn("novel", "誰？", "yellow");
		for (const value of [
			sample.traits,
			bird.traits,
			"片眼鏡と銀の鎖",
			"執事の愛称はシロ",
			"鳥形ロボットの愛称はアオ",
		])
			expect(novel.input).toContain(value);
		expect(novel.input).not.toContain("左はあなた");
		expect(novel.input).not.toContain("右はあなた");
		expect(novel.input).not.toContain("画像i1の");
		const repeat = await turn("repeat", "誰？", "red");
		expect(repeat.input).toContain("画像i1の左はあなたを描いた姿");
		const correction = await turn(
			"repeat",
			"左は別人。間違えました",
			undefined,
			[
				{
					action: "correct",
					agentRef: facts().find((f) => f.traits === sample.traits)!.ref,
					negated: true,
				},
			],
		);
		expect(correction.result).toContain("applied");
		const other = await turn("next", "誰？", "purple");
		expect(other.input).not.toContain(sample.traits);
		expect(other.input).toContain("銀の鎖");
		const partial = await turn("again", "誰？", "red");
		expect(partial.input).toContain("画像i1の左はあなたではない");
		expect(partial.input).toContain(bird.traits);
		await turn("erase", "鳥形ロボットの姿をすべて忘れて", undefined, [
			{ action: "forget", wholeForm: true, form: bird.form },
		]);
		expect(facts().some((f) => f.form === bird.form)).toBe(false);
		expect(facts().some((f) => f.alias === "シロ")).toBe(true);
		expect(facts().some((f) => f.traits === "片眼鏡と銀の鎖")).toBe(true);
		expect(h.memory!.list()).toEqual([]);
	} finally {
		await h.close();
	}
});
test("a whole-image correction excludes other pictures' clues from that picture only", async () => {
	const { h, turn } = await start();
	try {
		const sample = {
			image: "i1",
			person: "全体",
			form: "鳥",
			traits: "二本の長い尾羽",
		};
		await turn("first", "これはあなたです", "blue", [sample]);
		await turn("next", "これもあなたです", "red", [sample]);
		await turn("fix", "この絵だけ別人です", "red", [
			{ image: "i1", person: "全体", action: "correct", negated: true },
		]);
		const again = await turn("repeat", "この絵は誰？", "red");
		expect(again.input).toContain("画像i1の全体はあなたではない");
		expect(again.input).not.toContain(sample.traits);
		expect((await turn("novel", "誰？", "green")).input).toContain(
			sample.traits,
		);
		expect((await turn("original", "誰？", "blue")).input).toContain(
			"画像i1の全体はあなたを描いた姿",
		);
	} finally {
		await h.close();
	}
});

test("the receipt distinguishes an image association from visual clues added during the same reply", async () => {
	const { h, turn, facts } = await start();
	try {
		const example = { image: "i1", person: "全体", form: "時計の鳥" };
		const full = { ...example, traits: "三角のくちばしと片目の文字盤" };
		const teaching = await turn("teach", "これもあなたの姿です", "pink", [
			example,
			full,
			full,
		]);
		expect(teaching.result.match(/same_image|visual_clues/g)).toEqual([
			"same_image",
			"visual_clues",
			"visual_clues",
		]);
		expect(facts()).toHaveLength(1);
		expect(facts()[0]?.traits).toBe(full.traits);
		const next = await turn("another", "この子は誰？", "yellow");
		expect(next.input).toContain(
			"あなた（会話エージェント）の姿と教えた「時計の鳥」",
		);
		expect(next.input).toContain(full.traits);
		const repeated = await turn("repeat", "この子もあなた", "pink", [example]);
		expect(repeated.result).toContain("visual_clues");
		expect(facts()).toHaveLength(1);
	} finally {
		await h.close();
	}
});

test("repeating a named example adds missing clues once and cannot replace a correction", async () => {
	const { h, facts, turn } = await start();
	try {
		const example = { image: "i1", person: "全体", form: "ガラスの魚" };
		const full = { ...example, traits: "尾の丸い穴と三本のひげ" };
		const bare = await turn("bare", "これはガラスの魚のあなたです", "cyan", [
			example,
		]);
		expect(bare.result).toContain("same_image");
		const different = await turn("different", "覚えている姿は？");
		expect(different.input).toContain("ガラスの魚");
		expect(different.input).toContain(
			"目印未登録。別の画像と照合する材料なし。",
		);
		expect(
			(await turn("again", "この姿もあなた", "cyan", [full])).result,
		).toContain("applied");
		await turn("repeat", "これはあなたです", "cyan", [full]);
		await turn("partial", "この魚もあなたです", "cyan", [example]);
		expect(facts()).toHaveLength(1);
		expect(facts()[0]?.traits).toBe(full.traits);
		const fix = await turn("fix", "この魚は別人だったよ", "cyan", [
			{ ...example, action: "correct", negated: true },
		]);
		expect(fix.result).toContain("applied");
		const conflict = await turn("conflict", "この姿もあなた", "cyan", [full]);
		expect(conflict.result).toContain("correction_required");
		expect(facts()).toHaveLength(1);
		expect(facts()[0]?.traits).toBeUndefined();
		expect((await turn("unseen", "誰？", "orange")).input).not.toContain(
			example.form,
		);
	} finally {
		await h.close();
	}
});

test("a later teaching reuses only observed words for the referenced picture and never resends the pixels", async () => {
	const { h, turn, facts } = await start();
	try {
		const prior = await turn(
			"old",
			"この絵を説明して",
			"orange",
			[],
			"頭は丸く、左右の耳は三角で緑の模様があります。",
		);
		const args = {
			image: "pi1",
			person: "全体",
			form: "三角耳の子",
			traits: "左右の耳は三角で緑の模様",
		};
		const refused = await turn("old", "その子があなた", undefined, [
			{ ...args, traits: "根拠のない色" },
		]);
		expect(refused.result).toContain("invalid_observation");
		expect(facts()).toEqual([]);
		const learned = await turn("old", "その姿もあなたです", undefined, [args]);
		expect(learned.result).toContain("applied");
		expect((await turn("different", "誰？", "violet")).input).toContain(
			args.traits,
		);
		await h.conversation.retract({ messageId: prior.id });
		expect(facts()).toHaveLength(0);
	} finally {
		await h.close();
	}
});

test("forgetting a nickname leaves an independent answer referring to the form by its ordinary name", async () => {
	const { h, turn, facts } = await start();
	try {
		const form = "月の船",
			alias = "ソラ";
		await turn("name", "月の船の愛称はソラ", "", [{ form, alias }]);
		const ordinary = await turn(
			"ordinary",
			"どんな姿なの？",
			"",
			[],
			"月の船の姿です。",
		);
		const cited = await turn(
			"cited",
			"愛称は？",
			"",
			[],
			"ソラと呼んでください。",
		);
		const name = facts().find((f) => f.alias === alias)!;
		await turn("drop", "月の船の愛称だけ忘れて", "", [
			{ action: "forget", agentRef: name.ref, form },
		]);
		expect(facts()).toHaveLength(0);
		const blocked = (id: string) =>
			h.store.read((db) => h.memory!.isBlockedInTransaction(db, id));
		expect(blocked(cited.answerId!)).toBe(true);
		expect(blocked(ordinary.answerId!)).toBe(false);
	} finally {
		await h.close();
	}
});

test("a write cannot grant a guessed reference to an unseen record in the same answer", async () => {
	const { h, turn, facts } = await start();
	try {
		await turn("seed", "時計の愛称はチク", "", [
			{ form: "時計", alias: "チク" },
		]);
		const before = facts()[0]!;
		const run = await turn(
			"teach",
			"月の船はユキ。時計の愛称はトクに直して。",
			"",
			[
				{ form: "月の船", alias: "ユキ" },
				{
					action: "correct",
					agentRef: before.ref,
					form: "時計",
					alias: "トク",
				},
				{ action: "correct", agentRef: "s2", form: "月の船", alias: "トク" },
			],
		);
		expect(run.input).not.toContain("s2 ");
		expect(run.result).toContain("unknown_agent_ref");
		expect(facts().find((f) => f.form === "月の船")?.alias).toBe("ユキ");
		expect(facts().find((f) => f.form === "時計")?.alias).toBe("トク");
	} finally {
		await h.close();
	}
});
