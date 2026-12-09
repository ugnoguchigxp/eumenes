import type { Database } from "bun:sqlite";
import type {
	DecisionTree,
	Evidence,
	MessageRef,
	SourceMessage,
} from "../contracts";
import {
	correctedNodes,
	correctionById,
	draftOf,
	modelById,
	treesOf,
	versionEvidence,
	type Model,
	type Owner,
	type Version,
} from "../repository";
import { outgoing } from "./tree";
import { conflictsFor } from "../repository/conflicts";

export type SourceReader = (db: Database, id: string) => SourceMessage | null;

const sentences = new Intl.Segmenter("ja", { granularity: "sentence" });

/** Address exact parts of a turn, including when the same words occur twice. */
export function evidencePassages(text: string) {
	const result: Array<{
		id: string;
		start: number;
		end: number;
		text: string;
	}> = [];
	for (const { index, segment } of sentences.segment(text)) {
		const trimmed = segment.trim();
		if (!trimmed) continue;
		const start = index + segment.indexOf(trimmed);
		result.push({
			id: `p${result.length + 1}`,
			start,
			end: start + trimmed.length,
			text: trimmed,
		});
		if (result.length === 24) break;
	}
	return result;
}

export function citedRange(
	text: string,
	offered: ReturnType<typeof evidencePassages>,
	ref: { passageId?: string; quote?: string },
) {
	if (ref.passageId) return offered.find(({ id }) => id === ref.passageId);
	if (!ref.quote) return undefined;
	const start = text.indexOf(ref.quote);
	return start >= 0 && text.lastIndexOf(ref.quote) === start
		? { start, end: start + ref.quote.length }
		: undefined;
}

export function owned(model: Model | null, owner: Owner): model is Model {
	return (
		!!model &&
		model.scope === owner.scope &&
		model.principal === owner.principal
	);
}

export function readModel(db: Database, owner: Owner, id: string): Model {
	const model = modelById(db, id);
	if (!owned(model, owner)) throw new Error("person_model_not_found");
	return model;
}

export function currentSource(
	deps: { source: SourceReader },
	db: Database,
	model: Model,
	ref: MessageRef,
): SourceMessage | null {
	const source = deps.source(db, ref.id);
	return source?.scope === model.scope &&
		source.principal === model.principal &&
		source.revision === ref.revision &&
		source.role === ref.role &&
		source.conversationId === ref.conversationId
		? source
		: null;
}

export function visibleEvidence(
	deps: { source: SourceReader },
	db: Database,
	model: Model,
	records: readonly Evidence[],
) {
	return records.flatMap<Evidence & { quote: string; at?: string }>(
		(record) => {
			if (record.generation < model.evidence_floor) return [];
			if (record.origin === "correction") {
				const correction = correctionById(db, model.id, record.correctionId);
				return correction && correction.generation === record.generation
					? [{ ...record, quote: correction.text }]
					: [];
			}
			const source = currentSource(deps, db, model, record.passage);
			if (
				!source ||
				record.context.some((ref) => !currentSource(deps, db, model, ref))
			)
				return [];
			const { start, end } = record.passage;
			return start < end && end <= source.text.length
				? [
						{
							...record,
							quote: source.text.slice(start, end),
							at: source.createdAt,
						},
					]
				: [];
		},
	);
}

/** Prune a branch at its first unconfirmed, corrected, or withdrawn node. */
function availableTrees(
	trees: DecisionTree[],
	evidence: ReadonlySet<string>,
	corrected: ReadonlySet<string> = new Set(),
): DecisionTree[] {
	return trees.flatMap((tree) => {
		const nodes = new Map(tree.nodes.map((node) => [node.id, node]));
		const visited = new Set<string>();
		const pending = [tree.root];
		while (pending.length) {
			const id = pending.pop()!;
			const node = nodes.get(id);
			if (
				!node ||
				visited.has(id) ||
				corrected.has(`${tree.id}/${id}`) ||
				node.evidenceIds.some((key) => !evidence.has(key))
			)
				continue;
			visited.add(id);
			pending.push(...outgoing(node));
		}
		if (!visited.size) return [];
		return [
			{
				...tree,
				nodes: tree.nodes
					.filter((node) => visited.has(node.id))
					.map((node) =>
						node.kind === "answer"
							? node
							: {
									...node,
									yes: node.yes && visited.has(node.yes) ? node.yes : null,
									no: node.no && visited.has(node.no) ? node.no : null,
									unknown:
										node.unknown && visited.has(node.unknown)
											? node.unknown
											: null,
								},
					),
			},
		];
	});
}

export function readDraft(
	deps: { source: SourceReader },
	db: Database,
	model: Model,
) {
	const draft = draftOf(model);
	const evidence = visibleEvidence(deps, db, model, draft.evidence);
	const ids = new Set(evidence.map(({ id }) => id));
	const conflicts = conflictsFor(db, model.id).map((conflict) => ({
		...conflict,
		evidenceIds: conflict.evidenceIds.filter((id) => ids.has(id)),
	}));
	return {
		trees: availableTrees(draft.trees, ids),
		evidence,
		conflicts,
		deferredTopics: draft.deferredTopics,
		questions: draft.questions.filter(
			(question) =>
				question.evidenceIds.every((id) => ids.has(id)) &&
				(!question.answerEvidenceIds ||
					question.answerEvidenceIds.every((id) => ids.has(id))) &&
				(!question.delivery ||
					currentSource(deps, db, model, question.delivery)) &&
				(!question.answer || currentSource(deps, db, model, question.answer)),
		),
	};
}

export function readVersion(
	deps: { source: SourceReader },
	db: Database,
	model: Model,
	version: Version,
) {
	const evidence = visibleEvidence(deps, db, model, versionEvidence(version));
	const corrected = correctedNodes(db, model.id, version.draft_revision);
	const conflicts = conflictsFor(db, model.id, version.draft_revision);
	const invalid = new Set([
		...corrected.map(({ tree_id, node_id }) => `${tree_id}/${node_id}`),
		...conflicts.map(({ treeId, nodeId }) => `${treeId}/${nodeId}`),
	]);
	const trees = availableTrees(
		treesOf(version),
		new Set(evidence.map(({ id }) => id)),
		invalid,
	);
	const referenced = new Set(
		trees.flatMap((tree) => tree.nodes.flatMap((node) => node.evidenceIds)),
	);
	return { trees, evidence: evidence.filter(({ id }) => referenced.has(id)) };
}
