import type { Database } from "bun:sqlite";
import type { InputContext } from "eumenes-agency";
import type { GoalStepContext } from "eumenes-agency/agenda";
import {
	GOAL_ANALYSIS_MS,
	canResolveGoalQuestion,
	goalBlockedQuestionCriteria,
	type GoalAttempt,
	type GoalPermit,
	type GoalProgress,
	type GoalStore,
	type GoalWatch,
	type StoredGoal,
} from "eumenes-agency/agenda/runtime";
import { canonicalJson, sha256Hex } from "../../infrastructure/digest";

export const goalProgressKey = ({
	principal,
	goalId,
	goalRevision,
}: GoalProgress) => ({ principal, goalId, goalRevision });

export const goalDigest = (value: unknown) =>
	sha256Hex(
		canonicalJson(value, { omitUndefined: true, keyOrder: "codeUnit" }),
	);
export const goalAccess = ({
	principal,
	ledgerScope,
}: Pick<GoalProgress, "principal" | "ledgerScope">) => ({
	principal,
	scopeKeys: [ledgerScope],
});
export const goalEditAvailabilityWatch = "initial-analysis";
export type GoalCapability = GoalStepContext["capabilities"][number] & {
	readonly owner: string;
	readonly bindingRevisionId: string;
	readonly effect: "read" | "write";
	readonly untried?: readonly string[];
};
export type GoalCheckCandidate = GoalStepContext["checks"][number] & {
	readonly permitId?: string;
};
type BoundCapability = GoalCapability & {
	readonly operationRef: string;
	readonly permitId: string;
	readonly permitRevision: number;
	readonly permitScopeDigest: string;
};

const permitScopeDigest = ({
	toolchainRevisionId,
	workspace,
	scope,
	policyGeneration,
}: GoalPermit) =>
	goalDigest([toolchainRevisionId, workspace, scope, policyGeneration]);
export interface GoalSurface {
	readonly capabilities: readonly GoalCapability[];
	readonly watches: readonly GoalWatch[];
	readonly checks: readonly GoalCheckCandidate[];
	readonly verifyAfter?: readonly string[];
}

function matters(attempt: GoalAttempt, open: ReadonlySet<string>) {
	return attempt.step.criterionIds.some((id) => open.has(id));
}

function needsReview(progress: GoalProgress, attempts: readonly GoalAttempt[]) {
	const open = new Set(
		progress.state.criteria
			.filter(({ status }) => status === "open")
			.map(({ id }) => id),
	);
	const finished = attempts.filter(
		({ outcome }) => outcome !== "reserved" && outcome !== "running",
	);
	const fresh = finished
		.slice(progress.state.reviewedAttemptCount)
		.filter((attempt) => matters(attempt, open));
	const countByCriterion = new Map<string, number>();
	for (const attempt of fresh) {
		for (const id of new Set(attempt.step.criterionIds))
			if (open.has(id))
				countByCriterion.set(id, (countByCriterion.get(id) ?? 0) + 1);
	}
	if ([...countByCriterion.values()].some((count) => count >= 3)) return true;
	const failures = fresh.filter(
		({ outcome }) => outcome === "failed" || outcome === "rejected",
	);
	const last = failures.at(-1);
	const summaries = new Map(
		progress.state.evidence.map(({ ref, summary }) => [ref, summary]),
	);
	const material = (attempt: GoalAttempt) =>
		[
			...new Set(
				attempt.evidenceRefs.flatMap((ref) => {
					const summary = summaries.get(ref);
					return summary ? [summary] : [];
				}),
			),
		].sort();
	const latest = last ? material(last) : [];
	return (
		last !== undefined &&
		failures
			.slice(0, -1)
			.some(
				(attempt) =>
					attempt.step.capabilityRef === last.step.capabilityRef &&
					attempt.permitId === last.permitId &&
					attempt.permitRevision === last.permitRevision &&
					((latest.length > 0 &&
						goalDigest(material(attempt)) === goalDigest(latest)) ||
						(attempt.step.request === last.step.request &&
							attempt.observed === last.observed &&
							goalDigest(attempt.evidenceRefs) ===
								goalDigest(last.evidenceRefs))),
			)
	);
}

