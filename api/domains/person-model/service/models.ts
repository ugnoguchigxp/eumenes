import type { Database } from "bun:sqlite";
import type { QueueService } from "../../queue";
import { decisionNode, type SelectedPath } from "../contracts";
import {
	allowVersion,
	draftOf,
	emptyDraft,
	insertCorrection,
	insertModel,
	insertVersion,
	modelByPublication,
	modelsFor,
	removeModel,
	saveModel,
	topicsOf,
	versionById,
	versionsFor,
	type Model,
	type Owner,
	type Version,
} from "../repository";
import {
	owned,
	readDraft,
	readModel,
	readVersion,
	type SourceReader,
} from "./sources";
import { confirmedTrees } from "./tree";
import { pendingReplayJobs, replaysFor } from "../repository/replays";
import { recentCaptures } from "../repository";
import { evaluationOf } from "../repository/evaluations";
import {
	closeConflict,
	closeDraftConflicts,
	conflictsFor,
} from "../repository/conflicts";

export type ModelDeps = {
	owner: Owner;
	now: () => string;
	source: SourceReader;
	queue: Pick<QueueService, "cancelInTransaction">;
	/** The application writes or forgets the shared result in the same writer. */
	updatePublication: (
		db: Database,
		change: { removed?: string; active?: { id: string; ordinal: number } },
	) => void;
};
export type ModelEdit = {
	modelId: string;
	expectedRevision: number;
	generation: number;
};

function listEntry(model: Model) {
	return {
		modelId: model.id,
		name: model.name,
		revision: model.revision,
		generation: model.capture_generation,
		capturing: model.capture_since !== null,
	};
}

function modelView(deps: ModelDeps, db: Database, id: string) {
	const model = readModel(db, deps.owner, id);
	const captures = recentCaptures(db, id, 24);
	const evaluation = evaluationOf(db, id);
	const hidden =
		evaluation && ["collect", "baseline"].includes(evaluation.state);
	const draft = readDraft(deps, db, model);
	const topics = topicsOf(model);
	const versions = versionsFor(db, id).map((version) => ({
		version,
		trees: readVersion(deps, db, model, version).trees,
	}));
	const confirmed = new Map(
		versions[0]?.trees.map((tree) => [tree.id, JSON.stringify(tree)]),
	);
	const topicProgress = hidden
		? []
		: topics.map((topic) => {
				const trees = draft.trees.filter((tree) => tree.topic === topic);
				const questions = draft.questions.filter((row) => row.topic === topic);
				const open = questions.filter(
					(row) => row.status === "ready" || row.status === "waiting",
				).length;
				const deferred =
					draft.deferredTopics.includes(topic) ||
					questions.some((row) => row.status === "deferred");
				const saved =
					trees.length > 0 &&
					trees.every(
						(tree) => confirmed.get(tree.id) === JSON.stringify(tree),
					);
				const status = deferred
					? "deferred"
					: saved &&
						  open === 0 &&
						  trees.some((tree) =>
								tree.nodes.some((node) => node.kind === "answer"),
						  )
						? "confirmed"
						: trees.length || open
							? "pending"
							: "unobserved";
				return { topic, status, open };
			});
	return {
		...listEntry(model),
		topics,
		topicProgress,
		draftRevision: model.draft_revision,
		...draft,
		...(hidden
			? { trees: [], evidence: [], questions: [], conflicts: [] }
			: {}),
		captures: captures.map(({ id, status }) => ({ runId: id, status })),
		replays: replaysFor(db, id)
			.slice(0, 30)
			.flatMap((run) => {
				const version = versionById(db, id, run.version);
				return version?.allowed &&
					version.permission_revision === run.permission_revision
					? [{ id: run.id, version: run.version }]
					: [];
			}),
		versions: versions.map(({ version, trees }) => ({
			version: version.version,
			createdAt: version.created_at,
			allowed: !!version.allowed,
			usable: !!version.allowed && trees.length > 0,
			shared: version.version === model.published_version,
		})),
	};
}

