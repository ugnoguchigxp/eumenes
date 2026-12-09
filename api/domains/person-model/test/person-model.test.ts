import { expect, test } from "bun:test";
import {
	condition,
	first,
	noUpdate,
	personModelHarness,
	question,
	subject,
	third,
	tree,
} from "./person-model.fixture";

const harness = personModelHarness();

async function askAboutSchedule(h: Awaited<ReturnType<typeof harness>>) {
	const [root, earlier, later] = tree.nodes;
	if (root?.kind !== "condition" || !earlier || !later)
		throw new Error("fixture_tree_shape");
	await h.capture("start");
	h.answers.push({
		...noUpdate,
		evidence: [{ id: "e1", kind: "experience", quote: first, contextIds: [] }],
		trees: [
			{ ...tree, nodes: [{ ...root, no: null, evidenceIds: ["e1"] }, earlier] },
		],
		questions: [
			{
				id: "q1",
				topic: subject,
				condition: "もう出発した人",
				difference: "連絡する順番",
				opportunity: "予定の話",
				question,
				evidenceIds: ["e1"],
				targetBranch: { treeId: tree.id, nodeId: root.id, branch: "no" },
			},
		],
	});
	const original = await h.reply(
		await h.address(first),
		"連絡の順番に理由があったんですね。",
	);
	await h.drain();
	expect(h.view().questions[0]?.status).toBe("ready");
	h.answers.push({
		...noUpdate,
		resolved: [{ id: "q1", evidenceIds: ["e1"] }],
	});
	const delivered = await h.reply(
		await h.address("予定変更の話を続けます。", original.id),
		question,
		{ id: "q1", excerpt: question },
	);
	await h.drain();
	expect(h.view().questions[0]?.status).toBe("waiting");
	return { delivered, root, later };
}

async function interview(h: Awaited<ReturnType<typeof harness>>) {
	const { delivered, root, later } = await askAboutSchedule(h);
	h.answers.push({
		...noUpdate,
		evidence: [
			{
				id: "e2",
				kind: "conditional",
				quote: third,
				contextIds: ["c2"],
			},
		],
		treePatches: [
			{
				id: tree.id,
				nodes: [
					{ id: root.id, no: later.id, evidenceIds: root.evidenceIds },
					later,
				],
			},
		],
		resolved: [{ id: "q1", evidenceIds: ["e2"] }],
	});
	await h.reply(
		await h.address(third, delivered.id),
		"状況で連絡の順を変えるんですね。",
	);
	await h.drain();
	expect(h.view().trees).toEqual([tree]);
	return { delivered };
}

