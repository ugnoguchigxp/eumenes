import { z } from "zod";
import type { ProjectPlan } from "./contracts";
import { digestOf, validatePlan } from "./plan";

import { projectAssignee } from "./preparation-contracts";

const summaryText = z.string().trim().min(1).max(3000);
const identifier = z.string().regex(/^[A-Z][A-Z0-9_-]{0,39}$/);
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const path = z.string().min(1).max(300);
export const requirement = z.strictObject({
	id: identifier,
	source: z.uuid(),
	excerpt: summaryText,
	condition: summaryText,
	kind: z.enum(["outcome", "constraint"]).optional(),
	mandatory: z.boolean(),
});
export const finding = z.strictObject({
	id: identifier,
	path,
	symbol: z.string().max(160),
	text: summaryText,
	review: summaryText.optional(),
	state: z.enum(["open", "resolved", "recheck", "out_of_scope"]),
	revision: z.string(),
	digest: fingerprint,
	dependencies: z.array(path).max(24),
});
export type ProjectFinding = z.infer<typeof finding>;
export const findingRecheck = z.strictObject({
	id: identifier,
	verdict: z.enum(["still_present", "resolved", "insufficient_evidence"]),
	observation: summaryText,
});
export const preparationEvidenceVersion = 2;
export const preparationDocument = z.strictObject({
	evidenceVersion: z.literal(preparationEvidenceVersion).optional(),
	sourceRevision: z.string(),
	basis: fingerprint,
	scope: z.array(path).max(100),
	requirements: z.array(requirement).min(1).max(32),
	internal: z
		.array(
			z.strictObject({
				id: identifier,
				path,
				symbol: z.string().max(160),
				start: z.int().positive(),
				end: z.int().positive(),
				digest: fingerprint,
				quote: summaryText.optional(),
				fact: summaryText,
			}),
		)
		.min(1)
		.max(50),
	external: z
		.array(
			z.strictObject({
				id: identifier,
				url: z.url(),
				heading: summaryText,
				version: summaryText,
				versionEvidence: summaryText.optional(),
				topic: summaryText.optional(),
				required: z.boolean().optional(),
				observedOn: z.string(),
				fact: summaryText,
			}),
		)
		.max(12),
	externalStatus: summaryText,
	assessment: z.array(finding).max(50),
	design: summaryText,
	decisions: z
		.array(
			z.strictObject({
				id: identifier,
				text: summaryText,
				basis: z.array(identifier).min(1).max(25),
			}),
		)
		.min(1)
		.max(24),
	outside: z.array(summaryText).max(20),
	unknowns: z.array(summaryText).max(24),
	instruction: z.string().trim().min(1).max(7500),
});
export type PreparationDocument = z.infer<typeof preparationDocument>;
export type EvaluationSource = {
	revision: string;
	basis: string;
	local: string[];
	directory?: Record<string, string>;
	observed?: Record<string, string>;
};
export type Evaluation = {
	stamp: string;
	scope: Record<string, string>;
	findings: ProjectFinding[];
	source?: EvaluationSource;
	pending?: string[];
};
export type EvaluationUpdate = {
	previous: string | null;
	snapshot: Evaluation;
	changes: ProjectFinding[];
};

export function validatePreparation(value: unknown) {
	const preparation = preparationDocument.parse(value);
	const refs = [
		...preparation.requirements,
		...preparation.internal,
		...preparation.external,
		...preparation.assessment,
		...preparation.decisions,
	].map(({ id }) => id);
	if (
		new Set(refs).size !== refs.length ||
		!preparation.requirements.some(
			({ mandatory, kind }) => mandatory && kind !== "constraint",
		) ||
		preparation.internal.some(({ end, start }) => start > end) ||
		preparation.decisions.some(({ id, basis }) =>
			basis.some(
				(ref) =>
					ref === id ||
					!refs.includes(ref) ||
					preparation.decisions.some((d) => d.id === ref),
			),
		)
	)
		throw new Error("project_preparation_invalid");
	return preparation;
}

