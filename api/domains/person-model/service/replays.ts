import type { Database } from "bun:sqlite";
import type { QueueService } from "../../queue";
import {
	modelById,
	saveModel,
	versionById,
	type Model,
	type Version,
} from "../repository";
import {
	finishReplayTurn,
	insertReplay,
	insertReplayTurn,
	replayAnswer,
	replayById,
	replayTurnById,
	replayTurns,
	setReplayJob,
	turnAtRevision,
	type Replay,
	type ReplayAnswer,
	type ReplayTurn,
} from "../repository/replays";
import { createPersonModels, type ModelDeps, type ModelEdit } from "./models";
import { owned, readModel, readVersion } from "./sources";

export const replayJobKind = "person-model.replay";
export const replayTurnTimeoutMs = 120_000;
export type ReplayDeps = ModelDeps & { queue: QueueService };

export function replayVersion(
	deps: ReplayDeps,
	db: Database,
	replay: Replay,
): { model: Model; version: Version } | null {
	const model = modelById(db, replay.model_id);
	if (!owned(model, deps.owner)) return null;
	const version = versionById(db, model.id, replay.version);
	return version?.allowed &&
		version.permission_revision === replay.permission_revision
		? { model, version }
		: null;
}

export function replayContent(deps: ReplayDeps, db: Database, replay: Replay) {
	const authorized = replayVersion(deps, db, replay);
	return authorized
		? readVersion(deps, db, authorized.model, authorized.version)
		: null;
}

/** A subsequent reply may read only the turns whose dependencies remain valid. */
export function currentAnswers(
	replay: Replay,
	turns: ReplayTurn[],
	content: NonNullable<ReturnType<typeof replayContent>>,
) {
	const sources = new Set(content.evidence.map(({ id }) => id));
	const nodes = new Map(
		content.trees.map((tree) => [
			tree.id,
			new Set(tree.nodes.map(({ id }) => id)),
		]),
	);
	const valid = (answer: ReplayAnswer) =>
		answer.evidenceIds.every((id) => sources.has(id)) &&
		answer.paths.every(({ treeId, nodeIds }) =>
			nodeIds.every((id) => nodes.get(treeId)?.has(id)),
		);
	let current = true;
	return turns.map((turn) => {
		const answer = replayAnswer(turn);
		if (answer && !valid(answer)) current = false;
		return {
			turn,
			answer: current ? answer : null,
			available: current,
			replayId: replay.id,
		};
	});
}

export function createReplay(
	db: Database,
	model: Model,
	version: Version,
	options: { method?: Replay["method"]; evaluationRef?: string } = {},
) {
	if (!version.allowed) throw new Error("person_model_version_unavailable");
	const replay: Replay = {
		id: crypto.randomUUID(),
		model_id: model.id,
		version: version.version,
		permission_revision: version.permission_revision,
		revision: 0,
		method: options.method ?? "tree",
		evaluation_ref: options.evaluationRef ?? null,
	};
	insertReplay(db, replay);
	return replay;
}

export function queueReplayTurn(
	deps: ReplayDeps,
	db: Database,
	replay: Replay,
	input: { requestId: string; expectedTurn: number; text: string },
) {
	const existing = replayTurnById(db, input.requestId);
	if (existing) {
		if (
			existing.replay_id !== replay.id ||
			existing.request_text !== input.text ||
			existing.prior_revision !== input.expectedTurn
		)
			throw new Error("request_conflict");
		return existing;
	}
	if (
		replay.revision !== input.expectedTurn ||
		turnAtRevision(db, replay.id, input.expectedTurn)
	)
		throw new Error("revision_conflict");
	const evaluation = replay.evaluation_ref !== null;
	const turn: ReplayTurn = {
		id: input.requestId,
		replay_id: replay.id,
		prior_revision: input.expectedTurn,
		request_text: input.text,
		state: "queued",
		job_id: null,
		deadline: evaluation ? 0 : Date.parse(deps.now()) + replayTurnTimeoutMs,
		answer_json: null,
	};
	insertReplayTurn(db, turn);
	const job = deps.queue.enqueueInTransaction(db, {
		scope: "person-model",
		kind: replayJobKind,
		dedupeKey: `replay:${turn.id}`,
		payload: { id: turn.id },
		subjectRef: replay.id,
		lane: evaluation ? "background" : "interactive",
		resourceKey: evaluation ? "inference.aux" : "inference.llm",
		concurrencyKey: `person-model-replay:${replay.id}`,
		maxAttempts: 2,
		...(evaluation ? {} : { deadlineAtMs: turn.deadline }),
	}).job;
	setReplayJob(db, turn.id, job.id);
	return { ...turn, job_id: job.id };
}