type GoalSnapshotPorts = {
	readonly goals: GoalStore;
	readonly surface: (
		db: Database,
		progress: GoalProgress,
		permit: GoalPermit | null,
	) => GoalSurface;
	readonly checks?: (
		db: Database,
		progress: GoalProgress,
	) => readonly GoalCheckCandidate[];
	readonly sourcesCurrent: (
		db: Database,
		progress: GoalProgress,
		sources: readonly string[],
	) => boolean;
	readonly sourceText?: (db: Database, id: string) => string | null;
	readonly evidenceCurrent?: (
		entry: GoalProgress["state"]["evidence"][number],
	) => boolean;
	readonly controlVersion?: string;
	readonly ownerAvailable: (owner: string) => boolean;
	readonly nowMs: number;
};

export function currentGoalPermits(
	db: Database,
	deps: Pick<GoalSnapshotPorts, "goals" | "sourcesCurrent" | "nowMs">,
	row: GoalProgress,
) {
	return deps.goals
		.goalPermitsInTransaction(db, goalAccess(row), row)
		.filter(
			(permit) =>
				(permit.scope.expiresAtMs ?? Infinity) > deps.nowMs &&
				(permit.scope.basis.kind !== "message" ||
					deps.sourcesCurrent(db, row, permit.scope.basis.sourceRefs)),
		);
}

function offeredSurface(
	db: Database,
	deps: GoalSnapshotPorts,
	row: GoalProgress,
) {
	const permits = currentGoalPermits(db, deps, row);
	const surfaces = permits.map((permit) => ({
		permit,
		surface: deps.surface(db, row, permit),
	}));
	const analysisUntil = row.state.startedAt + GOAL_ANALYSIS_MS;
	const allowed: BoundCapability[] = surfaces.flatMap(({ permit, surface }) =>
		surface.capabilities
			.filter(
				(item) =>
					deps.ownerAvailable(item.owner) &&
					(item.effect === "read" ||
						permit.scope.version === 2 ||
						(row.state.design !== null && deps.nowMs >= analysisUntil)),
			)
			.map((item) => ({
				...item,
				operationRef: item.ref,
				ref:
					permits.length === 1
						? item.ref
						: "goal-capability:" +
							goalDigest([
								permit.id,
								permit.revision,
								item.bindingRevisionId,
								item.ref,
							]),
				description: `作業先 ${permit.scope.workspaceRef}。${item.description}`,
				permitId: permit.id,
				permitRevision: permit.revision,
				permitScopeDigest: permitScopeDigest(permit),
			})),
	);
	const defaults = permits.length ? undefined : deps.surface(db, row, null);
	const watches = [
		...new Map(
			(
				defaults?.watches ?? surfaces.flatMap(({ surface }) => surface.watches)
			).map((item) => [item.ref, item]),
		).values(),
	];
	const editPermit = permits.find(
		(permit) => permit.scope.writablePaths.length,
	);
	if (editPermit && deps.nowMs < analysisUntil)
		watches.push({
			ref: goalEditAvailabilityWatch,
			condition:
				"保存済みの変更許可は有効です。初回分析期限に到達すると、許可範囲の変更能力を再確認します。",
			dueAtMs: analysisUntil,
		});
	const checks =
		deps.checks?.(db, row) ??
		defaults?.checks ??
		surfaces.flatMap(({ surface }) => surface.checks);
	return {
		permits,
		surfaces,
		allowed,
		watches,
		analysisUntil,
		editPermit,
		checks,
	};
}

export function initiativeRead(operation: string) {
	return operation === "web-note:research" || operation === "claude-code:read";
}

function readOptions(
	allowed: BoundCapability[],
	allAttempts: readonly GoalAttempt[],
	open: ReadonlySet<string>,
	verificationRequired: boolean,
) {
	// Compare the full history for this permit and binding, even when the prompt only shows recent attempts.
	const reads = allowed.filter(
		(item) => item.effect === "read" && initiativeRead(item.operationRef),
	);
	const readRevision = reads.length
		? goalDigest(
				reads
					.map((item) =>
						goalDigest([
							item.operationRef,
							item.bindingRevisionId,
							item.permitId,
							item.permitRevision,
							item.permitScopeDigest,
						]),
					)
					.sort(),
			)
		: undefined;
	const capabilities = verificationRequired
		? []
		: allowed.map((item) => {
				if (!reads.includes(item)) return item;
				const tried = new Set(
					allAttempts
						.filter(
							(attempt) =>
								attempt.permitId === item.permitId &&
								attempt.permitRevision === item.permitRevision &&
								attempt.bindingRevisionId === item.bindingRevisionId &&
								(attempt.operationRef ?? attempt.step.capabilityRef) ===
									item.operationRef,
						)
						.flatMap((attempt) => attempt.step.criterionIds),
				);
				return { ...item, untried: [...open].filter((id) => !tried.has(id)) };
			});

	return { capabilities, readRevision };
}