function saveVersion(
	deps: ModelDeps,
	db: Database,
	model: Model,
	selection: SelectedPath[],
) {
	const evaluation = evaluationOf(db, model.id);
	if (
		evaluation &&
		evaluation.state !== "review" &&
		evaluation.state !== "complete"
	)
		throw new Error("person_model_evaluation_capture_frozen");
	const draft = readDraft(deps, db, model);
	if (
		selection.some(({ treeId, nodeIds }) =>
			draft.conflicts.some(
				(conflict) =>
					conflict.treeId === treeId && nodeIds.includes(conflict.nodeId),
			),
		)
	)
		throw new Error("person_model_unresolved_conflict");
	const trees = confirmedTrees(
		draft.trees,
		selection,
		new Set(draft.evidence.map(({ id }) => id)),
	);
	if (!trees.length) throw new Error("person_model_invalid_selection");
	const linked = new Set(
		trees.flatMap((tree) => tree.nodes.flatMap((node) => node.evidenceIds)),
	);
	const evidence = draftOf(model).evidence.filter(({ id }) => linked.has(id));
	const version = (versionsFor(db, model.id)[0]?.version ?? 0) + 1;
	insertVersion(db, {
		model_id: model.id,
		version,
		draft_revision: model.draft_revision,
		trees_json: JSON.stringify(trees),
		evidence_json: JSON.stringify(evidence),
		allowed: 0,
		permission_revision: 0,
		created_at: deps.now(),
	});
	if (model.published_id)
		deps.updatePublication(db, {
			active: { id: model.published_id, ordinal: model.revision + 1 },
		});
	return version;
}

