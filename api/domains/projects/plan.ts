import { canonicalJson, sha256Hex } from "../../infrastructure/digest";
import {
	projectPlan,
	type DirectoryBaseline,
	type ProjectPlan,
} from "./contracts";

export const digestOf = (value: unknown) =>
	sha256Hex(
		canonicalJson(value, { keyOrder: "codeUnit", omitUndefined: true }),
	);

export const directoryBaselineDigest = (files: DirectoryBaseline) =>
	sha256Hex(JSON.stringify(files));

function unique(ids: string[]) {
	return new Set(ids).size === ids.length;
}

/** Check the model's graph before publishing a version that could be accepted. */
export function validatePlan(raw: unknown): ProjectPlan {
	const parsed = projectPlan.safeParse(raw);
	if (!parsed.success) throw new Error("project_plan_invalid");
	const plan = parsed.data;
	for (const task of plan.tasks) {
		if (!task.checks) continue;
		task.checks = task.checks.map((check) =>
			check[0] === "test"
				? [
						"test",
						...check
							.slice(1)
							.map((path) =>
								/^[a-zA-Z0-9_][a-zA-Z0-9_./-]+$/.test(path)
									? `./${path}`
									: path,
							),
					]
				: check,
		);
	}
	const conditions = new Set(plan.conditions.map((condition) => condition.id));
	const tasks = new Map(plan.tasks.map((task) => [task.id, task]));
	const known = new Set<string>();
	if (
		conditions.size !== plan.conditions.length ||
		tasks.size !== plan.tasks.length ||
		!unique(plan.delegations.map((item) => item.id))
	)
		throw new Error("project_plan_invalid");
	for (const task of plan.tasks) {
		if (
			!unique(task.after) ||
			!unique(task.conditions) ||
			task.after.some((id) => !tasks.has(id)) ||
			task.conditions.some((id) => !conditions.has(id)) ||
			(task.mode === "edit") !== task.writablePaths.length > 0
		)
			throw new Error("project_plan_invalid");
		for (const id of task.conditions) known.add(id);
	}
	if (
		known.size !== conditions.size ||
		plan.delegations.some(
			(item) =>
				!unique(item.tasks) ||
				item.tasks.some((id) => tasks.get(id)?.mode !== "edit") ||
				!unique(item.verificationTasks ?? []) ||
				item.verificationTasks?.some(
					(id) => tasks.get(id)?.mode !== "verify",
				) ||
				!unique(item.conditions ?? []) ||
				item.conditions?.some((id) => !conditions.has(id)),
		)
	)
		throw new Error("project_plan_invalid");
	const visited = new Set<string>();
	for (let size = -1; visited.size > size;) {
		size = visited.size;
		for (const task of plan.tasks)
			if (task.after.every((id) => visited.has(id))) visited.add(task.id);
	}
	if (visited.size !== tasks.size) throw new Error("project_plan_invalid");
	for (const item of plan.questionAnswers ?? []) {
		if (
			!tasks.get(item.taskId)?.conditions.includes(item.conditionId) ||
			!item.options.includes(item.value) ||
			!unique(item.options)
		)
			throw new Error("project_plan_invalid");
	}
	return plan;
}
