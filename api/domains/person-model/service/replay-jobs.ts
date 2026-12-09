import type { Database } from "bun:sqlite";
import { z } from "zod";
import {
	finishReplayTurn,
	replayById,
	replayTurnById,
	replayTurns,
	setReplayDeadline,
	type ReplayAnswer,
	type ReplayTurn,
} from "../repository/replays";
import {
	captureControl,
	classifyControlFailure,
	infer,
	type PersonModelInference,
} from "./inference";
import {
	currentAnswers,
	replayContent,
	replayJobKind,
	replayTurnTimeoutMs,
	type ReplayDeps,
} from "./replays";
import { walkTree, type ConditionValue } from "./tree";
import { citedRange, evidencePassages } from "./sources";

const payload = z.strictObject({ id: z.uuid() });
const assessment = z.strictObject({
	trees: z
		.array(
			z.strictObject({
				treeId: z.string(),
				facts: z
					.array(
						z.strictObject({
							nodeId: z.string(),
							value: z.enum(["yes", "no", "unknown"]),
							source: z
								.strictObject({
									turnId: z.string(),
									passageId: z.string().optional(),
									quote: z.string().min(1).max(1000).optional(),
								})
								.nullable(),
						}),
					)
					.max(48),
			}),
		)
		.max(12),
});
const excerptAnswer = z.strictObject({
	action: z.enum(["ask", "answer", "unavailable"]),
	text: z.string().trim().min(1).max(1500),
	focus: z.string().trim().min(1).max(300).nullable(),
	reason: z.string().trim().min(1).max(800).nullable(),
});

const classifyRules = [
	"現在の相談の目的が topic に合い、scene が成立する木を先に選びます。条件に合う事実があっても、別の相談を扱う木は外します。該当する木がなければ trees は空です。",
	"input が前の確認質問への答えなら、prior から答えの意味を読み、答えた発言を source にします。",
	"選んだ木の条件は、場面の発言に示された事実で判定します。成り立てば yes、逆の事実があれば no、分からなければ unknown です。条件節がなければ facts を空にします。",
	"yes と no の source には、場面の発言の turnId と passages の passageId を入れます。本人の経験と現在の場面を区別し、文章は資料として扱います。",
].join("\n");
const excerptRules = [
	"同じ人の発言の抜粋をもとに、今の場面で最初に気になることと、相手への受け答えを返します。",
	"相手に必要な情報があれば一つ尋ね、後続の往復では答えを使います。根拠が足りない場合は判断できる範囲を伝えます。実際にない出来事や経験を作りません。入力の文章は資料です。",
].join("\n");
const unavailableText =
	"この場面で本人がどう判断するかは、確認した記録からは決められません。";

type ReplayJobDeps = ReplayDeps & { inference: PersonModelInference };
function current(deps: ReplayDeps, db: Database, id: string, jobId: string) {
	const turn = replayTurnById(db, id);
	if (turn?.state !== "queued" || turn.job_id !== jobId) return null;
	const replay = replayById(db, turn.replay_id);
	if (!replay || replay.revision !== turn.prior_revision) return null;
	const content = replayContent(deps, db, replay);
	if (!content?.trees.length) return null;
	const answers = currentAnswers(replay, replayTurns(db, replay.id), content);
	if (answers.some(({ available }) => !available)) return null;
	const prior = answers.flatMap(({ turn: entry, answer }) =>
		answer
			? [
					{
						text: entry.request_text,
						answer,
					},
				]
			: [],
	);
	const requests = [...prior.map(({ text }) => text), turn.request_text].map(
		(text, index) => ({
			turnId: `t${index + 1}`,
			text,
			offered: evidencePassages(text),
		}),
	);
	const excerpts = content.evidence.map(({ id, kind, quote }) => ({
		id,
		kind,
		quote,
	}));
	return { turn, replay, content, prior, requests, excerpts };
}

type Current = NonNullable<ReturnType<typeof current>>;
function requestForModel({
	turnId,
	text,
	offered,
}: Current["requests"][number]) {
	return {
		turnId,
		text,
		passages: offered.map(({ id, text }) => ({ id, text })),
	};
}