export function createPersonReplays(deps: ReplayDeps) {
	const models = createPersonModels(deps);
	const { owner } = deps;
	function authorizedReplay(db: Database, modelId: string, id: string) {
		const replay = replayById(db, id);
		if (
			!replay ||
			replay.model_id !== modelId ||
			replay.evaluation_ref !== null ||
			!replayVersion(deps, db, replay)
		)
			throw new Error("person_model_replay_unavailable");
		return replay;
	}
	return {
		flushCancellations() {
			const pending = deps.queue.list({
				kind: replayJobKind,
				state: "cancel_requested",
			});
			deps.queue.flushCancellations(pending.items.map(({ id }) => id));
		},
		openReplayInTransaction(
			db: Database,
			input: ModelEdit & { version: number },
		) {
			const model = readModel(db, owner, input.modelId);
			if (
				model.revision !== input.expectedRevision ||
				model.capture_generation !== input.generation
			)
				throw new Error("revision_conflict");
			const version = versionById(db, model.id, input.version);
			if (!version || !readVersion(deps, db, model, version).trees.length)
				throw new Error("person_model_version_unavailable");
			if (model.capture_since)
				models.captureInTransaction(db, { ...input, state: "pause" });
			const replay = createReplay(db, model, version);
			return {
				replayId: replay.id,
				modelId: replay.model_id,
				revision: replay.revision,
			};
		},
		sendReplayInTransaction(
			db: Database,
			input: {
				modelId: string;
				replayId: string;
				requestId: string;
				expectedTurn: number;
				text: string;
			},
		) {
			const replay = authorizedReplay(db, input.modelId, input.replayId);
			const content = replayContent(deps, db, replay)!;
			if (
				!content.trees.length ||
				currentAnswers(replay, replayTurns(db, replay.id), content).some(
					({ available }) => !available,
				)
			)
				throw new Error("person_model_replay_unavailable");
			const turn = queueReplayTurn(deps, db, replay, input);
			return { replayId: replay.id, turnId: turn.id, state: turn.state };
		},
		cancelReplayInTransaction(
			db: Database,
			input: { modelId: string; replayId: string; turnId: string },
		) {
			const replay = authorizedReplay(db, input.modelId, input.replayId);
			const turn = replayTurnById(db, input.turnId);
			if (turn?.replay_id !== replay.id || turn.state !== "queued")
				throw new Error("revision_conflict");
			if (!finishReplayTurn(db, turn, "cancelled", null))
				throw new Error("revision_conflict");
			if (turn.job_id)
				deps.queue.cancelInTransaction(
					db,
					turn.job_id,
					"person_model_replay_cancelled",
				);
			return {
				replayId: replay.id,
				turnId: turn.id,
				state: "cancelled" as const,
			};
		},
		replayInTransaction(db: Database, modelId: string, id: string) {
			const replay = authorizedReplay(db, modelId, id);
			const content = replayContent(deps, db, replay)!;
			if (!content.trees.length)
				throw new Error("person_model_replay_unavailable");
			return {
				replayId: replay.id,
				version: replay.version,
				revision: replay.revision,
				turns: currentAnswers(replay, replayTurns(db, replay.id), content).map(
					({ turn, answer, available }) => ({
						id: turn.id,
						state: turn.state,
						available,
						...(available ? { text: turn.request_text } : {}),
						answer: answer
							? {
									...answer,
									steps:
										answer.currentPath?.nodeIds.flatMap((id) => {
											const node = content.trees
												.find(({ id }) => id === answer.currentPath!.treeId)
												?.nodes.find((entry) => entry.id === id);
											return node
												? [
														{
															id,
															text:
																node.kind === "condition"
																	? node.condition
																	: node.response,
														},
													]
												: [];
										}) ?? [],
								}
							: null,
					}),
				),
				evidence: content.evidence,
			};
		},
	};
}

/** Isolated evaluation uses the same confirmed version and suspends collection before measurement. */
export function pauseForEvaluation(db: Database, model: Model, now: string) {
	if (!model.capture_since) return;
	saveModel(db, {
		...model,
		capture_since: null,
		capture_generation: model.capture_generation + 1,
		revision: model.revision + 1,
		updated_at: now,
	});
}
