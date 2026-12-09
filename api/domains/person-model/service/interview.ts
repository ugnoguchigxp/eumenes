import type { Database } from "bun:sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import type {
	SessionTurnAddress,
	SessionTurnObserver,
	SessionWorkAdapter,
} from "../../tool-runtime";
import type { MessageRef } from "../contracts";
import {
	acceptedRoundCount,
	contextOf,
	deleteIntake,
	deleteWork,
	draftOf,
	holdWork,
	inputOf,
	insertCapture,
	insertIntake,
	insertWork,
	intakeByRun,
	modelById,
	recentCaptures,
	releaseWork,
	replyOf,
	saveModel,
	topicsOf,
	updateCapture,
	versionsFor,
	workById,
	workBySession,
	type Capture,
	type Model,
	type Work,
} from "../repository";
import { evaluationOf } from "../repository/evaluations";
import type { ModelDeps } from "./models";
import { currentSource, owned, readDraft, readModel } from "./sources";

type InterviewDeps = ModelDeps & {
	enqueueCapture(db: Database, capture: Capture, revision: number): string;
};

function inputRef(address: SessionTurnAddress): MessageRef {
	return {
		...address.input,
		conversationId: address.conversationId,
		role: "user",
	};
}

function subject(
	db: Database,
	deps: InterviewDeps,
	address: SessionTurnAddress,
) {
	const work = workById(db, address.workRef);
	const model = work?.model_id ? modelById(db, work.model_id) : null;
	if (
		!work ||
		work.session_id !== address.sessionId ||
		!owned(model, deps.owner) ||
		model.scope !== address.scopeKey ||
		model.principal !== address.principal ||
		!model.capture_since ||
		Date.parse(address.acceptedAt) < Date.parse(model.capture_since) ||
		!currentSource(deps, db, model, inputRef(address))
	)
		return null;
	const evaluation = evaluationOf(db, model.id);
	return !evaluation ||
		evaluation.state === "collect" ||
		evaluation.state === "complete"
		? { work, model, evaluation }
		: null;
}

function accepted(
	db: Database,
	deps: InterviewDeps,
	address: SessionTurnAddress,
) {
	const target = subject(db, deps, address);
	const intake = intakeByRun(db, address.runId);
	if (
		!target ||
		!intake ||
		target.work.busy_run_id !== address.runId ||
		intake.work_id !== address.workRef ||
		intake.model_id !== target.model.id ||
		intake.session_id !== address.sessionId ||
		intake.epoch !== address.epoch ||
		intake.generation !== target.model.capture_generation ||
		intake.conversation_id !== address.conversationId ||
		intake.input_id !== address.input.id ||
		intake.input_revision !== address.input.revision
	)
		return null;
	return { intake, ...target };
}

function interviewContext(
	deps: InterviewDeps,
	db: Database,
	model: Model,
	address: SessionTurnAddress,
) {
	const draft = readDraft(deps, db, model);
	const question = draft.questions.find(
		(row) =>
			row.status === "waiting" &&
			row.delivery?.conversationId === address.conversationId &&
			row.delivery.id === address.previousReplyId,
	);
	const previous = recentCaptures(db, model.id, 8).find((capture) => {
		const reply = replyOf(capture);
		return (
			reply.id === address.previousReplyId &&
			reply.conversationId === address.conversationId &&
			capture.generation >= model.evidence_floor
		);
	});
	const context = previous
		? [inputOf(previous), replyOf(previous)].filter((ref) =>
				currentSource(deps, db, model, ref),
			)
		: [];
	return { context, questionId: question?.id ?? null };
}

