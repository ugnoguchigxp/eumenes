import type { ProjectTaskRef } from "./project-ledger";

type Item = {
	id: string;
	mode: "edit" | "verify" | "read";
	after: string[];
	conditions: string[];
	workspaceRef: string;
	checks?: string[][];
};
type Delegation = {
	tasks: string[];
	verificationTasks?: string[];
	conditions?: string[];
};

export function projectDependencies(
	item: Pick<Item, "after">,
	items: readonly Pick<Item, "id" | "after">[],
) {
	const dependencies = new Set(item.after);
	for (const dependency of dependencies)
		for (const prior of items.find(({ id }) => id === dependency)?.after ?? [])
			dependencies.add(prior);
	return dependencies;
}

export function projectRepairScope(
	tasks: ProjectTaskRef[],
	items: Item[],
	check: Item,
	delegated: Delegation,
) {
	const verifications = delegated.verificationTasks ?? [];
	const conditions = delegated.conditions ?? [];
	if (
		!verifications.includes(check.id) ||
		!check.conditions.every((id) => conditions.includes(id))
	)
		return null;
	const dependencies = projectDependencies(check, items);
	const editors = items.filter(
		(item) =>
			delegated.tasks.includes(item.id) &&
			item.mode === "edit" &&
			item.workspaceRef === check.workspaceRef &&
			dependencies.has(item.id) &&
			check.conditions.every((id) => item.conditions.includes(id)),
	);
	const [editor] = editors;
	if (editors.length !== 1 || !editor) return null;
	const edit = tasks.find(
		({ itemId, state }) => itemId === editor.id && state === "finished",
	);
	if (!edit) return null;
	const affected = items.filter((item) =>
		projectDependencies(item, items).has(editor.id),
	);
	if (
		affected.some(
			(item) =>
				item.workspaceRef !== editor.workspaceRef ||
				item.mode === "edit" ||
				(item.mode === "verify" && !verifications.includes(item.id)) ||
				!item.conditions.every((id) => conditions.includes(id)),
		)
	)
		return null;
	return {
		edit,
		recheck: tasks.filter(({ itemId }) =>
			affected.some(({ id }) => id === itemId),
		),
	};
}

export const projectTaskStatus = {
	queued: "待機中",
	starting: "起動中",
	running: "実行中",
	waiting: "回答待ち",
	unknown: "停止未確認",
	finished: "終了",
	failed: "失敗",
	stopped: "中止",
};
export function projectVerifiedChecks(
	item: Pick<Item, "checks">,
	proofs: Array<{
		kind: string;
		passed?: boolean;
		exitCode?: number;
		check?: { args: string[] };
	}>,
) {
	return (
		!!item.checks?.length &&
		item.checks.every((args) =>
			proofs.some(
				(proof) =>
					proof.kind === "check" &&
					proof.passed &&
					proof.exitCode === 0 &&
					JSON.stringify(proof.check?.args) === JSON.stringify(args),
			),
		)
	);
}

export function projectTaskEligible(
	task: ProjectTaskRef,
	tasks: ProjectTaskRef[],
	plan: { tasks: Pick<Item, "id" | "after">[] },
) {
	const after = plan.tasks.find((item) => item.id === task.itemId)?.after ?? [];
	return after.every((id) =>
		tasks.some(
			(dependency) =>
				dependency.itemId === id && dependency.state === "finished",
		),
	);
}