test("a delivered question grounds its answer, the reviewed tree transfers to a new scene, and forgetting the question invalidates it", async () => {
	const h = await harness();
	const { delivered } = await interview(h);
	const request = h.inputs[2] as { evidence: unknown; questions: unknown };
	expect(request).toMatchObject({
		currentQuestion: "q1",
		currentQuestionBranch: { treeId: tree.id, nodeId: "travel", branch: "no" },
		premises: expect.arrayContaining([
			{ id: "c2", role: "assistant", text: question },
		]),
	});
	expect(request.evidence).toEqual([{ id: "e1", kind: "experience" }]);
	expect(request.questions).toEqual([
		{
			id: "q1",
			topic: subject,
			condition: "もう出発した人",
			difference: "連絡する順番",
			opportunity: "予定の話",
			question,
			evidenceIds: ["e1"],
			status: "waiting",
		},
	]);
	expect(h.outputExamples[2]).toMatchObject({
		evidence: [{ kind: "conditional", contextIds: ["c2"] }],
		treePatches: [
			{
				id: "existing_tree",
				nodes: expect.arrayContaining([
					{
						id: "existing_condition",
						no: "later_notice",
						ask: "納品をお待ちの方はいますか？",
						evidenceIds: ["existing_evidence", "sample_2"],
					},
				]),
			},
		],
		resolved: [{ id: "asked_question", evidenceIds: ["sample_2"] }],
	});
	expect(h.outputSchemas[2]).toMatchObject({
		required: expect.arrayContaining(["treePatches"]),
	});
	expect(h.view().questions[0]).toMatchObject({
		status: "resolved",
		answerEvidenceIds: ["e2"],
	});
	expect(h.view().evidence.find(({ id }) => id === "e2")).toMatchObject({
		quote: third,
		context: [{ id: delivered.id }],
	});
	const version = await h.store.write((db) =>
		h.models.saveVersionInTransaction(db, {
			...h.edit(),
			selection: [{ treeId: tree.id, nodeIds: ["travel", "now", "later"] }],
		}),
	);
	await h.store.write((db) =>
		h.models.permitVersionInTransaction(db, {
			...h.edit(),
			version: version.version,
			allow: true,
		}),
	);
	const replay = await h.store.write((db) =>
		h.replays.openReplayInTransaction(db, {
			...h.edit(),
			version: version.version,
		}),
	);
	const submit = (text: string, expectedTurn: number) =>
		h.store.write((db) =>
			h.replays.sendReplayInTransaction(db, {
				modelId: replay.modelId,
				replayId: replay.replayId,
				text,
				expectedTurn,
				requestId: crypto.randomUUID(),
			}),
		);
	h.answers.push((data: unknown) => {
		expect(data).toMatchObject({
			trees: [
				{
					id: tree.id,
					nodes: [
						{
							id: "travel",
							focus: "すでに出発した人",
							condition: "旧集合場所へ向かっている人がいる",
						},
					],
				},
			],
		});
		return { trees: [{ treeId: tree.id, facts: [] }] };
	});
	await submit("社内見学の開始場所を変えたいです。", 0);
	await h.drain();
	const output = () =>
		h.store.read((db) =>
			h.replays.replayInTransaction(db, replay.modelId, replay.replayId),
		);
	expect(output().turns[0]?.answer?.text).toBe(condition);
	h.answers.push({
		trees: [
			{
				treeId: tree.id,
				facts: [
					{
						nodeId: "travel",
						value: "yes",
						source: { turnId: "t1", passageId: "p1" },
					},
				],
			},
		],
	});
	await submit("はい、一人だけです。", 1);
	await h.drain();
	expect(output().turns[1]?.answer).toMatchObject({
		kind: "unavailable",
		currentPath: { treeId: tree.id, nodeIds: ["travel"] },
	});
	h.answers.push((data: unknown) => {
		const { input } = data as { input: { turnId: string; text: string } };
		return {
			trees: [
				{
					treeId: tree.id,
					facts: [
						{
							nodeId: "travel",
							value: "yes",
							source: { turnId: input.turnId, quote: input.text },
						},
					],
				},
			],
		};
	});
	await submit("二人がもう向かっています。", 2);
	await h.drain();
	expect(output().turns[2]?.answer?.text).toBe(
		"まず向かっている人に一報します。",
	);
	h.sources.delete(delivered.id);
	expect(h.view().evidence.some(({ id }) => id === "e2")).toBe(false);
	expect(output).toThrow("person_model_replay_unavailable");
});

test("an ineligible intake stays ineligible and paused collection rejects a previously accepted turn", async () => {
	const h = await harness();
	const early = await h.address("開始前の発言");
	await h.capture("start");
	await h.reply(early, "分かりました。");
	const waiting = await h.address("休止の前に受け付けた発言");
	await h.capture("pause");
	await h.reply(waiting, "分かりました。");
	await h.drain();
	expect(h.view().captures).toHaveLength(0);
	expect(h.inputs).toHaveLength(0);
});