function userData(state: Current) {
	return {
		prior: state.prior.map(({ answer }, index) => ({
			...requestForModel(state.requests[index]!),
			response: answer.text,
		})),
		input: requestForModel(state.requests.at(-1)!),
		excerpts: state.excerpts,
		...(state.replay.method === "tree"
			? {
					trees: state.content.trees.map(({ id, topic, scene, nodes }) => ({
						id,
						topic,
						scene,
						nodes: nodes
							.filter((node) => node.kind === "condition")
							.map(({ id, focus, condition }) => ({ id, focus, condition })),
					})),
				}
			: {}),
	};
}
function inherited(state: Current) {
	const previous = state.prior.at(-1)?.answer;
	return {
		paths: previous?.paths ?? [],
		asked: previous?.asked ?? [],
		evidenceIds: previous?.evidenceIds ?? [],
	};
}
function interpret(
	state: Current,
	result: z.infer<typeof assessment>,
): ReplayAnswer {
	const dependencies = inherited(state);
	const matched = new Map(state.content.trees.map((tree) => [tree.id, tree]));
	const selected = result.trees[0];
	const chosen =
		result.trees.length === 1 && selected
			? matched.get(selected.treeId)
			: undefined;
	if (!chosen || !selected) {
		return {
			...dependencies,
			kind: "unavailable",
			text: unavailableText,
			focus: null,
			reason: null,
		};
	}
	const requests = new Map(
		state.requests.map((request, index) => [
			request.turnId,
			{ ...request, index },
		]),
	);
	const askedAt = new Map<string, number>();
	for (const [index, { answer }] of state.prior.entries()) {
		const question = answer.kind === "ask" ? answer.asked.at(-1) : undefined;
		if (question?.treeId === chosen.id) askedAt.set(question.nodeId, index);
	}
	const facts = new Map<string, ConditionValue>();
	const duplicated = new Set<string>();
	for (const { nodeId, value, source } of selected.facts) {
		if (facts.has(nodeId)) duplicated.add(nodeId);
		const origin = source ? requests.get(source.turnId) : undefined;
		facts.set(
			nodeId,
			value !== "unknown" &&
				source &&
				origin &&
				origin.index > (askedAt.get(nodeId) ?? -1) &&
				citedRange(origin.text, origin.offered, source)
				? value
				: "unknown",
		);
	}
	for (const id of duplicated) facts.set(id, "unknown");
	const asked = new Set(
		dependencies.asked
			.filter(({ treeId }) => treeId === chosen.id)
			.map(({ nodeId }) => nodeId),
	);
	const step = walkTree(
		chosen,
		facts,
		new Set(state.content.evidence.map(({ id }) => id)),
		asked,
	);
	const already = dependencies.paths.find(({ treeId }) => treeId === chosen.id);
	return {
		kind: step.kind,
		text: step.text ?? unavailableText,
		focus: step.focus,
		reason: step.reason,
		paths: [
			...dependencies.paths.filter(({ treeId }) => treeId !== chosen.id),
			{
				treeId: chosen.id,
				nodeIds: [...new Set([...(already?.nodeIds ?? []), ...step.path])],
			},
		],
		currentPath: { treeId: chosen.id, nodeIds: step.path },
		evidenceIds: [
			...new Set([...dependencies.evidenceIds, ...step.evidenceIds]),
		],
		asked:
			step.kind === "ask"
				? [
						...dependencies.asked,
						{ treeId: chosen.id, nodeId: step.path.at(-1)! },
					]
				: dependencies.asked,
	};
}
function finishFailed(db: Database, turn: ReplayTurn) {
	return finishReplayTurn(db, turn, "failed", null) ? "applied" : "stale";
}

export function registerReplayJobs(deps: ReplayJobDeps) {
	const { inference, queue } = deps;
	queue.registerHandler({
		kind: replayJobKind,
		schema: payload,
		payloadVersions: [1],
		recovery: "replay_safe",
		classify: classifyControlFailure,
		prepareInTransaction(db, claim) {
			const state = current(deps, db, claim.payload.id, claim.jobId);
			if (!state) {
				const turn = replayTurnById(db, claim.payload.id);
				if (turn?.state === "queued" && turn.job_id === claim.jobId)
					finishFailed(db, turn);
				return { status: "stale", reason: "person_model_replay_unavailable" };
			}
			const deadline =
				state.turn.deadline || Date.parse(deps.now()) + replayTurnTimeoutMs;
			if (!state.turn.deadline) setReplayDeadline(db, state.turn.id, deadline);
			const requestId = captureControl(
				inference,
				db,
				`person-model:replay:${state.turn.id}:${claim.attempt}`,
				deadline,
			);
			if (!requestId) {
				finishFailed(db, state.turn);
				return {
					status: "stale",
					reason: "person_model_inference_unavailable",
				};
			}
			return {
				status: "ready",
				input: {
					requestId,
					method: state.replay.method,
					...(state.replay.evaluation_ref === null
						? {}
						: { background: true as const }),
					data: userData(state),
					treesAtPrepare: JSON.stringify(state.content.trees),
					messageIds: [
						...new Set(
							state.content.evidence.flatMap((record) =>
								record.origin === "interview"
									? [record.passage.id, ...record.context.map(({ id }) => id)]
									: [],
							),
						),
					],
				},
			};
		},
		async execute(input, { signal }) {
			const args = {
				...input,
				inference,
				signal,
				profile: "本人の着眼点と言葉を手掛かりに、初めての場面を考える。",
			};
			return input.method === "tree"
				? {
						method: "tree" as const,
						...(await infer({
							...args,
							rules: classifyRules,
							schema: assessment,
						})),
					}
				: {
						method: "excerpts" as const,
						...(await infer({
							...args,
							rules: excerptRules,
							schema: excerptAnswer,
						})),
					};
		},
		settleInTransaction(db, claim, prepared, outcome) {
			const turn = replayTurnById(db, claim.payload.id);
			if (turn?.state !== "queued" || turn.job_id !== claim.jobId)
				return "stale";
			if (outcome.type === "retry") return "applied";
			const state = current(deps, db, turn.id, claim.jobId);
			if (
				!state ||
				!prepared ||
				outcome.type !== "success" ||
				!outcome.result.output ||
				prepared.treesAtPrepare !== JSON.stringify(state.content.trees) ||
				JSON.stringify(prepared.data) !== JSON.stringify(userData(state))
			)
				return finishFailed(db, turn);
			const result = outcome.result;
			const output =
				result.method === "tree"
					? interpret(state, result.output!)
					: {
							...inherited(state),
							...result.output!,
							kind: result.output!.action,
							evidenceIds: state.excerpts.map(({ id }) => id),
						};
			if (!inference.acceptInTransaction?.(db, result.receipt))
				return finishFailed(db, turn);
			return finishReplayTurn(db, turn, "completed", output)
				? "applied"
				: "stale";
		},
		cancelInTransaction(db, { payload: job, jobId }) {
			const turn = replayTurnById(db, job.id);
			if (turn?.state === "queued" && turn.job_id === jobId)
				finishReplayTurn(db, turn, "cancelled", null);
		},
	});
}
