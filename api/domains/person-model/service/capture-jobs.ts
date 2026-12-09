import type { Database } from "bun:sqlite";
import { z } from "zod";
import { getLogger } from "../../../infrastructure/logger";
import type { QueueService } from "../../queue";
import {
	decisionTree,
	interviewOutputSchema,
	interviewUpdate,
	type Draft,
	type Evidence,
	type InterviewUpdate,
	type MessageRef,
	type QuestionCandidate,
} from "../contracts";
import {
	captureById,
	contextOf,
	draftOf,
	inputOf,
	modelById,
	replyOf,
	saveModel,
	topicsOf,
	updateCapture,
	type Capture,
	type Model,
} from "../repository";
import { evaluationOf } from "../repository/evaluations";
import { closeConflict, recordConflict } from "../repository/conflicts";
import {
	classifyControlFailure,
	infer,
	type PersonModelInference,
} from "./inference";
import type { ModelDeps } from "./models";
import {
	citedRange,
	currentSource,
	evidencePassages,
	owned,
	readDraft,
} from "./sources";
import { assertTrees } from "./tree";

export const captureJobKind = "person-model.capture";
const log = getLogger("person-model");
const refusalCodes = new Set([
	"person_model_invalid_evidence",
	"person_model_invalid_context_ref",
	"person_model_missing_question_evidence",
	"person_model_invalid_conflict",
]);
const payload = z.strictObject({ id: z.string().min(1).max(80) });
const extractionExample: InterviewUpdate = {
	evidence: [
		{ id: "sample_1", kind: "attention", passageId: "p1", contextIds: [] },
	],
	trees: [
		{
			id: "handover",
			topic: "納品の連絡",
			scene: "納品日が変わる",
			root: "downstream",
			nodes: [
				{
					id: "downstream",
					kind: "condition",
					focus: "後続作業",
					condition: "相手が納品を待っている",
					yes: "notice",
					no: null,
					unknown: null,
					ask: null,
					evidenceIds: ["sample_1"],
				},
				{
					id: "notice",
					kind: "answer",
					focus: "相手の段取り",
					response: "先に一報します。",
					reason: null,
					evidenceIds: ["sample_1"],
				},
			],
		},
	],
	questions: [
		{
			id: "if_no_wait",
			topic: "納品の連絡",
			condition: "待っている人がいない",
			difference: "一報する時点",
			opportunity: "納品日が変わる話",
			question: "相手が待っていなければ、いつ伝えますか？",
			evidenceIds: ["sample_1"],
			targetBranch: { treeId: "handover", nodeId: "downstream", branch: "no" },
		},
	],
	resolved: [],
	deferred: [],
	deferredTopics: [],
	conflicts: [],
};
const updateExample: InterviewUpdate = {
	...extractionExample,
	evidence: [
		{ id: "sample_2", kind: "attention", passageId: "p1", contextIds: [] },
	],
	trees: [],
	treePatches: [
		{
			id: "existing_tree",
			nodes: [
				{
					id: "existing_condition",
					no: "later_notice",
					ask: "納品をお待ちの方はいますか？",
					evidenceIds: ["existing_evidence", "sample_2"],
				},
				{
					id: "later_notice",
					kind: "answer",
					focus: "案内",
					response: "納品日を確定してから知らせます。",
					reason: null,
					evidenceIds: ["sample_2"],
				},
			],
		},
	],
	questions: [],
	resolved: [{ id: "asked_question", evidenceIds: ["sample_2"] }],
};
const extractionRules = [
	"OUTPUT_FORMAT は書式の例です。input.text は本人の発言、premises はその意味を読む前提です。話題を続ける合図、質問の依頼、前提のない相づちだけなら、evidence、trees、treePatches、questions、resolved、conflicts を空にします。",
	"evidence の passageId は passages から一つ選びます。evidence.id は input.id の先頭8文字と下線・連番で作ります。意味が前提に依存するときはその premises の id を contextIds に入れます。",
	"本人が語った経験、自分から示した着眼点、仮定への回答、実際の表現を区別します。本人が条件と対応を自分から述べた発言は attention、届いた仮定の質問に答えた発言は conditional です。",
	"木と問いの topic は topics から選びます。木を適用する場面を scene に、その場面で対応を変える具体的な事実を condition に書き、本人が述べた対応を枝につなぎます。根を root に指定し、各節には一つの経路で届くようにします。根拠が揃った枝だけにつなぎ先を置き、まだ分からない枝は null にします。木・節・問いの根拠は evidence.id を参照します。",
	"まだ分からない条件を確かめる問いを questions に出します。未確定の枝を確かめる問いには targetBranch に木と条件節の ID、確かめる枝を指定します。本人の確認の聞き方は ask に出典付きで残し、避けたい観点は deferredTopics に入れます。該当がなければ空配列です。",
].join("\n");
const questionRules =
	"currentQuestion は直前に届いた問いの ID です。自発的な発言でも、既存の問いに答えていれば、問いの id と今回の出典を resolved に返します。同じ目的の候補は持ち越し、本人が避けた問いは deferred に入れます。";