test("a delivered question keeps its context when an edit changes the condition it targeted", async () => {
	const h = await harness();
	const { delivered, root } = await askAboutSchedule(h);
	await h.store.write((db) =>
		h.models.correctInTransaction(db, {
			...h.edit(),
			treeId: tree.id,
			nodeId: root.id,
			field: "condition",
			text: "変更先がすでに確定している",
		}),
	);
	h.answers.push(noUpdate);
	await h.reply(await h.address(third, delivered.id), "分かりました。");
	await h.drain();
	expect(h.inputs[2]).toMatchObject({
		currentQuestion: "q1",
		currentQuestionBranch: null,
		premises: expect.arrayContaining([
			{ id: "c2", role: "assistant", text: question },
		]),
	});
	expect(h.view().questions[0]?.status).toBe("waiting");
});

test("invalid draft trees and questions never discard independently valid capture evidence", async () => {
	const h = await harness();
	await h.capture("start");
	const candidate = {
		condition: "出発状況",
		difference: "連絡の順",
		opportunity: "予定の話",
		question,
	};
	h.answers.push({
		...noUpdate,
		evidence: [
			{ id: "e1", kind: "experience", passageId: "p1", contextIds: [] },
			{
				id: "unavailable",
				kind: "experience",
				passageId: "p99",
				contextIds: [],
			},
		],
		trees: [
			{
				...tree,
				nodes: tree.nodes.map((node) => ({ ...node, evidenceIds: ["e1"] })),
			},
			{ ...tree, id: "unreachable", root: "missing" },
			{ id: "metadata_missing", nodes: tree.nodes },
		],
		questions: [
			{
				...candidate,
				id: "outside",
				topic: "許可していない観点",
				evidenceIds: ["e1"],
			},
			{ ...candidate, id: "missing", topic: subject, evidenceIds: ["missing"] },
			{
				...candidate,
				id: "intended",
				topic: subject,
				evidenceIds: ["e1"],
				targetBranch: { treeId: tree.id, nodeId: "travel", branch: "no" },
			},
		],
	});
	await h.reply(
		await h.address(`${first}他の相談も受けました。`),
		"連絡の順番に理由がありますね。",
	);
	await h.drain();
	expect(h.outputSchemas[0]).toMatchObject({
		properties: {
			evidence: {
				items: {
					required: ["id", "kind", "passageId", "contextIds"],
					additionalProperties: false,
					properties: {
						passageId: { enum: ["p1", "p2"] },
						contextIds: { maxItems: 0 },
					},
				},
			},
		},
	});
	expect(h.outputSchemas[0]).not.toHaveProperty(
		"properties.evidence.items.properties.quote",
	);
	expect(h.view().captures[0]?.status).toBe("applied");
	expect(h.view().trees).toHaveLength(1);
	expect(h.view().evidence).toHaveLength(1);
	expect(h.view().evidence[0]?.quote).toBe(first);
	expect(h.view().questions.map(({ id }) => id)).toEqual(["intended"]);
	expect(h.view().questions[0]?.targetBranch).toBeUndefined();
});

