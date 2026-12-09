import type { DecisionNode, DecisionTree, SelectedPath } from "../contracts";

export function outgoing(node: DecisionNode): string[] {
	return node.kind === "condition"
		? [node.yes, node.no, node.unknown].filter(
				(id): id is string => id !== null,
			)
		: [];
}

function nodeMap(tree: DecisionTree) {
	return new Map(tree.nodes.map((node) => [node.id, node]));
}

/** Every stored tree has one root and one path to each node. */
export function assertTrees(
	trees: readonly DecisionTree[],
	evidence: ReadonlySet<string>,
) {
	if (new Set(trees.map(({ id }) => id)).size !== trees.length)
		throw new Error("person_model_invalid_tree");
	for (const tree of trees) {
		const nodes = nodeMap(tree);
		const visited = new Set<string>();
		const pending = [tree.root];
		while (pending.length) {
			const id = pending.pop()!;
			const node = nodes.get(id);
			if (
				!node ||
				visited.has(id) ||
				node.evidenceIds.some((key) => !evidence.has(key))
			)
				throw new Error("person_model_invalid_tree");
			visited.add(id);
			pending.push(...outgoing(node));
		}
		if (visited.size !== tree.nodes.length)
			throw new Error("person_model_invalid_tree");
	}
}

/** An approval projects a tree down to the confirmed, connected portion. */
export function confirmedTrees(
	trees: readonly DecisionTree[],
	selection: readonly SelectedPath[],
	evidence: ReadonlySet<string>,
): DecisionTree[] {
	const available = new Map(trees.map((tree) => [tree.id, tree]));
	const visitedTrees = new Set<string>();
	return selection.map(({ treeId, nodeIds }) => {
		const tree = available.get(treeId);
		if (!tree || visitedTrees.has(treeId))
			throw new Error("person_model_invalid_selection");
		visitedTrees.add(treeId);
		const chosen = new Set(nodeIds);
		const valid = tree.nodes.filter(
			(node) =>
				chosen.has(node.id) && node.evidenceIds.every((id) => evidence.has(id)),
		);
		if (chosen.size !== nodeIds.length || valid.length !== chosen.size)
			throw new Error("person_model_invalid_selection");
		const confirmed = {
			...tree,
			nodes: valid.map((node) => {
				if (node.kind === "answer") return node;
				return {
					...node,
					yes: node.yes && chosen.has(node.yes) ? node.yes : null,
					no: node.no && chosen.has(node.no) ? node.no : null,
					unknown:
						node.unknown && chosen.has(node.unknown) ? node.unknown : null,
				};
			}),
		};
		assertTrees([confirmed], evidence);
		return confirmed;
	});
}

export type ConditionValue = "yes" | "no" | "unknown";
export type TreeStep = {
	path: string[];
	evidenceIds: string[];
	focus: string | null;
	kind: "ask" | "answer" | "unavailable";
	text: string | null;
	reason: string | null;
};

/** The classifier addresses node IDs. The host alone follows edges and uses approved text. */
export function walkTree(
	tree: DecisionTree,
	facts: ReadonlyMap<string, ConditionValue>,
	evidence: ReadonlySet<string>,
	asked: ReadonlySet<string>,
): TreeStep {
	const nodes = nodeMap(tree);
	const path: string[] = [];
	const used = new Set<string>();
	let current: string | null = tree.root;
	let focus: string | null = null;
	while (current && path.length < nodes.size) {
		const node = nodes.get(current);
		if (!node || node.evidenceIds.some((id) => !evidence.has(id))) break;
		path.push(node.id);
		for (const id of node.evidenceIds) used.add(id);
		focus ??= node.focus;
		if (node.kind === "answer")
			return {
				kind: "answer",
				text: node.response,
				reason: node.reason,
				path,
				focus,
				evidenceIds: [...used],
			};
		const value = facts.get(node.id) ?? "unknown";
		if (value === "unknown" && node.ask && !asked.has(node.id))
			return {
				kind: "ask",
				text: node.ask,
				reason: null,
				path,
				focus,
				evidenceIds: [...used],
			};
		if (value === "unknown" && node.ask) break;
		current = node[value];
	}
	return {
		kind: "unavailable",
		text: null,
		reason: null,
		path,
		focus,
		evidenceIds: [...used],
	};
}