export function createPersonModels(deps: ModelDeps) {
	const { owner, now } = deps;
	function edit(db: Database, input: ModelEdit) {
		const model = readModel(db, owner, input.modelId);
		if (
			model.revision !== input.expectedRevision ||
			model.capture_generation !== input.generation
		)
			throw new Error("revision_conflict");
		return model;
	}
	function commit(db: Database, model: Model) {
		model.revision++;
		model.updated_at = now();
		saveModel(db, model);
		return {
			modelId: model.id,
			revision: model.revision,
			generation: model.capture_generation,
		};
	}
	function clearPublication(db: Database, model: Model) {
		if (!model.published_id) return;
		const removed = model.published_id;
		model.published_id = null;
		model.published_version = null;
		deps.updatePublication(db, { removed });
	}
	function publish(db: Database, model: Model, version: Version) {
		const summary = readVersion(deps, db, model, version);
		if (!version.allowed || !summary.trees.length)
			throw new Error("person_model_version_unavailable");
		const id = model.published_id ?? crypto.randomUUID();
		model.published_id = id;
		model.published_version = version.version;
		deps.updatePublication(db, { active: { id, ordinal: model.revision + 1 } });
	}
	return {
		listInTransaction(db: Database) {
			return modelsFor(db, owner).map(listEntry);
		},
		getInTransaction: (db: Database, id: string) => modelView(deps, db, id),
		createInTransaction(
			db: Database,
			input: { name: string; topics: string[] },
		) {
			const at = now();
			const model: Model = {
				...owner,
				id: crypto.randomUUID(),
				name: input.name,
				topics_json: JSON.stringify(input.topics),
				revision: 0,
				draft_revision: 0,
				draft_json: JSON.stringify(emptyDraft()),
				capture_generation: 0,
				evidence_floor: 0,
				capture_since: null,
				published_id: null,
				published_version: null,
				created_at: at,
				updated_at: at,
			};
			insertModel(db, model);
			return { modelId: model.id, revision: 0, generation: 0 };
		},
		captureInTransaction(
			db: Database,
			input: ModelEdit & {
				state: "start" | "pause" | "withdraw";
				topics?: string[];
			},
		) {
			const model = edit(db, input);
			const evaluation = evaluationOf(db, model.id);
			if (
				input.state === "start" &&
				evaluation &&
				evaluation.state !== "collect" &&
				evaluation.state !== "complete"
			)
				throw new Error("person_model_evaluation_capture_frozen");
			model.capture_generation++;
			model.capture_since = input.state === "start" ? now() : null;
			if (input.topics) model.topics_json = JSON.stringify(input.topics);
			if (input.state === "withdraw") {
				model.evidence_floor = model.capture_generation;
				model.draft_revision++;
				model.draft_json = JSON.stringify(emptyDraft());
				closeDraftConflicts(db, model.id);
				clearPublication(db, model);
			}
			return commit(db, model);
		},
		discardDraftInTransaction(db: Database, input: ModelEdit) {
			const model = edit(db, input);
			model.capture_generation++;
			model.capture_since = null;
			model.draft_revision++;
			model.draft_json = JSON.stringify(emptyDraft());
			closeDraftConflicts(db, model.id);
			return commit(db, model);
		},
		correctInTransaction(
			db: Database,
			input: ModelEdit & {
				treeId: string;
				nodeId: string;
				field: "focus" | "condition" | "ask" | "response" | "reason";
				text: string;
			},
		) {
			const model = edit(db, input);
			const evaluation = evaluationOf(db, model.id);
			if (evaluation && evaluation.state !== "complete")
				throw new Error("person_model_evaluation_capture_frozen");
			const draft = draftOf(model);
			const tree = draft.trees.find(({ id }) => id === input.treeId);
			const node = tree?.nodes.find(({ id }) => id === input.nodeId);
			if (!tree || !node || !(input.field in node))
				throw new Error("person_model_invalid_selection");
			const correctionId = crypto.randomUUID();
			const result = decisionNode.safeParse({
				...node,
				[input.field]: input.text,
				evidenceIds: [...node.evidenceIds, correctionId],
			});
			if (!result.success) throw new Error("person_model_invalid_correction");
			insertCorrection(db, {
				id: correctionId,
				model_id: model.id,
				base_revision: model.draft_revision,
				generation: model.capture_generation,
				tree_id: tree.id,
				node_id: node.id,
				text: input.text,
			});
			tree.nodes = tree.nodes.map((entry) =>
				entry.id === node.id ? result.data : entry,
			);
			draft.evidence.push({
				id: correctionId,
				origin: "correction",
				kind: "correction",
				correctionId,
				generation: model.capture_generation,
			});
			const conflict = conflictsFor(db, model.id).find(
				({ treeId, nodeId }) => treeId === tree.id && nodeId === node.id,
			);
			if (conflict) {
				closeConflict(db, model.id, tree.id, node.id);
				const question = draft.questions.find(
					({ id }) => id === conflict.questionId,
				);
				if (question) question.status = "resolved";
			}
			model.draft_json = JSON.stringify(draft);
			model.draft_revision++;
			if (model.published_version !== null) {
				const shared = versionById(db, model.id, model.published_version);
				if (!shared || !readVersion(deps, db, model, shared).trees.length)
					clearPublication(db, model);
			}
			return commit(db, model);
		},
		reopenTopicInTransaction(
			db: Database,
			input: ModelEdit & { topic: string },
		) {
			const model = edit(db, input);
			const draft = draftOf(model);
			const held = draft.questions.filter(
				(question) =>
					question.topic === input.topic && question.status === "deferred",
			);
			if (!held.length && !draft.deferredTopics.includes(input.topic))
				throw new Error("person_model_invalid_selection");
			for (const question of held) {
				question.status = "ready";
				delete question.delivery;
				delete question.answer;
				delete question.answerEvidenceIds;
			}
			draft.deferredTopics = draft.deferredTopics.filter(
				(topic) => topic !== input.topic,
			);
			model.draft_json = JSON.stringify(draft);
			model.draft_revision++;
			return commit(db, model);
		},
		saveVersionInTransaction(
			db: Database,
			input: ModelEdit & { selection: SelectedPath[] },
		) {
			const model = edit(db, input);
			const version = saveVersion(deps, db, model, input.selection);
			return { ...commit(db, model), version };
		},
		permitVersionInTransaction(
			db: Database,
			input: ModelEdit & { version: number; allow: boolean },
		) {
			const model = edit(db, input);
			const version = versionById(db, model.id, input.version);
			if (
				!version ||
				(input.allow && !readVersion(deps, db, model, version).trees.length)
			)
				throw new Error("person_model_version_unavailable");
			allowVersion(db, model.id, version.version, input.allow);
			if (!input.allow) {
				for (const jobId of pendingReplayJobs(db, model.id, version.version))
					deps.queue.cancelInTransaction(
						db,
						jobId,
						"person_model_version_revoked",
					);
				if (model.published_version === version.version)
					clearPublication(db, model);
			}
			return commit(db, model);
		},
		shareInTransaction(
			db: Database,
			input: ModelEdit & { version: number | null },
		) {
			const model = edit(db, input);
			if (input.version === null) clearPublication(db, model);
			else {
				const version = versionById(db, model.id, input.version);
				if (!version) throw new Error("person_model_version_unavailable");
				publish(db, model, version);
			}
			return { ...commit(db, model), publicationId: model.published_id };
		},
		deleteInTransaction(db: Database, input: ModelEdit) {
			const model = edit(db, input);
			clearPublication(db, model);
			removeModel(db, model.id);
			return { modelId: model.id };
		},
		publicationInTransaction(db: Database, id: string) {
			const model = modelByPublication(db, id);
			if (!owned(model, owner) || model.published_version === null) return null;
			const version = versionById(db, model.id, model.published_version);
			return version?.allowed &&
				readVersion(deps, db, model, version).trees.length
				? {
						modelId: model.id,
						name: model.name,
						version: version.version,
						savedAt: version.created_at,
					}
				: null;
		},
		publicationIdsInTransaction(db: Database) {
			return modelsFor(db, owner).flatMap((model) =>
				model.published_id ? [model.published_id] : [],
			);
		},
		forgetPublicationInTransaction(db: Database, id: string) {
			const model = modelByPublication(db, id);
			if (!owned(model, owner)) return;
			model.published_id = null;
			model.published_version = null;
			commit(db, model);
		},
	};
}