export function validatePreparedPlan(
	raw: unknown,
	preparation: PreparationDocument,
	assignee: z.infer<typeof projectAssignee>,
) {
	const plan = validatePlan(raw);
	const outcomes = new Map(
		preparation.requirements
			.filter((r) => r.kind !== "constraint")
			.map((item) => [item.id, item]),
	);
	const supportedChecks = new Set(
		plan.tasks
			.filter(({ mode, checks }) => mode === "verify" && checks?.length)
			.flatMap(({ conditions }) => conditions),
	);
	if (
		plan.preparation ||
		plan.conditions.some(
			({ id, verification }) =>
				!outcomes.has(id) ||
				(verification !== "external" && !supportedChecks.has(id)),
		) ||
		[...outcomes.values()].some(
			({ id, mandatory }) =>
				mandatory && !plan.conditions.some((c) => c.id === id),
		) ||
		plan.tasks.some(
			(task, index) =>
				task.assignee !== assignee ||
				(index > 0 && !task.after.includes(plan.tasks[index - 1]!.id)),
		)
	)
		throw new Error("project_plan_invalid");
	for (const delegation of plan.delegations) {
		const checks = plan.tasks.filter((task) =>
			delegation.verificationTasks?.includes(task.id),
		);
		if (
			!checks.length ||
			checks.some((check) => {
				const ancestors = new Set(check.after);
				for (const id of ancestors)
					for (const dependency of plan.tasks.find((task) => task.id === id)!
						.after)
						ancestors.add(dependency);
				const edits = plan.tasks.filter(
					(task) =>
						ancestors.has(task.id) &&
						delegation.tasks.includes(task.id) &&
						task.mode === "edit" &&
						check.conditions.every((condition) =>
							task.conditions.includes(condition),
						),
				);
				return (
					edits.length !== 1 ||
					!check.conditions.every((condition) =>
						delegation.conditions?.includes(condition),
					)
				);
			})
		)
			throw new Error("project_plan_invalid");
	}
	return {
		...plan,
		conditions: plan.conditions.map(({ id, verification }) => {
			const requirement = outcomes.get(id)!;
			return {
				id,
				text: requirement.condition,
				verification: verification ?? "host",
				mandatory: requirement.mandatory,
			};
		}),
	};
}

export function changedEvaluationPaths(
	previous: Evaluation | null,
	scope: Record<string, string>,
) {
	const requests = new Set([
		...Object.keys(previous?.scope ?? {}),
		...Object.keys(scope),
	]);
	return [...requests].filter((path) => previous?.scope[path] !== scope[path]);
}

export const broadEvaluationPath = (file: string) =>
	/(?:^|\/)(?:contracts?\/|(?:package(?:-lock)?\.json|bun\.lockb?|pnpm-lock\.yaml|yarn\.lock|tsconfig\.json|AGENTS\.md|[^/]*(?:contracts|migration)[^/]*\.[a-z]+)$)/i.test(
		file,
	);

export function affectedByEvaluation(
	{ path, dependencies }: Pick<ProjectFinding, "path" | "dependencies">,
	paths: ReadonlySet<string>,
) {
	return (
		paths.has(path) || dependencies.some((dependency) => paths.has(dependency))
	);
}

export function evaluateUpdate(
	previous: Evaluation | null,
	scope: Record<string, string>,
	revision: string,
	resolved: z.infer<typeof findingRecheck>[],
	newFindings: Array<Omit<ProjectFinding, "state" | "revision" | "digest">>,
	delta?: {
		source: EvaluationSource;
		paths: ReadonlySet<string>;
		uncertain: boolean;
		pending?: string[];
		inspected?: ReadonlyMap<string, string>;
	},
): EvaluationUpdate {
	const changed =
		delta?.paths ?? new Set(changedEvaluationPaths(previous, scope));
	const broad = delta?.uncertain || [...changed].some(broadEvaluationPath);
	const old = previous?.findings ?? [];
	const existing = old.map((item) => {
		if (item.state === "out_of_scope") return item;
		const checked = resolved.find(({ id }) => id === item.id);
		if (
			!broad &&
			!affectedByEvaluation(item, changed) &&
			!(checked && item.state === "recheck")
		)
			return item;
		const digest = scope[item.path];
		const verified =
			checked && digest && checked.verdict !== "insufficient_evidence";
		return {
			...item,
			state: verified
				? checked.verdict === "resolved"
					? ("resolved" as const)
					: ("open" as const)
				: ("recheck" as const),
			...(verified ? { revision, digest, review: checked.observation } : {}),
		};
	});
	const findings = [
		...existing,
		...newFindings.flatMap((item) => {
			const digest = delta?.inspected
				? delta.inspected.get(item.path)
				: broad || changed.has(item.path)
					? scope[item.path]
					: undefined;
			if (
				!digest ||
				existing.some(
					(prior) =>
						prior.id === item.id ||
						(prior.path === item.path &&
							prior.symbol === item.symbol &&
							prior.text === item.text),
				)
			)
				return [];
			return [
				{
					...item,
					revision,
					digest,
					state: "open" as const,
				},
			];
		}),
	];
	const pending = delta?.pending ?? previous?.pending;
	const snapshot = {
		stamp: digestOf([
			scope,
			findings,
			delta?.source ?? previous?.source,
			pending,
		]),
		scope,
		findings,
		source: delta?.source ?? previous?.source,
		pending,
	};
	return {
		previous: previous?.stamp ?? null,
		snapshot,
		changes: findings.filter(
			(item) => !old.some((prior) => digestOf(prior) === digestOf(item)),
		),
	};
}

export function planningCanStart(
	payload: ProjectPlan,
	now: number,
	generation: number,
) {
	const ref = payload.preparation;
	return (
		!ref ||
		(ref.goal === "implementation" &&
			now < ref.expiresAt &&
			ref.contactGeneration === generation)
	);
}
