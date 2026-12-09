import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import type { InferencePort } from "../../inference";
import { createQueue, migrations as queueMigrations } from "../../queue";
import type {
	SessionReplyProposal,
	SessionTurnAddress,
} from "../../tool-runtime";
import {
	createPersonModels,
	createPersonReplays,
	createPersonModelSession,
	createPersonEvaluations,
	enqueueCapture,
	migrations,
	registerCaptureJobs,
	registerReplayJobs,
} from "..";
import type {
	DecisionTree,
	InterviewUpdate,
	SourceMessage,
} from "../contracts";
import type { HeldOutCase } from "../contracts/evaluation";

const resources: Array<() => Promise<void>> = [];
afterEach(async () => {
	for (const close of resources.splice(0)) await close();
});

const owner = { scope: "a-scope", principal: "a-person" };
const noUpdate: InterviewUpdate = {
	evidence: [],
	trees: [],
	questions: [],
	resolved: [],
	deferred: [],
	deferredTopics: [],
};
const condition = "すでに向かっている人はいますか？";
const subject = "予定変更の連絡";
const first = "向かっている人に、次の場所が決まる前に一報しました。";
const question = "誰も出発していなかったら、変更先を決める前に伝えますか？";
const third = "それなら変更先を決めてからまとめて伝えます。";
const tree: DecisionTree = {
	id: "notice",
	topic: subject,
	scene: "複数人の予定が変わる",
	root: "travel",
	nodes: [
		{
			id: "travel",
			kind: "condition",
			focus: "すでに出発した人",
			condition: "旧集合場所へ向かっている人がいる",
			ask: condition,
			yes: "now",
			no: "later",
			unknown: null,
			evidenceIds: ["e1", "e2"],
		},
		{
			id: "now",
			kind: "answer",
			focus: "先に知らせる相手",
			response: "まず向かっている人に一報します。",
			reason: null,
			evidenceIds: ["e1"],
		},
		{
			id: "later",
			kind: "answer",
			focus: "変更先の確定",
			response: "変更先を決めてからまとめて知らせます。",
			reason: null,
			evidenceIds: ["e2"],
		},
	],
};

async function harness() {
	const path = mkdtempSync(join(tmpdir(), "eumenes-person-model-"));
	const store = openStore(join(path, "db.sqlite"), [
		...queueMigrations,
		...migrations,
	]);
	const queue = createQueue(store);
	resources.push(async () => {
		await queue.close();
		await store.close();
		rmSync(path, { recursive: true, force: true });
	});
	const sources = new Map<string, SourceMessage>();
	const inputs: unknown[] = [];
	const answers: Array<unknown | ((data: unknown) => unknown)> = [];
	const inference = {
		captureUserControlInTransaction: () => crypto.randomUUID(),
		executeControl: async (requestId, messages) => {
			const data = JSON.parse(messages.at(-1)!.content);
			inputs.push(data);
			const output = answers.shift();
			if (!output) throw new Error("fixture_output_missing");
			return {
				requestId,
				attemptId: crypto.randomUUID(),
				value: JSON.stringify(
					typeof output === "function" ? output(data) : output,
				),
			};
		},
		acceptInTransaction: () => true,
	} satisfies Pick<
		InferencePort,
		"captureUserControlInTransaction" | "executeControl" | "acceptInTransaction"
	>;
	const deps = {
		owner,
		queue,
		inference,
		now: () => new Date().toISOString(),
		source: (_db: unknown, id: string) => sources.get(id) ?? null,
		updatePublication() {},
	};
	const models = createPersonModels(deps);
	const replays = createPersonReplays(deps);
	const evaluations = createPersonEvaluations(deps);
	const session = createPersonModelSession({
		...deps,
		enqueueCapture: (db, row, rev) => enqueueCapture(queue, db, row, rev),
	});
	registerCaptureJobs(deps);
	registerReplayJobs(deps);
	const { modelId } = await store.write((db) =>
		models.createInTransaction(db, { name: "検証用の人物", topics: [subject] }),
	);
	const sessionId = crypto.randomUUID();
	const work = await store.write((db) =>
		session.openInTransaction(db, { sessionId, targetRef: modelId }),
	);
	const view = () => store.read((db) => models.getInTransaction(db, modelId));
	const edit = () => {
		const model = view();
		return {
			modelId,
			expectedRevision: model.revision,
			generation: model.generation,
		};
	};
	const capture = (state: "start" | "pause" | "withdraw") =>
		store.write((db) => models.captureInTransaction(db, { ...edit(), state }));
	function source(text: string, role: "user" | "assistant") {
		const message: SourceMessage = {
			...owner,
			id: crypto.randomUUID(),
			revision: crypto.randomUUID(),
			text,
			role,
			conversationId: "fixture",
			createdAt: deps.now(),
		};
		sources.set(message.id, message);
		return message;
	}
	async function address(text: string, previousReplyId?: string) {
		const input = source(text, "user");
		const turn: SessionTurnAddress = {
			...owner,
			scopeKey: owner.scope,
			sessionId,
			workRef: work.workRef,
			runId: crypto.randomUUID(),
			epoch: 1,
			acceptedAt: deps.now(),
			conversationId: input.conversationId,
			input: { id: input.id, revision: input.revision },
			previousReplyId,
		};
		await store.write((db) =>
			session.turnObserver.receivedInTransaction(db, turn),
		);
		return turn;
	}
	async function reply(
		turn: SessionTurnAddress,
		text: string,
		proposal?: SessionReplyProposal,
	) {
		const output = source(text, "assistant");
		await store.write((db) => {
			session.beginTurnInTransaction(db, turn.workRef, turn.runId);
			if (proposal) {
				const prompt = session.turnObserver.promptInTransaction(db, turn);
				expect(prompt).not.toBeNull();
				expect(
					session.turnObserver.canReplyInTransaction(
						db,
						turn,
						prompt!.stamp,
						proposal,
					),
				).toBe(true);
			}
			session.turnObserver.repliedInTransaction(db, turn, {
				...output,
				proposal,
			});
			session.turnObserver.endedInTransaction(db, turn.workRef, turn.runId);
			session.endTurnInTransaction(db, turn.workRef, turn.runId);
		});
		return output;
	}
	async function drain() {
		for (let attempt = 0; attempt < 100; attempt++) {
			await queue.tick();
			if (queue.stats().openJobs === 0) return;
			await new Promise((resolve) => setImmediate(resolve));
		}
		throw new Error("fixture_queue_not_settled");
	}
	return {
		store,
		queue,
		sources,
		inputs,
		answers,
		models,
		replays,
		evaluations,
		session,
		view,
		edit,
		capture,
		address,
		reply,
		drain,
	};
}

