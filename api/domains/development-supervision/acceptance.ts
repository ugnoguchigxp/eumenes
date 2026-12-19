import type { Database } from "bun:sqlite";
import { hash } from "../capabilities";
import { designFor } from "./authority";
import type { SupervisionHost } from "./contracts";
import type { Audit, Proposal, AuthorityDecision } from "./decisions";
import type { Parent, Requirement, Task } from "./state";
import { latestCheck } from "./evidence";
import { dependencyIds, plannedTask } from "./work";

export function applyAuthority(parent: Parent, decision: AuthorityDecision) {
	const { requirements, repairQuote, mode } = decision;
	const selected = parent.tasks.find((t) => t.id === parent.pendingTaskId);
	if (selected) selected.ceiling = mode;
	else parent.ceiling = mode;
	parent.requirements = requirements;
	const instructions = [
		parent.source.request,
		...parent.controls.flatMap((c) =>
			!c.taskId && c.source ? [c.source.request] : [],
		),
	];
	parent.repairQuote =
		!selected &&
		mode === "edit" &&
		repairQuote &&
		instructions.some((text) => text.includes(repairQuote))
			? repairQuote
			: null;
}
export function covers(proposal: Proposal, condition: Requirement) {
	if (
		condition.assignee &&
		condition.assignee !== (proposal.assignee ?? "claude")
	)
		return false;
	if (condition.kind === "check")
		return !!(proposal.checks.length || proposal.verification?.checks.length);
	return condition.kind === proposal.mode;
}

function current(
	db: Database,
	host: SupervisionHost,
	parent: Parent,
	task: Task,
	witness = task.observed,
) {
	return (
		!!witness &&
		!!designFor(host, db, parent, task.designRevision) &&
		host.workspace.currentInTransaction?.(
			db,
			witness.scope,
			witness.evidence,
		) === true
	);
}

// Audit decisions name receipts, never capabilities or new instructions. Reuse the
// original grant scope and re-enter normal dispatch with a new task generation.
function returnFinding(
	db: Database,
	host: SupervisionHost,
	parent: Parent,
	audit: Audit,
) {
	const choice = audit.repair;
	if (
		!choice ||
		!parent.repairQuote ||
		parent.ceiling !== "edit" ||
		parent.stop ||
		parent.goalScope ||
		parent.tasks.some(
			(t) => t.outcome === "cancelled" || t.outcome === "interrupted",
		)
	)
		return false;
	const author = parent.tasks[choice.edit],
		finding = parent.tasks[choice.finding];
	if (
		!author ||
		!finding ||
		author.proposal.mode !== "edit" ||
		(author.ceiling && author.ceiling !== "edit") ||
		(author !== finding && author.outcome !== "succeeded") ||
		!["partial", "failed"].includes(finding.outcome ?? "") ||
		!current(db, host, parent, author) ||
		!current(db, host, parent, finding) ||
		author.observed!.scope.workspaceRef !==
			finding.observed!.scope.workspaceRef ||
		author.observed!.scope.targetRevision !==
			finding.observed!.scope.targetRevision
	)
		return false;
	const revision = author.evidence.findLast((e) => e.kind === "edit");
	if (
		!revision ||
		revision.inputDigest !== author.observed!.evidence.inputDigest
	)
		return false;
	const item = finding.evidence.find(
		(e) =>
			e.ref === choice.ref &&
			e.inputDigest === finding.observed!.evidence.inputDigest,
	);
	if (!item) return false;
	if (item.kind === "read") {
		if (
			finding.proposal.mode !== "read" ||
			finding.outcome !== "partial" ||
			!item.path ||
			!author.observed!.scope.writablePaths.includes(item.path)
		)
			return false;
	} else if (item.kind === "check" && item.passed === false) {
		if (!item.check || latestCheck(finding.evidence, item.check) !== item)
			return false;
	} else return false;

	const repeat = new Set([author.id]);
	for (const task of parent.tasks) {
		if (!dependencyIds(task).some((id) => repeat.has(id))) continue;
		// No authority to replay a second edit as a side effect of the correction.
		if (task.proposal.mode === "edit" || task.readEvidence.length) return false;
		repeat.add(task.id);
	}
	if (
		!repeat.has(finding.id) ||
		parent.childCalls + repeat.size > parent.limits.children ||
		parent.calls + repeat.size + 1 > parent.limits.calls
	)
		return false;
	const fingerprint = hash([
		author.id,
		finding.id,
		item.kind,
		item.path ?? item.check,
	]);
	if (parent.corrections?.includes(fingerprint)) return false;
	(parent.corrections ??= []).push(fingerprint);
	parent.tasks = parent.tasks.map((task) => {
		if (!repeat.has(task.id)) return task;
		const next = plannedTask(task.proposal, task.dependsOn, task);
		next.generation++;
		next.designRevision = task.designRevision;
		next.reason = "修正後の再確認待ち";
		if (task === author) {
			next.reason = "指摘を元の担当に差し戻し";
			next.correction = {
				feedback: [...new Set([finding.reason, ...audit.remaining])]
					.join("\n")
					.slice(0, 1200),
				baseline: author.observed!.evidence,
				inherited: author.ownedEdit,
			};
		}
		return next;
	});
	parent.reason = "指摘箇所を修正して再検証中";
	return true;
}

export function applyAudit(
	db: Database,
	host: SupervisionHost,
	parent: Parent,
	audit: Audit,
) {
	if (returnFinding(db, host, parent, audit)) return;
	const missing: string[] = [...audit.remaining];
	const fulfilled: string[] = [];
	for (const [index, condition] of (parent.requirements ?? []).entries()) {
		const matches = audit.matches.filter((m) => m.condition === index);
		const match = matches.length === 1 ? matches[0] : undefined;
		const task = match && parent.tasks[match.task];
		const prior = condition.kind === "read" ? task?.priorRead : undefined;
		const proof = (prior ? task?.readEvidence : task?.evidence)?.find(
			(e) => e.ref === match?.ref,
		);
		const witness = prior ?? task?.observed;
		if (
			task &&
			proof &&
			task.outcome === "succeeded" &&
			task.result?.refs.includes(proof.ref) &&
			covers(
				prior ? { ...task.proposal, mode: "read" } : task.proposal,
				condition,
			) &&
			proof.kind === condition.kind &&
			(proof.kind !== "check" ||
				(proof.passed === true &&
					proof.check &&
					latestCheck(task.evidence, proof.check) === proof)) &&
			witness &&
			current(db, host, parent, task, witness) &&
			proof.inputDigest === witness.evidence.inputDigest
		)
			fulfilled.push(condition.label);
		else
			missing.push(
				condition.kind === "human"
					? "本人の確認待ち · " + condition.label
					: condition.label,
			);
	}
	parent.audit = { missing: [...new Set(missing)], fulfilled };
}