const updateRules = [
	"currentQuestion は本人に届いた直前の問いの ID です。本人の input.text と照合し、対応や着眼を表した文を passages から選びます。evidence.id は input.id の先頭8文字と下線・連番、passageId は選んだ文の ID です。届いた仮定への答えは conditional とし、根拠になる premises の ID を contextIds に入れます。",
	"currentQuestionBranch は届いた問いが確かめた条件節と枝です。今回の対応がその枝に当てはまれば、対応と出典を treePatches に返します。既存の条件節は ID と変わる項目を書き、新しい行き先は全項目を書きます。本人が先に確かめると述べた情報は、出典付きで ask に置きます。",
	"treePatches の nodes では一つの節IDを一度だけ使います。同じ条件節への枝の追加、ask の更新、出典の追加は一つの要素にまとめます。変えない枝の項目は省略します。",
	"問いに答えて枝を更新した場合は、対応を支えた今回の出典を付けて問いを resolved に返します。既存の枝で説明できる答えも、今回の出典で同じように問いを解決できます。自発的な発言から答えが得られた場合も照合します。",
	"木の新設や置換は trees に観点、scene、root、全節を返します。新しい疑問は questions に出し、未確定の枝を確かめる問いには targetBranch を添えます。本人が避ける問いと観点は deferred と deferredTopics に入れます。合図、質問依頼、前提のない相づちだけなら採録の配列は空です。",
	"以前と同じ条件で両立しない対応が出たときだけ、元の枝を保ち、conflicts に木・節、新旧の出典、確認する問いを返します。固定方式の questionId は null にできます。OUTPUT_FORMAT は書式例です。使わない配列は空にします。",
].join("\n");

type CaptureDeps = ModelDeps & {
	inference: PersonModelInference;
	queue: QueueService;
};

export function enqueueCapture(
	queue: QueueService,
	db: Database,
	row: Capture,
	revision: number,
) {
	return queue.enqueueInTransaction(db, {
		scope: "person-model",
		kind: captureJobKind,
		dedupeKey: `capture:${row.id}:${revision}`,
		payload: { id: row.id },
		subjectRef: row.model_id,
		lane: "background",
		resourceKey: "inference.aux",
		concurrencyKey: `person-model:${row.model_id}`,
		maxAttempts: 2,
		deadlineAtMs: row.deadline,
	}).job.id;
}

function currentCapture(
	deps: CaptureDeps,
	db: Database,
	id: string,
	jobId: string,
) {
	const capture = captureById(db, id);
	if (capture?.status !== "queued" || capture.job_id !== jobId) return null;
	const model = modelById(db, capture.model_id);
	if (
		!owned(model, deps.owner) ||
		!model.capture_since ||
		model.capture_generation !== capture.generation
	)
		return null;
	const input = currentSource(deps, db, model, inputOf(capture));
	const reply = currentSource(deps, db, model, replyOf(capture));
	if (!input || !reply) return null;
	const context = contextOf(capture).flatMap((ref) => {
		const source = currentSource(deps, db, model, ref);
		return source ? [source] : [];
	});
	if (context.length !== contextOf(capture).length) return null;
	return {
		capture,
		model,
		input,
		reply,
		context,
		offered: evidencePassages(input.text),
	};
}

type CurrentCapture = NonNullable<ReturnType<typeof currentCapture>>;
const premiseRef = (index: number) => `c${index + 1}`;