async function interview(h: Awaited<ReturnType<typeof harness>>) {
	await h.capture("start");
	h.answers.push({
		...noUpdate,
		evidence: [{ id: "e1", kind: "experience", quote: first, contextIds: [] }],
		questions: [
			{
				id: "q1",
				topic: subject,
				condition: "もう出発した人",
				difference: "連絡する順番",
				opportunity: "予定の話",
				question,
				evidenceIds: ["e1"],
			},
		],
	});
	const original = await h.reply(
		await h.address(first),
		"連絡の順番に理由があったんですね。",
	);
	await h.drain();
	expect(h.view().questions[0]?.status).toBe("ready");
	h.answers.push(noUpdate);
	const delivered = await h.reply(
		await h.address("予定変更の話を続けます。", original.id),
		question,
		{ id: "q1", excerpt: question },
	);
	await h.drain();
	expect(h.view().questions[0]?.status).toBe("waiting");
	h.answers.push({
		...noUpdate,
		evidence: [
			{
				id: "e2",
				kind: "conditional",
				quote: third,
				contextIds: [delivered.id],
			},
		],
		trees: [tree],
		resolved: ["q1"],
	});
	await h.reply(
		await h.address(third, delivered.id),
		"状況で連絡の順を変えるんですね。",
	);
	await h.drain();
	return { delivered };
}