function interviewer(deps: InterviewDeps): SessionTurnObserver {
	const prompt = (db: Database, address: SessionTurnAddress) => {
		const target = accepted(db, deps, address);
		if (!target) return null;
		const { model, intake, evaluation } = target;
		const draft = readDraft(deps, db, model);
		const questions = draft.questions
			.filter(
				(question) =>
					question.status === "ready" &&
					!draft.deferredTopics.includes(question.topic),
			)
			.slice(
				0,
				evaluation?.state === "collect" && evaluation.method === "fixed"
					? 1
					: 8,
			);
		const evidence = new Set(
			questions.flatMap(({ evidenceIds }) => evidenceIds),
		);
		const messageIds = draft.evidence.flatMap((record) =>
			record.origin === "interview" && evidence.has(record.id)
				? [record.passage.id, ...record.context.map(({ id }) => id)]
				: [],
		);
		const data = {
			topics: topicsOf(model).filter(
				(topic) => !draft.deferredTopics.includes(topic),
			),
			questions: questions.map(
				({ id, topic, condition, difference, opportunity, question }) => ({
					id,
					topic,
					condition,
					difference,
					opportunity,
					question,
				}),
			),
			answerPending: intake.question_id !== null,
		};
		return {
			stamp: sha256Hex(
				JSON.stringify([model.capture_generation, data, messageIds]),
			),
			data,
			messageIds: [...new Set(messageIds)],
			proposalIds: questions.map(({ id }) => id),
		};
	};
	return {
		promptInTransaction: prompt,
		receivedInTransaction(db, address) {
			const target = subject(db, deps, address);
			if (!target) return;
			if (
				target.evaluation?.state === "collect" &&
				acceptedRoundCount(db, target.model.id, true) >= 12
			)
				return;
			const { context, questionId } = interviewContext(
				deps,
				db,
				target.model,
				address,
			);
			insertIntake(db, {
				run_id: address.runId,
				work_id: address.workRef,
				model_id: target.model.id,
				session_id: address.sessionId,
				epoch: address.epoch,
				generation: target.model.capture_generation,
				conversation_id: address.conversationId,
				input_id: address.input.id,
				input_revision: address.input.revision,
				question_id: questionId,
				context_json: JSON.stringify(context),
			});
			return { linkedPreviousReply: questionId !== null };
		},
		canReplyInTransaction(db, address, stamp, proposal) {
			const planned = prompt(db, address);
			if (!planned || planned.stamp !== stamp) return false;
			if (!proposal) return true;
			return planned.data.questions.some(({ id }) => id === proposal.id);
		},
		repliedInTransaction(db, address, reply) {
			const target = accepted(db, deps, address);
			if (!target) return;
			const { model, intake } = target;
			const answer: MessageRef = {
				id: reply.id,
				revision: reply.revision,
				conversationId: address.conversationId,
				role: "assistant",
			};
			if (!currentSource(deps, db, model, answer)) return;
			const row: Capture = {
				id: address.runId,
				model_id: model.id,
				generation: intake.generation,
				input_json: JSON.stringify(inputRef(address)),
				reply_json: JSON.stringify(answer),
				question_id: intake.question_id,
				context_json: JSON.stringify(contextOf(intake)),
				job_id: null,
				deadline: Date.parse(deps.now()) + 5 * 60_000,
				status: "queued",
			};
			if (!insertCapture(db, row)) return;
			if (reply.proposal) {
				const draft = draftOf(model);
				const question = draft.questions.find(
					({ id }) => id === reply.proposal!.id,
				);
				const start = reply.text.indexOf(reply.proposal.excerpt);
				if (question?.status !== "ready" || start < 0)
					throw new Error("person_model_question_stale");
				question.status = "waiting";
				question.delivery = {
					...answer,
					runId: address.runId,
					sessionId: address.sessionId,
					start,
					end: start + reply.proposal.excerpt.length,
				};
				model.draft_json = JSON.stringify(draft);
				model.draft_revision++;
				model.revision++;
				model.updated_at = deps.now();
				saveModel(db, model);
			}
			updateCapture(db, {
				...row,
				job_id: deps.enqueueCapture(db, row, model.draft_revision),
			});
		},
		endedInTransaction: deleteIntake,
	};
}

function stateOf(db: Database, work: Work) {
	const model = work.model_id ? modelById(db, work.model_id) : null;
	return {
		workRef: work.id,
		savedRef: model?.id ?? null,
		// The model owns the durable draft, independently of this session's work slot.
		dirty: false,
		busy: work.busy_run_id !== null,
		revision: model?.draft_revision ?? 0,
		label: "人物モデル",
		current: {
			targetSelected: model !== null,
			capturing: !!model?.capture_since,
		},
	};
}

export function createPersonModelSession(deps: InterviewDeps) {
	return {
		turnObserver: interviewer(deps),
		openInTransaction(db, input) {
			const existing = workBySession(db, input.sessionId);
			if (existing) return stateOf(db, existing);
			const model = input.targetRef
				? readModel(db, deps.owner, input.targetRef)
				: null;
			const work = {
				id: crypto.randomUUID(),
				session_id: input.sessionId,
				model_id: model?.id ?? null,
				busy_run_id: null,
			};
			insertWork(db, work);
			return stateOf(db, work);
		},
		stateInTransaction(db, id) {
			const work = workById(db, id);
			return work ? stateOf(db, work) : null;
		},
		hasTargetInTransaction(db, id) {
			return owned(modelById(db, id), deps.owner);
		},
		beginTurnInTransaction(db, id, runId) {
			if (!holdWork(db, id, runId)) throw new Error("work_busy");
		},
		endTurnInTransaction: releaseWork,
		endInTransaction: deleteWork,
		reportInTransaction(db, id) {
			const work = workById(db, id);
			if (!work?.model_id) return null;
			return versionsFor(db, work.model_id).length
				? "人物モデルを保存した"
				: "人物モデルの下書き";
		},
		statusInTransaction(
			db: Database,
			workRef: string,
			sessionId: string,
			runId: string,
		) {
			const work = workById(db, workRef);
			if (work?.session_id !== sessionId || work.busy_run_id !== runId)
				throw new Error("permission_revoked");
			const model = work.model_id
				? readModel(db, deps.owner, work.model_id)
				: null;
			return {
				targetSelected: model !== null,
				capturing: !!model?.capture_since,
			};
		},
	} satisfies SessionWorkAdapter & {
		statusInTransaction: (
			db: Database,
			workRef: string,
			sessionId: string,
			runId: string,
		) => { targetSelected: boolean; capturing: boolean };
	};
}