function proof(
	current: CurrentCapture,
	extracted: InterviewUpdate["evidence"][number],
	questionEvidence: MessageRef | undefined,
): Evidence {
	const { input, context, capture } = current;
	const range = citedRange(input.text, current.offered, extracted);
	if (!range) throw new Error("person_model_invalid_evidence");
	const proofs = new Map<string, MessageRef>();
	for (const id of extracted.contextIds) {
		const source = context.find(
			(entry, index) => entry.id === id || premiseRef(index) === id,
		);
		if (!source) throw new Error("person_model_invalid_context_ref");
		const { id: sourceId, revision, conversationId, role } = source;
		proofs.set(sourceId, { id: sourceId, revision, conversationId, role });
	}
	if (questionEvidence) proofs.set(questionEvidence.id, questionEvidence);
	if (
		extracted.kind === "conditional" &&
		![...proofs.values()].some(({ role }) => role === "assistant")
	)
		throw new Error("person_model_missing_question_evidence");
	return {
		id: extracted.id,
		origin: "interview",
		kind:
			extracted.kind === "attention" && questionEvidence
				? "conditional"
				: extracted.kind,
		generation: capture.generation,
		passage: {
			id: input.id,
			revision: input.revision,
			conversationId: input.conversationId,
			role: "user",
			start: range.start,
			end: range.end,
		},
		context: [...proofs.values()],
	};
}

function targetedCondition(
	trees: Draft["trees"],
	topic: string,
	target: NonNullable<QuestionCandidate["targetBranch"]>,
) {
	const tree = trees.find(
		(entry) => entry.id === target.treeId && entry.topic === topic,
	);
	const node = tree?.nodes.find((entry) => entry.id === target.nodeId);
	return tree && node?.kind === "condition" ? { tree, node } : undefined;
}

function applyQuestions(
	draft: Draft,
	proposed: InterviewUpdate,
	topics: Set<string>,
	sources: Set<string>,
	fresh: Set<string>,
	answer: MessageRef,
) {
	let rejected = 0;
	const resolved = new Set<string>();
	const resolutions = new Map(
		proposed.resolved.map(({ id, evidenceIds }) => [id, evidenceIds]),
	);
	for (const topic of proposed.deferredTopics) {
		if (!topics.has(topic)) {
			rejected++;
			continue;
		}
		if (!draft.deferredTopics.includes(topic)) draft.deferredTopics.push(topic);
	}
	for (const question of draft.questions) {
		if (question.status === "resolved") continue;
		if (
			proposed.deferred.includes(question.id) ||
			draft.deferredTopics.includes(question.topic)
		)
			question.status = "deferred";
		const cited = resolutions.get(question.id);
		if (cited && ["ready", "waiting"].includes(question.status)) {
			if (
				!cited.some((id) => fresh.has(id)) ||
				cited.some((id) => !sources.has(id))
			) {
				rejected++;
				continue;
			}
			question.status = "resolved";
			question.answer = answer;
			question.answerEvidenceIds = cited;
			resolved.add(question.id);
		}
	}
	const known = new Set(draft.questions.map(({ id }) => id));
	const purposes = new Set(
		draft.questions.map(({ topic, condition }) =>
			JSON.stringify([topic, condition]),
		),
	);
	for (const question of proposed.questions) {
		if (
			!topics.has(question.topic) ||
			question.evidenceIds.some((id) => !sources.has(id))
		) {
			rejected++;
			continue;
		}
		const purpose = JSON.stringify([question.topic, question.condition]);
		if (
			known.has(question.id) ||
			purposes.has(purpose) ||
			draft.deferredTopics.includes(question.topic)
		)
			continue;
		const { targetBranch, ...candidate } = question;
		const target =
			targetBranch &&
			targetedCondition(draft.trees, question.topic, targetBranch);
		draft.questions.push({
			...candidate,
			status: "ready",
			...(target &&
			targetBranch &&
			target.node[targetBranch.branch] === null &&
			target.node.evidenceIds.every((id) => sources.has(id))
				? {
						targetBranch: {
							...targetBranch,
							scene: target.tree.scene,
							condition: target.node.condition,
						},
					}
				: {}),
		});
		known.add(question.id);
		purposes.add(purpose);
	}
	return { rejected, resolved };
}

function duplicateIds(entries: readonly { id: string }[]) {
	const seen = new Set<string>();
	const duplicates = new Set<string>();
	for (const { id } of entries) {
		if (seen.has(id)) duplicates.add(id);
		seen.add(id);
	}
	return duplicates;
}