export function prepareGoalSnapshot(
	db: Database,
	deps: GoalSnapshotPorts,
	progress: GoalProgress,
	goal: StoredGoal,
) {
	const access = goalAccess(progress);
	const {
		permits,
		surfaces,
		allowed,
		watches,
		analysisUntil,
		editPermit,
		checks: offeredChecks,
	} = offeredSurface(db, deps, progress);
	const evidence = progress.state.evidence.filter(
		(item) =>
			(deps.evidenceCurrent?.(item) ?? true) &&
			(!item.sources || deps.sourcesCurrent(db, progress, item.sources)),
	);
	const originRef = progress.state.sourceRef;
	const original = originRef && deps.sourceText?.(db, originRef);
	if (original)
		evidence.unshift({
			ref: originRef,
			version: String(goal.revision),
			digest: goalDigest(original),
			summary: original,
			sources: [originRef],
		});
	const evidenceIds = new Set(evidence.map(({ ref }) => ref));
	const blocked = goalBlockedQuestionCriteria(
		progress.state.questions.filter(
			(question) => !canResolveGoalQuestion(progress.state, question),
		),
		progress.state.criteria,
	);
	const criteria = progress.state.criteria
		.filter(({ id }) => !blocked.has(id))
		.map(({ id, text, status, evidenceRefs }) => ({
			id,
			text,
			status: evidenceRefs.some((ref) => !evidenceIds.has(ref))
				? ("open" as const)
				: status,
			evidenceRefs: evidenceRefs.filter((ref) => evidenceIds.has(ref)),
		}));
	const allAttempts = deps.goals.goalAttemptsInTransaction(
		db,
		access,
		progress,
	);
	const open = new Set(
		criteria.filter(({ status }) => status === "open").map(({ id }) => id),
	);
	const latest = allAttempts.find(
		({ id }) => id === progress.state.lastDecision?.resultRef,
	);
	const checks = offeredChecks
		.map((check) => ({
			...check,
			criterionIds: check.criterionIds.filter((id) => !blocked.has(id)),
		}))
		.filter(({ criterionIds }) => criterionIds.length);
	const latestSurface =
		latest &&
		surfaces.find(
			({ permit }) =>
				permit.id === latest.permitId &&
				permit.revision === latest.permitRevision,
		)?.surface;
	const machineChecks = latest
		? checks.filter(({ permitId }) => permitId === latest.permitId)
		: [];
	const verificationChecks = machineChecks.length
		? machineChecks
		: checks.filter(({ permitId }) => !permitId);
	const toVerify =
		latestSurface &&
		latest?.outcome === "succeeded" &&
		latest.resultRef &&
		latestSurface.verifyAfter?.includes(
			latest.operationRef ?? latest.step.capabilityRef,
		)
			? [...open].filter((id) =>
					verificationChecks.some(({ criterionIds }) =>
						criterionIds.includes(id),
					),
				)
			: [];
	const verificationRequired =
		latest && toVerify.length
			? { attemptRef: latest.id, criterionIds: toVerify }
			: null;
	const { capabilities, readRevision } = readOptions(
		allowed,
		allAttempts,
		open,
		!!verificationRequired,
	);
	const shownChecks = verificationRequired ? verificationChecks : checks;
	const attempts = allAttempts
		.filter(
			(attempt) => matters(attempt, open) || attempt === allAttempts.at(-1),
		)
		.slice(-24)
		.map((attempt) => ({
			ref: attempt.id,
			criterionIds: attempt.step.criterionIds,
			capabilityRef: attempt.step.capabilityRef,
			request: attempt.step.request,
			expectedObservation: attempt.step.expectedObservation,
			outcome: attempt.outcome,
			observed: attempt.observed,
			...(attempt.ownerWorkId !== null && attempt.ownerRevision !== null
				? {
						savedReceipt: {
							ownerWorkId: attempt.ownerWorkId,
							ownerRevision: attempt.ownerRevision,
							resultRef: attempt.resultRef,
						},
					}
				: {}),
			evidenceRefs: attempt.evidenceRefs.filter((ref) => evidenceIds.has(ref)),
		}));
	const configuration = progress.state.configuration;
	const openQuestions = progress.state.questions
		.filter(
			(question) =>
				!question.answeredBy &&
				!question.resolution &&
				!("workConfirmation" in question),
		)
		.map((question) => {
			const canResolve = canResolveGoalQuestion(progress.state, question);
			return {
				ref: question.ref,
				criterionIds: [...question.criterionIds],
				question: question.question,
				canResolve,
				...(canResolve &&
					configuration && { configurationRef: configuration.ref }),
			};
		});
	const previousQuestions = progress.state.questions.flatMap((question) => {
		if (
			question.owner ||
			"workConfirmation" in question ||
			(question.inputSources &&
				!deps.sourcesCurrent(db, progress, question.inputSources))
		)
			return [];
		const answer =
			question.answeredBy &&
			deps.sourcesCurrent(db, progress, [question.answeredBy])
				? deps.sourceText?.(db, question.answeredBy)?.trim()
				: undefined;
		return [
			{
				ref: question.ref,
				criterionIds: [...question.criterionIds],
				missing: question.missing,
				question: question.question,
				status: question.answeredBy
					? ("answered" as const)
					: question.resolution
						? ("resolved" as const)
						: ("pending" as const),
				...(question.blocker && { blocker: question.blocker }),
				...(answer && { answer }),
			},
		];
	});
	const sources = [
		...new Set([
			...(progress.state.sourceRef ? [progress.state.sourceRef] : []),
			...progress.state.questions.flatMap(({ answeredBy }) =>
				answeredBy ? [answeredBy] : [],
			),
			...evidence.flatMap((item) => item.sources ?? []),
			...permits.flatMap(({ scope }) =>
				scope.basis.kind === "message" ? scope.basis.sourceRefs : [],
			),
		]),
	];
	const input: InputContext = {
		sources,
		complete: progress.state.sourceRef !== null,
	};
	const state: Omit<GoalStepContext, "contextId"> = {
		version: 1,
		goal: {
			id: goal.goalId,
			revision: goal.revision,
			desiredState: goal.desiredState,
			sourceRef: progress.state.sourceRef,
		},
		progressVersion: progress.progressVersion,
		...(verificationRequired && { verificationRequired }),
		criteria,
		attempts,
		...(progress.state.recheck?.length
			? { recheck: progress.state.recheck.filter((id) => open.has(id)) }
			: {}),
		evidence: evidence.map(({ ref, version, summary, dependency }) => ({
			...(dependency
				? {
						origin: dependency.origin,
						reason: dependency.reason,
						criterionIds: [...dependency.criterionIds],
					}
				: {}),
			ref,
			version,
			summary,
		})),
		capabilities: capabilities.map(({ ref, description, allowedScope }) => ({
			ref,
			description,
			allowedScope,
		})),
		watches: watches.map(({ ref, condition, dueAtMs }) => ({
			ref,
			condition,
			dueAtMs,
		})),
		checks: shownChecks.map(({ ref, description, criterionIds }) => ({
			ref,
			description,
			criterionIds,
		})),
		...(configuration && {
			configuration: { ref: configuration.ref, summary: configuration.summary },
		}),
		openQuestions,
		...(previousQuestions.length && { previousQuestions }),
		reviewRequired: needsReview(progress, allAttempts),
	};
	const control = deps.goals.goalScopeControlInTransaction(
		db,
		access,
		progress.ledgerScope,
	);
	const editAvailability =
		editPermit && deps.nowMs < analysisUntil
			? {
					workspaceRef: editPermit.scope.workspaceRef,
					permittedPaths: [...editPermit.scope.writablePaths],
					notBeforeMs: analysisUntil,
					reason: "初回分析の期限までの保留。本人の変更許可は保存済み。",
				}
			: null;
	const context: GoalStepContext = {
		...state,
		...(editAvailability && {
			editAvailability: { ...editAvailability, nowMs: deps.nowMs },
		}),
		contextId: goalDigest([
			progress.principal,
			progress.ledgerScope,
			state,
			permits.map(({ id, revision }) => [id, revision]),
			capabilities,
			watches,
			input,
			control?.generation,
			...(deps.controlVersion ? [deps.controlVersion] : []),
			editAvailability,
			evidence.map(({ digest }) => digest),
		]),
	};
	// A new owner receipt is a result of this work, not a new document for repeating it.
	// The model's bounded history omits older attempts, so use the full list here.
	const results = new Set(
		allAttempts.flatMap(({ evidenceRefs }) => evidenceRefs),
	);
	return {
		context,
		input,
		workInputs: evidence
			.filter(({ ref }) => ref !== originRef && !results.has(ref))
			.map(({ ref, version, digest }) => goalDigest([ref, version, digest])),
		readRevision,
		ordinaryWorkspace: permits.some(({ scope }) => scope.version === 2),
		capabilities,
		permitScopes: permits.map(permitScopeDigest),
		watches,
		controlGeneration: control?.generation ?? 0,
	};
}
