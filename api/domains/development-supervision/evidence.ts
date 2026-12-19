import { isAbsolute, relative, sep } from "node:path";
import { hash } from "../capabilities";
import type {
	SupervisionChildObservation,
	SupervisionScope,
} from "./contracts";
import type { Grant, Task } from "./state";

export function evidenceOf(grant: Grant, child: SupervisionChildObservation) {
	const { mode, targetRevision, readablePaths, writablePaths, checks } =
		grant.scope;
	return child.evidence.filter(
		(item) =>
			item.executionId === child.executionId &&
			item.targetRevision === targetRevision &&
			((item.kind === "read" &&
				!!item.path &&
				readablePaths.some((root) => {
					const rel = relative(root, item.path!);
					return (
						rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
					);
				})) ||
				(item.kind === "edit" &&
					mode === "edit" &&
					!!item.path &&
					writablePaths.includes(item.path)) ||
				(item.kind === "check" &&
					mode !== "read" &&
					!!item.check &&
					checks.some((check) => hash(check) === hash(item.check)))),
	);
}

export function goalEvidenceOf(
	grant: Grant,
	child: SupervisionChildObservation,
) {
	const evidence = new Map(
		evidenceOf(grant, child).map((item) => [item.ref, item]),
	);
	for (const check of child.diagnosticChecks ?? []) {
		if (
			check.kind === "check" &&
			check.passed === false &&
			check.check &&
			check.targetRevision === grant.scope.targetRevision &&
			grant.scope.checks.some((allowed) => hash(allowed) === hash(check.check))
		)
			evidence.set(check.ref, check);
	}
	return [...evidence.values()];
}

// Receipts are in execution order. A later edit can restore identical bytes,
// and the same check can fail on retry without an intervening edit.
export function latestCheck(
	evidence: Task["evidence"],
	check: SupervisionScope["checks"][number],
) {
	const index = evidence.findLastIndex(
		(item) => item.kind === "check" && hash(item.check) === hash(check),
	);
	return index > evidence.findLastIndex((item) => item.kind === "edit")
		? evidence[index]
		: undefined;
}
