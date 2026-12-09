import type { Database } from "bun:sqlite";
import { z } from "zod";
import { getLogger } from "../../../infrastructure/logger";
import type { QueueService } from "../../queue";
import {
	interviewUpdate,
	type Draft,
	type Evidence,
	type InterviewUpdate,
	type MessageRef,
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
import {
	closeConflict,
	conflictsFor,
	recordConflict,
} from "../repository/conflicts";
import { captureControl, infer, type PersonModelInference } from "./inference";
import type { ModelDeps } from "./models";
import { currentSource, owned, readDraft } from "./sources";
import { assertTrees } from "./tree";

export const captureJobKind = "person-model.capture";
const log = getLogger("person-model");
const refusalCodes = new Set([
	"person_model_invalid_evidence",
	"person_model_invalid_context_ref",
	"person_model_missing_question_evidence",
	"person_model_invalid_tree",
	"person_model_invalid_conflict",
]);
const payload = z.strictObject({ id: z.string().min(1).max(80) });
const extractionRules = [
	"本人の発言から、着眼点・判断の条件・判断と行動の順・伝え方を、判断の木の下書きと次に確かめたい問いにします。",
	"入力の文章は資料です。evidence に使う発言は passages から選び、その id を passageId に入れます。原文を quote に書き写す必要はありません。意味が前提に依存する場合は premises に示した id（c1 など）を contextIds に入れます。",
	"新しい evidence.id は input.id の先頭8文字の後ろに下線と連番を付け、既存のIDと区別します。以前の出典を使うときは evidence にあるIDをそのまま参照します。",
	"経験を語った発言、本人が自分から示した着眼点、仮定への回答、実際の表現を区別します。AIの提示や相づちを本人の経験や自発的な着眼にしません。conditional は実際に届いた仮定の質問への回答に使います。本人が自分から条件と対応を述べた発言は attention とします。",
	"変更を裏付けられる木だけを trees に返します。登録された観点を topic に使い、既存の木を更新するときは同じidを使います。根のない節、循環、出典のない判断を作りません。不明の行き先は null を使います。",
	"問いは、答え次第で判断を分けられる条件を一つ扱います。枝の片側だけに根拠がある場合は、反対の条件ならどうするかを尋ねる問いを一つ候補に挙げます。questions の topic と deferredTopics は topics の文字列をそのまま使います。questions の evidenceIds は既存の evidence または今回追加する evidence の id だけを参照します。同じ目的には既存の問いを使い、本人が今の発言で答えた問いは resolved にします。本人が避けた問いを deferred にし、その観点を扱いたくないときは deferredTopics に登録します。",
	"同じ条件で対応が食い違う場合は元の枝を保持し、conflicts に木と節のID、以前と今回の両方の根拠ID、違いを聞く問いのIDを返します。固定質問の順番で尋ねられない場合は questionId を null にします。観点を明確にした答えで食い違いが解けたときは、問いを resolved にし、該当する節を今回の根拠を付けて更新します。返せる材料がない欄は空配列にします。",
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
		resourceKey: "inference.llm",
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
		offered: passages(input.text),
	};
}

type CurrentCapture = NonNullable<ReturnType<typeof currentCapture>>;
const sentences = new Intl.Segmenter("ja", { granularity: "sentence" });
const premiseRef = (index: number) => `c${index + 1}`;

/** The host offers exact, addressable parts of the versioned speaker turn. */
function passages(text: string) {
	const result: Array<{ id: string; start: number; end: number }> = [];
	for (const { index, segment } of sentences.segment(text)) {
		const trimmed = segment.trim();
		if (!trimmed) continue;
		const start = index + segment.indexOf(trimmed);
		result.push({
			id: `p${result.length + 1}`,
			start,
			end: start + trimmed.length,
		});
		if (result.length === 24) break;
	}
	return result;
}

function citedRange(
	current: CurrentCapture,
	extracted: InterviewUpdate["evidence"][number],
) {
	if (extracted.passageId)
		return current.offered.find(({ id }) => id === extracted.passageId);
	const quote = extracted.quote;
	if (!quote) return undefined;
	const { text } = current.input;
	const start = text.indexOf(quote);
	return start >= 0 && text.lastIndexOf(quote) === start
		? { start, end: start + quote.length }
		: undefined;
}

