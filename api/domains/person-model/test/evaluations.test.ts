import { expect, test } from "bun:test";
import type { CallSession } from "../../inference";
import type { HeldOutCase } from "../contracts/evaluation";
import { evaluationOf } from "../repository/evaluations";
import { replayTurns } from "../repository/replays";
import {
	first,
	noUpdate,
	personModelHarness,
	tree,
} from "./person-model.fixture";

const harness = personModelHarness();

async function prepareHeldOutEvaluation(rounds: number, failedCaseId?: string) {
	let now = Date.now();
	const h = await harness(() => now);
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
				styleCaseIds: ["p0_0", "outside"],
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
	for (let index = 1; index < rounds; index++) {
		h.answers.push(noUpdate);
		await h.reply(
			await h.address(`連絡順についての補足 ${index}`),
			"分かりました。",
		);
		await h.drain();
	}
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
	if (rounds === 1)
		expect(evaluation().result).toMatchObject({
			method: "adaptive",
			rounds: 1,
			interview: { decisionPoints: 1, spontaneous: 1 },
			replay: null,
		});
	else expect(evaluation().result).toBeNull();
	const retainedCases = cases.map((scenario) =>
		scenario.id === "outside" ? reserve : scenario,
	);
	const failedScene = retainedCases.find(
		({ id }) => id === failedCaseId,
	)?.scene;
	for (const scenario of retainedCases) {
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
			if (
				failedScene !== undefined &&
				"trees" in (input as object) &&
				(input as { input: { text: string } }).input.text === failedScene
			)
				return { invalid: true };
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
	return {
		h,
		version,
		retainedCases,
		reserve,
		evaluation,
		evalEdit,
		advance: (ms: number) => (now += ms),
	};
}

test("baseline answers are sealed before reviewing the tree and held-out methods stay blinded through scoring", async () => {
	const { h, retainedCases, reserve, evaluation, evalEdit, advance } =
		await prepareHeldOutEvaluation(1);
	const { modelId } = h.edit();
	const pending = h.queue.list({ kind: "person-model.replay" }).items;
	expect(pending).toHaveLength(28);
	expect(
		pending.every(
			({ lane, deadlineAt }) => lane === "background" && deadlineAt === null,
		),
	).toBe(true);
	// Earlier model calls can keep an evaluation waiting longer than one trial's inference limit.
	const now = advance(125_000);
	await h.drain();
	expect(evaluation().canScore).toBe(true);
	const executed = h.store.read((db) =>
		evaluationOf(db, modelId)!.trials.flatMap(({ replayId }) =>
			replayTurns(db, replayId),
		),
	);
	expect(executed).toHaveLength(28);
	expect(executed.every(({ deadline }) => deadline === now + 120_000)).toBe(
		true,
	);
	const replayInputs = h.inputs.slice(1) as Array<{
		input: { text: string };
		prior: unknown[];
		excerpts: unknown;
		trees?: unknown;
	}>;
	for (const { scene } of retainedCases) {
		const pair = replayInputs.filter(({ input }) => input.text === scene);
		expect(pair).toHaveLength(2);
		expect(pair.filter(({ trees }) => trees !== undefined)).toHaveLength(1);
		expect(pair[0]!.input).toEqual(pair[1]!.input);
		for (const { prior, excerpts } of pair) {
			expect(prior).toEqual([]);
			expect(excerpts).toEqual([
				{ id: "e1", kind: "experience", quote: first },
			]);
		}
	}
	await h.store.write((db) => h.evaluations.blindInTransaction(db, evalEdit()));
	const trials = evaluation().trials;
	expect(trials).toHaveLength(28);
	expect(trials.filter(({ caseId }) => caseId === reserve.id)).toHaveLength(2);
	expect(evaluation().rubric).toContain("着眼点");
	expect(
		trials.every((trial) => !("method" in trial) && !("evidence" in trial)),
	).toBe(true);
	const ratedCases = trials.filter(({ styleRequired }) => styleRequired);
	expect(ratedCases.map(({ caseId }) => caseId).sort()).toEqual([
		"p0_0",
		"p0_0",
		reserve.id,
		reserve.id,
	]);
	const styleOnly = {
		attention: true,
		question: true,
		decision: true,
		guard: true,
	};
	for (const expectedStyle of [true, false]) {
		const trial = trials.find(
			({ styleRequired }) => styleRequired === expectedStyle,
		)!;
		await expect(
			h.store.write((db) =>
				h.evaluations.rateInTransaction(db, {
					...evalEdit(),
					trialId: trial.trialId,
					rating: { ...styleOnly, style: expectedStyle ? null : 4 },
				}),
			),
		).rejects.toThrow("person_model_evaluation_style_invalid");
	}
	for (const { trialId, styleRequired } of trials)
		await h.store.write((db) =>
			h.evaluations.rateInTransaction(db, {
				...evalEdit(),
				trialId,
				rating: {
					attention: true,
					question: true,
					decision: true,
					style: styleRequired ? 4 : null,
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
	expect(result?.replay?.styleCaseIds).toEqual(["p0_0", reserve.id]);
	expect(
		result?.replay?.ratings.filter(({ style }) => style !== null),
	).toHaveLength(4);
	expect(JSON.stringify(result)).not.toContain("本人だけの基準回答");
});

test("evaluation yields from the auxiliary slot and retries with the original deadline", async () => {
	const { h, evaluation, advance } = await prepareHeldOutEvaluation(1);
	const entered = Promise.withResolvers<CallSession | undefined>();
	const preempt = Promise.withResolvers<void>();
	h.answers.unshift(
		async (_data: unknown, session: CallSession | undefined) => {
			entered.resolve(session);
			await preempt.promise;
			throw new Error("larm_preempted");
		},
	);
	const jobs = () => h.queue.list({ kind: "person-model.replay" }).items;
	try {
		await h.queue.tick();
		expect(await entered.promise).toMatchObject({
			sessionRole: "auxiliary",
			yields: true,
		});
		const resources = h.queue.stats().resources;
		expect(resources["inference.aux"]?.inUse).toBe(1);
		expect(resources["inference.llm"]?.inUse).toBe(0);
		const job = jobs().find(({ state }) => state === "running")!;
		const turns = () => h.store.read((db) => replayTurns(db, job.subjectRef!));
		const deadline = turns()[0]!.deadline;
		expect(deadline).toBe(advance(0) + 120_000);
		preempt.resolve();
		for (let check = 0; check < 100; check++) {
			await h.queue.tick();
			if (
				jobs().some(({ id, state }) => id === job.id && state === "retry_wait")
			)
				break;
			await new Promise((resolve) => setImmediate(resolve));
		}
		const retry = jobs().find(({ id }) => id === job.id)!;
		expect(retry).toMatchObject({
			state: "retry_wait",
			errorCode: "larm_preempted",
		});
		expect(turns()[0]!.state).toBe("queued");
		advance(Math.max(1, Date.parse(retry.availableAt) - advance(0)));
		await h.drain();
		expect(jobs().find(({ id }) => id === job.id)?.attempt).toBe(2);
		expect(turns()[0]).toMatchObject({ state: "completed", deadline });
		expect(evaluation().canScore).toBe(true);
	} finally {
		preempt.resolve();
	}
});

test("one failed comparison leaves the interview exportable and prevents blind scoring", async () => {
	const { h, version, evaluation, evalEdit } = await prepareHeldOutEvaluation(
		6,
		"p0_0",
	);
	await h.drain();
	const check = evaluation();
	const incompleteReplay = { ready: 27, failed: 1 };
	expect(check).toMatchObject({
		state: "run",
		failed: true,
		canScore: false,
		incompleteReplay,
		result: {
			method: "adaptive",
			rounds: 6,
			incompleteReplay,
			replay: null,
		},
	});
	expect(JSON.stringify(check.result)).not.toContain("本人だけの基準回答");
	await expect(
		h.store.write((db) => h.evaluations.blindInTransaction(db, evalEdit())),
	).rejects.toThrow("person_model_evaluation_incomplete");
	for (const allow of [false, true]) {
		await h.store.write((db) =>
			h.models.permitVersionInTransaction(db, {
				...h.edit(),
				version: version.version,
				allow,
			}),
		);
		expect(evaluation()).toMatchObject({
			canScore: false,
			incompleteReplay: null,
			result: null,
		});
	}
});

test("revoking a version stops pending trials and discards a late answer after reauthorization", async () => {
	const { h, version, evaluation } = await prepareHeldOutEvaluation(6);
	const { modelId } = h.edit();
	const signal = Promise.withResolvers<AbortSignal>();
	const finish = Promise.withResolvers<void>();
	h.answers.unshift(
		async (_data: unknown, _session: CallSession, caller: AbortSignal) => {
			signal.resolve(caller);
			await finish.promise;
			return { trees: [] };
		},
	);
	const permits = (allow: boolean) =>
		h.store.write((db) =>
			h.models.permitVersionInTransaction(db, {
				...h.edit(),
				version: version.version,
				allow,
			}),
		);
	const jobs = () => h.queue.list({ kind: "person-model.replay" }).items;
	try {
		await h.queue.tick();
		const caller = await signal.promise;
		expect(jobs().filter(({ state }) => state === "running")).toHaveLength(1);
		await permits(false);
		expect(jobs().filter(({ state }) => state === "cancelled")).toHaveLength(
			27,
		);
		expect(
			jobs().filter(({ state }) => state === "cancel_requested"),
		).toHaveLength(1);
		h.replays.flushCancellations();
		expect(caller.aborted).toBe(true);
		await permits(true);
		finish.resolve();
		await h.drain();
		expect(jobs().filter(({ state }) => state === "cancelled")).toHaveLength(
			28,
		);
		const turns = h.store.read((db) =>
			evaluationOf(db, modelId)!.trials.flatMap(({ replayId }) =>
				replayTurns(db, replayId),
			),
		);
		expect(turns).toHaveLength(28);
		expect(
			turns.every(
				({ state, answer_json }) =>
					state === "cancelled" && answer_json === null,
			),
		).toBe(true);
		expect(evaluation()).toMatchObject({
			failed: true,
			canScore: false,
			trials: [],
			result: null,
		});
	} finally {
		finish.resolve();
	}
});