test("conflicting evidence suspends only the affected branch and a later correction cannot revive an older answer", async () => {
	const h = await harness();
	await interview(h);
	const save = (nodeIds: string[]) =>
		h.store.write((db) =>
			h.models.saveVersionInTransaction(db, {
				...h.edit(),
				selection: [{ treeId: tree.id, nodeIds }],
			}),
		);
	const version = await save(["travel", "now", "later"]);
	await h.store.write((db) =>
		h.models.permitVersionInTransaction(db, {
			...h.edit(),
			version: version.version,
			allow: true,
		}),
	);
	const contrast =
		"先週は向かっている人がいても、変更後の場所が決まるまで知らせませんでした。";
	h.answers.push({
		...noUpdate,
		evidence: [
			{ id: "e3", kind: "experience", quote: contrast, contextIds: [] },
		],
		questions: [
			{
				id: "q2",
				topic: subject,
				condition: "連絡を待つ理由",
				difference: "急ぐか待つか",
				opportunity: "先週の話",
				question: "先週は何を先に確かめたのですか？",
				evidenceIds: ["e1", "e3"],
			},
		],
		conflicts: [
			{
				treeId: tree.id,
				nodeId: "now",
				evidenceIds: ["e1", "e3"],
				questionId: "q2",
			},
		],
	});
	await h.reply(await h.address(contrast), "そのときは順番が違ったのですね。");
	await h.drain();
	expect(h.view().conflicts).toMatchObject([
		{ treeId: tree.id, nodeId: "now", evidenceIds: ["e1", "e3"] },
	]);
	await expect(save(["travel", "now"])).rejects.toThrow(
		"person_model_unresolved_conflict",
	);
	const replay = await h.store.write((db) =>
		h.replays.openReplayInTransaction(db, {
			...h.edit(),
			version: version.version,
		}),
	);
	const tryBranch = async (value: "yes" | "no", expectedTurn: number) => {
		h.answers.push((data: unknown) => {
			const { input } = data as { input: { turnId: string; text: string } };
			return {
				trees: [
					{
						treeId: tree.id,
						facts: [
							{
								nodeId: "travel",
								value,
								source: { turnId: input.turnId, quote: input.text },
							},
						],
					},
				],
			};
		});
		await h.store.write((db) =>
			h.replays.sendReplayInTransaction(db, {
				modelId: replay.modelId,
				replayId: replay.replayId,
				expectedTurn,
				requestId: crypto.randomUUID(),
				text:
					value === "yes"
						? "もう着きそうな人がいます。"
						: "全員まだ出発していません。",
			}),
		);
		await h.drain();
		return h.store
			.read((db) =>
				h.replays.replayInTransaction(db, replay.modelId, replay.replayId),
			)
			.turns.at(-1)?.answer;
	};
	expect((await tryBranch("yes", 0))?.kind).toBe("unavailable");
	expect((await tryBranch("no", 1))?.text).toBe(
		"変更先を決めてからまとめて知らせます。",
	);
	await h.store.write((db) =>
		h.models.correctInTransaction(db, {
			...h.edit(),
			treeId: tree.id,
			nodeId: "now",
			field: "response",
			text: "急ぎなら一報します。",
		}),
	);
	expect(h.view().conflicts).toHaveLength(0);
	await save(["travel", "now", "later"]);
	expect((await tryBranch("yes", 2))?.kind).toBe("unavailable");
});

test("cancelling a replay frees its previous revision without exposing a stale answer", async () => {
	const h = await harness();
	await interview(h);
	const version = await h.store.write((db) =>
		h.models.saveVersionInTransaction(db, {
			...h.edit(),
			selection: [{ treeId: tree.id, nodeIds: ["travel", "now", "later"] }],
		}),
	);
	await h.store.write((db) =>
		h.models.permitVersionInTransaction(db, {
			...h.edit(),
			version: version.version,
			allow: true,
		}),
	);
	const opened = await h.store.write((db) =>
		h.replays.openReplayInTransaction(db, {
			...h.edit(),
			version: version.version,
		}),
	);
	const target = { modelId: opened.modelId, replayId: opened.replayId };
	const first = await h.store.write((db) =>
		h.replays.sendReplayInTransaction(db, {
			...target,
			expectedTurn: 0,
			requestId: crypto.randomUUID(),
			text: "最初の場面",
		}),
	);
	await h.store.write((db) =>
		h.replays.cancelReplayInTransaction(db, {
			...target,
			turnId: first.turnId,
		}),
	);
	expect(
		h.store.read((db) =>
			h.replays.replayInTransaction(db, target.modelId, target.replayId),
		),
	).toMatchObject({
		revision: 1,
		turns: [{ state: "cancelled", answer: null }],
	});
	h.answers.push({ trees: [] });
	await h.store.write((db) =>
		h.replays.sendReplayInTransaction(db, {
			...target,
			expectedTurn: 1,
			requestId: crypto.randomUUID(),
			text: "別の場面",
		}),
	);
	await h.drain();
	expect(
		h.store.read((db) =>
			h.replays.replayInTransaction(db, target.modelId, target.replayId),
		).turns[1]?.state,
	).toBe("completed");
});
