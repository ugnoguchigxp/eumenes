import { latestCheck } from "./evidence";
import type { DevelopmentSource } from "../tool-runtime";
import type { Task } from "./state";

type CheckResult = NonNullable<
	DevelopmentSource["supervision"]
>["checks"][number];

function latestChecks(task: Task): CheckResult[] {
	const { proposal, evidence, outcome, result } = task;
	const checks = task.observed?.scope.checks ?? proposal.checks;
	if (!checks.length) return [{ scope: proposal.title, status: "not_run" }];
	return checks.map((check) => {
		const scope = (proposal.title + " · " + check.args.join(" ")).slice(0, 160);
		const item = latestCheck(evidence, check);
		if (!item || item.inputDigest !== task.observed?.evidence.inputDigest)
			return { scope, status: "unknown" };
		if (item.passed === false)
			return { scope, status: "failed", ref: item.ref };
		if (
			outcome === "succeeded" &&
			item.passed === true &&
			result?.refs.includes(item.ref)
		)
			return { scope, status: "passed", ref: item.ref };
		return { scope, status: "unknown" };
	});
}

const statusText = {
	passed: "合格",
	failed: "不合格",
	unknown: "再確認が必要",
	not_run: "自動テスト未実行",
};

export function parentReport(
	tasks: Task[],
	missing: string[],
	managed: boolean,
) {
	const work = tasks.map((task) => {
		const { proposal, reason, report } = task;
		const checks = latestChecks(task);
		const name =
			proposal.title +
			(proposal.assignee === "codex" ? "（Codex CLI）" : "（Claude Code）");
		const detail =
			!managed && !proposal.assignee
				? proposal.title + " · " + reason
				: [
						name,
						reason,
						report && report !== reason ? report.slice(0, 320) : "",
						checks
							.map((c) =>
								c.status === "not_run"
									? statusText.not_run
									: c.scope + "（" + statusText[c.status] + "）",
							)
							.join("、"),
					]
						.filter(Boolean)
						.join(" · ");
		const states = [...new Set(checks.map((c) => statusText[c.status]))].join(
			"、",
		);
		return { detail, states, checks };
	});
	// Reserve space for each unresolved condition and each child's verification before prose.
	const open = missing.length
		? "残件 · " +
			missing
				.map((m) =>
					m.slice(0, Math.min(180, Math.floor(1050 / missing.length))),
				)
				.join("、") +
			"\n"
		: "";
	const budget = Math.floor((1940 - open.length) / work.length) - 1;
	const full = work.map((w) => w.detail).join("\n");
	const compact = full.length + open.length > 1940;
	const summary =
		open +
		(compact
			? work
					.map(({ detail, states }) =>
						detail.length <= budget
							? detail
							: detail.slice(0, budget - states.length - 4) + "… · " + states,
					)
					.join("\n")
			: full);
	return {
		summary,
		answer: compact ? full.slice(0, 12000) : undefined,
		checks: work.flatMap((w) => w.checks),
	};
}