function backedTrees(
	proposed: Pick<InterviewUpdate, "trees" | "treePatches">,
	current: Draft["trees"],
	topics: Set<string>,
	evidence: Set<string>,
) {
	const patches = proposed.treePatches ?? [];
	const duplicates = duplicateIds([...proposed.trees, ...patches]);
	const existing = new Map(current.map((tree) => [tree.id, tree]));
	const updates = [...proposed.trees];
	for (const patch of patches) {
		const prior = existing.get(patch.id);
		if (!prior || duplicateIds(patch.nodes).size) continue;
		const nodes = new Map(prior.nodes.map((node) => [node.id, node]));
		let valid = true;
		for (const node of patch.nodes) {
			if ("kind" in node) {
				nodes.set(node.id, node);
				continue;
			}
			const original = nodes.get(node.id);
			if (original?.kind !== "condition") {
				valid = false;
				break;
			}
			nodes.set(node.id, { ...original, ...node });
		}
		if (!valid) continue;
		updates.push({ ...prior, nodes: [...nodes.values()] });
	}
	return updates.flatMap((update) => {
		if (duplicates.has(update.id) || duplicateIds(update.nodes).size) return [];
		const parsed = decisionTree.safeParse(update);
		if (!parsed.success || !topics.has(parsed.data.topic)) return [];
		try {
			assertTrees([parsed.data], evidence);
			return [parsed.data];
		} catch {
			return [];
		}
	});
}

function mergeUpdate(
	deps: CaptureDeps,
	db: Database,
	current: CurrentCapture,
	proposed: InterviewUpdate,
) {
	const { model, capture } = current;
	const stored = draftOf(model);
	const draft = readDraft(deps, db, model);
	const available = new Set(draft.evidence.map(({ id }) => id));
	const reserved = new Set(stored.evidence.map(({ id }) => id));
	const question = stored.questions.find(
		({ id }) => id === capture.question_id,
	)?.delivery;
	const questionEvidence =
		question && current.context.find(({ id }) => id === question.id);
	const reasons: string[] = [];
	const duplicateEvidence = duplicateIds(proposed.evidence);
	const additions = proposed.evidence.flatMap((entry) => {
		if (reserved.has(entry.id) || duplicateEvidence.has(entry.id)) {
			available.delete(entry.id);
			reasons.push("person_model_duplicate_evidence");
			return [];
		}
		try {
			const record = proof(current, entry, questionEvidence);
			available.add(entry.id);
			return [record];
		} catch (error) {
			if (!(error instanceof Error) || !refusalCodes.has(error.message))
				throw error;
			reasons.push(error.message);
			return [];
		}
	});
	const topics = new Set(topicsOf(model));
	const admissible = new Set(
		[...topics].filter((topic) => !stored.deferredTopics.includes(topic)),
	);
	const trees = backedTrees(proposed, draft.trees, admissible, available);
	const replacement = new Map(trees.map((tree) => [tree.id, tree]));
	for (const tree of stored.trees) {
		if (!replacement.has(tree.id)) replacement.set(tree.id, tree);
	}
	stored.trees = [...replacement.values()];
	stored.evidence.push(...additions);
	const visibleQuestions = new Set(draft.questions.map(({ id }) => id));
	stored.questions = stored.questions.filter(({ id }) =>
		visibleQuestions.has(id),
	);
	const evaluation = evaluationOf(db, model.id);
	const fresh = new Set(additions.map(({ id }) => id));
	const questions = applyQuestions(
		stored,
		evaluation?.state === "collect" && evaluation.method === "fixed"
			? { ...proposed, questions: [] }
			: proposed,
		topics,
		available,
		fresh,
		inputOf(capture),
	);
	const conflicts = proposed.conflicts ?? [];
	for (const conflict of conflicts) {
		const { treeId, nodeId, evidenceIds, questionId } = conflict;
		const before = draft.trees
			.find(({ id }) => id === treeId)
			?.nodes.find(({ id }) => id === nodeId);
		const after = stored.trees
			.find(({ id }) => id === treeId)
			?.nodes.find(({ id }) => id === nodeId);
		if (
			!before ||
			JSON.stringify(before) !== JSON.stringify(after) ||
			!evidenceIds.some((id) => fresh.has(id)) ||
			!evidenceIds.some((id) => before.evidenceIds.includes(id)) ||
			evidenceIds.some((id) => !available.has(id)) ||
			(questionId &&
				!stored.questions.some(
					(row) =>
						row.id === questionId && ["ready", "waiting"].includes(row.status),
				))
		)
			throw new Error("person_model_invalid_conflict");
	}
	const resolved = draft.conflicts.filter(
		({ treeId, nodeId, questionId }) =>
			questionId &&
			questions.resolved.has(questionId) &&
			trees.some(
				(tree) =>
					tree.id === treeId &&
					tree.nodes.some(
						(node) =>
							node.id === nodeId &&
							node.evidenceIds.some((id) => fresh.has(id)),
					),
			),
	);
	return {
		stored,
		conflicts,
		resolved,
		rejectedQuestions: questions.rejected,
		rejectedTrees:
			proposed.trees.length +
			(proposed.treePatches?.length ?? 0) -
			trees.length,
		rejectedEvidence: reasons,
	};
}