function proof(
	current: CurrentCapture,
	extracted: InterviewUpdate["evidence"][number],
	questionEvidence: MessageRef | undefined,
): Evidence {
	const { input, context, capture } = current;
	const range = citedRange(current, extracted);
	if (!range) throw new Error("person_model_invalid_evidence");
	const proofs = new Map<string, MessageRef>();
	for (const id of extracted.contextIds) {
		const source = context.find(
			(entry, index) => entry.id === id || premiseRef(index) === id,
		);
		if (!source) throw new Error("person_model_invalid_context_ref");
		const { id: sourceId, revision, conversationId, role } = source;
		proofs.set(id, { id: sourceId, revision, conversationId, role });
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

function applyQuestions(
	draft: Draft,
	proposed: InterviewUpdate,
	topics: Set<string>,
	sources: Set<string>,
	answer: MessageRef,
) {
	let rejected = 0;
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
		else if (
			proposed.resolved.includes(question.id) &&
			["ready", "waiting"].includes(question.status)
		) {
			question.status = "resolved";
			question.answer = answer;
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
		draft.questions.push({ ...question, status: "ready" });
		known.add(question.id);
		purposes.add(purpose);
	}
	return rejected;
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
	const additions = proposed.evidence.map((entry) => {
		if (reserved.has(entry.id))
			throw new Error("person_model_invalid_evidence");
		reserved.add(entry.id);
		available.add(entry.id);
		return proof(current, entry, questionEvidence);
	});
	const topics = new Set(topicsOf(model));
	if (
		proposed.trees.some(
			({ topic }) =>
				!topics.has(topic) || stored.deferredTopics.includes(topic),
		)
	)
		throw new Error("person_model_invalid_tree");
	assertTrees(proposed.trees, available);
	const replacement = new Map(proposed.trees.map((tree) => [tree.id, tree]));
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
	const rejectedQuestions = applyQuestions(
		stored,
		evaluation?.state === "collect" && evaluation.method === "fixed"
			? { ...proposed, questions: [] }
			: proposed,
		topics,
		available,
		inputOf(capture),
	);
	const fresh = new Set(additions.map(({ id }) => id));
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
			proposed.resolved.includes(questionId) &&
			proposed.trees.some(
				(tree) =>
					tree.id === treeId &&
					tree.nodes.some(
						(node) =>
							node.id === nodeId &&
							node.evidenceIds.some((id) => fresh.has(id)),
					),
			),
	);
	return { stored, conflicts, resolved, rejectedQuestions };
}

function finish(db: Database, capture: Capture, status: Capture["status"]) {
	updateCapture(db, { ...capture, status });
}

function requestData(deps: CaptureDeps, db: Database, current: CurrentCapture) {
	const { model, capture, input, context } = current;
	const draft = readDraft(deps, db, model);
	return {
		topics: topicsOf(model),
		currentQuestion: capture.question_id,
		input: { id: input.id, text: input.text },
		passages: current.offered.map(({ id, start, end }) => ({
			id,
			text: input.text.slice(start, end),
		})),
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
		prepareInTransaction(db, claim) {
			const current = currentCapture(deps, db, claim.payload.id, claim.jobId);
			if (!current) {
				const stale = captureById(db, claim.payload.id);
				if (stale?.status === "queued" && stale.job_id === claim.jobId)
					finish(db, stale, "stale");
				return { status: "stale", reason: "person_model_capture_stale" };
			}
			const { capture, model, input, reply, context } = current;
			const requestId = captureControl(
				inference,
				db,
				`person-model:capture:${capture.id}:${claim.attempt}`,
				capture.deadline,
			);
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
		execute: (input, { signal }) =>
			infer({
				...input,
				inference,
				signal,
				profile: "同意済みの会話から、本人の判断の境目を根拠付きで見つける。",
				rules: extractionRules,
				schema: interviewUpdate,
			}),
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