test("a delivered question grounds its answer, the reviewed tree transfers to a new scene, and forgetting the question invalidates it", async () => {
	const h = await harness();
	const { delivered } = await interview(h);
	expect(h.view().questions[0]?.status).toBe("resolved");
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
	h.answers.push({ trees: [{ treeId: tree.id, facts: [] }] });
	await submit("社内見学の開始場所を変えたいです。", 0);
	await h.drain();
	const output = () =>
		h.store.read((db) =>
			h.replays.replayInTransaction(db, replay.modelId, replay.replayId),
		);
	expect(output().turns[0]?.answer?.text).toBe(condition);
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
	await submit("二人がもう向かっています。", 1);
	await h.drain();
	expect(output().turns[1]?.answer?.text).toBe(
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

test("a question with an unapproved topic or missing proof never discards valid capture evidence", async () => {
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
		],
		trees: [
			{
				...tree,
				nodes: tree.nodes.map((node) => ({ ...node, evidenceIds: ["e1"] })),
			},
		],
		questions: [
			{
				...candidate,
				id: "outside",
				topic: "許可していない観点",
				evidenceIds: ["e1"],
			},
			{ ...candidate, id: "missing", topic: subject, evidenceIds: ["missing"] },
			{ ...candidate, id: "intended", topic: subject, evidenceIds: ["e1"] },
		],
	});
	await h.reply(
		await h.address(`${first}他の相談も受けました。`),
		"連絡の順番に理由がありますね。",
	);
	await h.drain();
	expect(h.view().captures[0]?.status).toBe("applied");
	expect(h.view().trees).toHaveLength(1);
	expect(h.view().evidence[0]?.quote).toBe(first);
	expect(h.view().questions.map(({ id }) => id)).toEqual(["intended"]);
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

test("baseline answers are sealed before reviewing the tree and held-out methods stay blinded through scoring", async () => {
	const h = await harness();
	const { modelId } = h.edit();
	const cases: HeldOutCase[] = [
		...Array.from({ length: 6 }, (_, index) =>
			[0, 1].map((side) => ({
				id: `p${index}_${side}`,
				pairId: `p${index}`,
				kind: index % 2 ? ("condition" as const) : ("surface" as const),
				scene: `初見の場面 ${index} の条件 ${side} です。`,
				clues: [],
			})),
		).flat(),
		{
			id: "outside",
			pairId: null,
			kind: "outside",
			scene: "適用範囲外です。",
			clues: [],
		},
		{
			id: "insufficient",
			pairId: null,
			kind: "insufficient",
			scene: "証拠不足です。",
			clues: [],
		},
	];
	const reserve = {
		...cases.find(({ id }) => id === "outside")!,
		id: "reserve",
		scene: "採録で扱わなかった別の相談です。",
	};
	await h.store.write((db) =>
		h.evaluations.planInTransaction(db, {
			modelId,
			expectedRevision: 0,
			plan: {
				studyId: "pilot",
				participant: 1,
				topic: "B",
				cases,
				fixedQuestions: [],
				reserveCases: [reserve],
				replaceWhen: "採録の発言に同じ場面が現れた場合",
				rubric: "着眼点・判断・受け答えの一致を確認する。",
			},
		}),
	);
	await h.capture("start");
	h.answers.push({
		...noUpdate,
		evidence: [{ id: "e1", kind: "experience", quote: first, contextIds: [] }],
		trees: [
			{
				...tree,
				nodes: tree.nodes.map((node) => ({ ...node, evidenceIds: ["e1"] })),
			},
		],
	});
	await h.reply(await h.address(first), "状況に合わせるんですね。");
	await h.drain();
	expect(h.view().trees).toHaveLength(0);
	const evaluation = () =>
		h.store.read((db) => h.evaluations.getInTransaction(db, modelId))!;
	const evalEdit = () => ({
		modelId,
		evaluationRevision: evaluation().revision,
	});
	await h.store.write((db) =>
		h.evaluations.freezeInTransaction(db, {
			...evalEdit(),
			interview: {
				decisionPoints: 1,
				spontaneous: 1,
				naturalness: 4,
				ease: 4,
				repeated: 0,
				stopped: false,
			},
			replacements: [{ original: "outside", reserve: reserve.id }],
		}),
	);
	expect(evaluation().state).toBe("baseline");
	for (const scenario of cases.map((scenario) =>
		scenario.id === "outside" ? reserve : scenario,
	)) {
		await h.store.write((db) =>
			h.evaluations.recordBaselineInTransaction(db, {
				...evalEdit(),
				caseId: scenario.id,
				answer: {
					focus: "本人だけの基準回答",
					response: "先に話します。",
					action: "確認します。",
					clueIds: [],
				},
			}),
		);
	}
	expect(evaluation().state).toBe("review");
	expect(h.view().trees).toHaveLength(1);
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
	for (let i = 0; i < 28; i++)
		h.answers.push((input: unknown) => {
			expect(JSON.stringify(input)).not.toContain("本人だけの基準回答");
			return "trees" in (input as object)
				? { trees: [] }
				: {
						action: "unavailable",
						text: "判断できる範囲を超えています。",
						focus: null,
						reason: null,
					};
		});
	await h.store.write((db) =>
		h.evaluations.launchInTransaction(db, {
			...evalEdit(),
			version: version.version,
			changedPairs: ["p1", "p3", "p5"],
			verifiedHoldout: true,
		}),
	);
	await h.drain();
	expect(evaluation().canScore).toBe(true);
	await h.store.write((db) => h.evaluations.blindInTransaction(db, evalEdit()));
	const trials = evaluation().trials;
	expect(trials).toHaveLength(28);
	expect(trials.filter(({ caseId }) => caseId === reserve.id)).toHaveLength(2);
	expect(evaluation().rubric).toContain("着眼点");
	expect(
		trials.every((trial) => !("method" in trial) && !("evidence" in trial)),
	).toBe(true);
	for (const { trialId } of trials)
		await h.store.write((db) =>
			h.evaluations.rateInTransaction(db, {
				...evalEdit(),
				trialId,
				rating: {
					attention: true,
					question: true,
					decision: true,
					style: 4,
					guard: true,
				},
			}),
		);
	expect(evaluation().state).toBe("audit");
	for (const { trialId } of evaluation().trials)
		await h.store.write((db) =>
			h.evaluations.auditInTransaction(db, {
				...evalEdit(),
				trialId,
				grounded: true,
			}),
		);
	const result = evaluation().result;
	expect(evaluation().state).toBe("complete");
	expect(result?.replay?.ratings).toHaveLength(28);
	expect(JSON.stringify(result)).not.toContain("本人だけの基準回答");
});