function finish(db: Database, capture: Capture, status: Capture["status"]) {
	updateCapture(db, { ...capture, status });
}

function requestData(deps: CaptureDeps, db: Database, current: CurrentCapture) {
	const { model, capture, input, context } = current;
	const draft = readDraft(deps, db, model);
	const question = draft.questions.find(
		({ id, status }) => id === capture.question_id && status === "waiting",
	);
	const branch = question?.targetBranch;
	const target =
		question &&
		branch &&
		targetedCondition(draft.trees, question.topic, branch);
	const currentQuestionBranch =
		branch &&
		target &&
		target.tree.scene === branch.scene &&
		target.node.condition === branch.condition
			? { treeId: branch.treeId, nodeId: branch.nodeId, branch: branch.branch }
			: null;
	return {
		topics: topicsOf(model),
		currentQuestion: capture.question_id,
		currentQuestionBranch,
		input: { id: input.id, text: input.text },
		passages: current.offered.map(({ id, text }) => ({ id, text })),
		premises: context.map(({ role, text }, index) => ({
			id: premiseRef(index),
			role,
			text,
		})),
		trees: draft.trees,
		evidence: draft.evidence,
		questions: draft.questions,
		conflicts: draft.conflicts,
		interviewMethod: evaluationOf(db, model.id)?.method ?? "adaptive",
		deferredTopics: draft.deferredTopics,
	};
}

