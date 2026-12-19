import { claudeInputDigest, codingCanonicalJSON } from "../coding";
import type { ExecutionResult } from "../tool-runtime";
import type { Decision, Host, Work } from "./contracts";

export function worksChecksPassed(work: Work) {
	const scope = work.supervision?.authorization;
	const observed = work.observation;
	if (!scope || !observed?.managedExecutionStopped || scope.checks.length !== 2)
		return false;
	const digest = claudeInputDigest(
		[...scope.readablePaths, ...scope.writablePaths],
		undefined,
		true,
	);
	return (
		!!digest &&
		scope.checks.every((check) =>
			observed.structuredEvidence?.some(
				(evidence) =>
					evidence.kind === "check" &&
					evidence.passed &&
					evidence.exitCode === 0 &&
					evidence.inputDigest === digest &&
					codingCanonicalJSON(evidence.check) === codingCanonicalJSON(check),
			),
		)
	);
}
export function worksDevelopmentSource(
	host: { works?: Pick<NonNullable<Host["works"]>, "sourceRevision"> },
	work: Work,
	decision: Extract<Decision, { action: "finish" }>,
	verified: boolean,
): ExecutionResult["developmentSource"] {
	const attemptId = work.observation?.executionId;
	if (!work.works || !attemptId) return undefined;
	const revision = verified ? host.works?.sourceRevision?.(work.works) : null;
	return {
		attemptId,
		projectId: work.works.id,
		generation: work.works.generation,
		report: JSON.stringify({
			summary: decision.summary,
			completed: decision.fulfilled,
			remaining: decision.missing,
		}),
		files: [],
		...(revision
			? {
					targetRevision: revision,
					checks: [
						{ scope: "型検査", evidenceRef: attemptId },
						{ scope: "ビルド", evidenceRef: attemptId },
					],
				}
			: {}),
	};
}
