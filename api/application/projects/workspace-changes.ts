import type { Database } from "bun:sqlite";
import {
	projectSupervision as ledger,
	projectDependencies,
	projectTaskEligible,
} from "../../domains/development-supervision";
import type { Projects } from "../../domains/projects";
export function workspaceChanges(
	workflow: () => Projects["workflow"],
	db: Database,
	projectId: string,
	workspace: string,
) {
	const tasksByRun = new Map<string, ReturnType<typeof ledger.tasks>>();
	return ledger.workspaceHistory(db, workspace).map((t) => {
		if (t.projectId !== projectId)
			return {
				executionId: t.executionId,
				state: t.state,
				seq: t.seq,
				scope: "unknown",
			};
		const plan = workflow().material(db, t)?.version.payload;
		if (!plan)
			return {
				executionId: t.executionId,
				state: t.state,
				seq: t.seq,
				scope: "unknown",
			};
		const task = plan.tasks.find((item) => item.id === t.itemId);
		const group = tasksByRun.get(t.runId) ?? ledger.tasks(db, t.runId);
		tasksByRun.set(t.runId, group);
		const current = group.find((row) => row.executionId === t.executionId);
		const proof = workflow()
			.evidenceInTransaction(db, projectId, t.executionId)
			.map((e) => ({ ref: e.ref, targetRevision: e.targetRevision }));
		return {
			...t,
			mode: task?.mode,
			conditions: task?.conditions,
			label: task?.label,
			dependencies: task
				? [...projectDependencies(task, plan.tasks)]
				: undefined,
			prerequisitesMet: current
				? projectTaskEligible(current, group, plan)
				: undefined,
			proof,
		};
	});
}