export function registerCaptureJobs(deps: CaptureDeps) {
	const { queue, inference } = deps;
	queue.registerHandler({
		kind: captureJobKind,
		schema: payload,
		payloadVersions: [1],
		recovery: "replay_safe",
		classify: classifyControlFailure,
		prepareInTransaction(db, claim) {
			const current = currentCapture(deps, db, claim.payload.id, claim.jobId);
			if (!current) {
				const stale = captureById(db, claim.payload.id);
				if (stale?.status === "queued" && stale.job_id === claim.jobId)
					finish(db, stale, "stale");
				return { status: "stale", reason: "person_model_capture_stale" };
			}
			const { capture, model, input, reply, context } = current;
			const requestId = inference.captureBackgroundControlInTransaction?.(db, {
				taskId: `person-model:${capture.id}`,
				decisionId: `${claim.jobId}.${claim.attempt}`,
				authorityEpoch: capture.generation,
				executionGeneration: claim.generation,
				deadline: capture.deadline,
				taskDeadline: capture.deadline,
				maxOutputTokens: 2400,
				route: "conversation",
				structuredOutput: true,
			});
			if (!requestId) {
				finish(db, capture, "failed");
				return {
					status: "stale",
					reason: "person_model_inference_unavailable",
				};
			}
			const data = requestData(deps, db, current);
			return {
				status: "ready",
				input: {
					requestId,
					revision: model.draft_revision,
					data,
					messageIds: [
						...new Set([
							input.id,
							reply.id,
							...context.map(({ id }) => id),
							...data.evidence.flatMap((record) =>
								record.origin === "interview"
									? [record.passage.id, ...record.context.map(({ id }) => id)]
									: [],
							),
						]),
					],
				},
			};
		},
		execute: (input, { signal }) => {
			const { data } = input;
			const revising = data.trees.length > 0;
			const premise = data.currentQuestion
				? data.premises.find(({ role }) => role === "assistant")
				: undefined;
			return infer<InterviewUpdate>({
				...input,
				data: {
					...data,
					evidence: data.evidence.map(({ id, kind }) => ({ id, kind })),
					questions: data.questions.map(
						({
							id,
							topic,
							condition,
							difference,
							opportunity,
							question,
							evidenceIds,
							status,
						}) => ({
							id,
							topic,
							condition,
							difference,
							opportunity,
							question,
							evidenceIds,
							status,
						}),
					),
				},
				inference,
				signal,
				background: true,
				profile: "同意済みの会話から、本人の判断の境目を根拠付きで見つける。",
				rules: revising
					? updateRules
					: data.questions.length
						? extractionRules + "\n" + questionRules
						: extractionRules,
				schema: interviewUpdate,
				outputSchema: interviewOutputSchema(data),
				example: revising
					? {
							...updateExample,
							evidence: updateExample.evidence.map((record) =>
								premise
									? { ...record, kind: "conditional", contextIds: [premise.id] }
									: record,
							),
						}
					: extractionExample,
			});
		},
		settleInTransaction(db, claim, prepared, outcome) {
			const row = captureById(db, claim.payload.id);
			if (row?.status !== "queued" || row.job_id !== claim.jobId)
				return "stale";
			if (outcome.type === "retry") return "applied";
			const current = currentCapture(deps, db, row.id, claim.jobId);
			if (!current) {
				finish(db, row, "stale");
				return "applied";
			}
			if (!prepared || outcome.type !== "success" || !outcome.result.output) {
				if (outcome.type === "success")
					log.warn("person_model.capture_rejected", {
						runId: row.id,
						jobId: claim.jobId,
						reason: "person_model_invalid_output",
					});
				finish(db, row, "failed");
				return "applied";
			}
			const { model } = current;
			if (
				prepared.revision !== model.draft_revision ||
				JSON.stringify(prepared.data) !==
					JSON.stringify(requestData(deps, db, current))
			) {
				const changed =
					model.draft_revision !== prepared.revision
						? model.draft_revision
						: model.draft_revision + 1;
				const jobId = enqueueCapture(queue, db, row, changed);
				if (jobId !== claim.jobId) updateCapture(db, { ...row, job_id: jobId });
				else finish(db, row, "stale");
				return "applied";
			}
			let update: ReturnType<typeof mergeUpdate>;
			try {
				update = mergeUpdate(deps, db, current, outcome.result.output);
			} catch (error) {
				const reason =
					error instanceof Error && refusalCodes.has(error.message)
						? error.message
						: "person_model_invalid_update";
				log.warn("person_model.capture_rejected", {
					runId: row.id,
					jobId: claim.jobId,
					reason,
				});
				finish(db, row, "failed");
				return "applied";
			}
			if (!inference.acceptInTransaction?.(db, outcome.result.receipt)) {
				finish(db, row, "stale");
				return "applied";
			}
			if (update.rejectedQuestions)
				log.warn("person_model.questions_rejected", {
					runId: row.id,
					jobId: claim.jobId,
					count: update.rejectedQuestions,
				});
			if (update.rejectedTrees)
				log.warn("person_model.trees_rejected", {
					runId: row.id,
					jobId: claim.jobId,
					count: update.rejectedTrees,
				});
			if (update.rejectedEvidence.length)
				log.warn("person_model.evidence_rejected", {
					runId: row.id,
					jobId: claim.jobId,
					count: update.rejectedEvidence.length,
					reason: [...new Set(update.rejectedEvidence)].join(","),
				});
			for (const { treeId, nodeId } of update.resolved)
				closeConflict(db, model.id, treeId, nodeId);
			for (const conflict of update.conflicts)
				recordConflict(db, {
					...conflict,
					modelId: model.id,
					draftRevision: model.draft_revision,
				});
			saveModel(db, nextDraft(model, update.stored, deps.now()));
			finish(db, row, "applied");
			return "applied";
		},
		cancelInTransaction(db, { payload: job, jobId }) {
			const row = captureById(db, job.id);
			if (row?.status === "queued" && row.job_id === jobId)
				finish(db, row, "stale");
		},
	});
}

function nextDraft(model: Model, draft: Draft, now: string) {
	return {
		...model,
		draft_json: JSON.stringify(draft),
		updated_at: now,
		revision: model.revision + 1,
		draft_revision: model.draft_revision + 1,
	};
}
