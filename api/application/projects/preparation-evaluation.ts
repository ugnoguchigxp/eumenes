import { z } from "zod";
import {
	affectedByEvaluation,
	broadEvaluationPath,
	changedEvaluationPaths,
	evaluateUpdate,
	finding,
	type Evaluation,
	type ProjectFinding,
} from "../../domains/projects";
import { sha256Hex } from "../../infrastructure/digest";
import { sourceView, type SourceFile } from "./preparation-source";

const assessment = z.strictObject({
	rechecked: z
		.array(
			z.strictObject({
				id: z.string(),
				confirmed: z.boolean(),
				observation: z.string().trim().min(1).max(1800),
			}),
		)
		.max(40),
	newFindings: z
		.array(
			finding.omit({ id: true, state: true, revision: true, digest: true }),
		)
		.max(12),
});

export async function assessPreparation(input: {
	prior: Evaluation | null;
	revision: string;
	selected: string[];
	sampled: string[];
	sources: ReadonlyMap<string, SourceFile>;
	invoke(
		role: string,
		data: unknown,
		schema: typeof assessment,
	): Promise<z.infer<typeof assessment>>;
}) {
	const { prior, revision, selected, sampled, sources } = input;
	const scope = { ...prior?.scope };
	for (const path of sampled) {
		const original = sources.get(path);
		if (original) scope[path] = original.digest;
		else delete scope[path];
	}
	const changed = new Set(changedEvaluationPaths(prior, scope));
	const relevant = new Set(selected);
	const broad = [...changed].some(broadEvaluationPath);
	const impacted = (prior?.findings ?? []).filter(
		(item) =>
			broad ||
			affectedByEvaluation(item, changed) ||
			(item.state === "recheck" && affectedByEvaluation(item, relevant)),
	);
	const requested = new Set([
		...changed,
		...impacted.flatMap(({ path, dependencies }) => [path, ...dependencies]),
	]);
	const originals = [...sources.values()]
		.filter(({ path }) => broad || requested.has(path))
		.slice(0, 30)
		.map((file) => ({ path: file.path, rows: sourceView(file, 3200) }))
		.filter(({ rows }) => rows.length);
	const available = new Set(originals.map(({ path }) => path));
	const currentIssues = impacted.filter(({ path }) => available.has(path));
	const observed =
		currentIssues.length ||
		originals.some(({ path }) => broad || changed.has(path))
			? await input.invoke(
					"Recheck each supplied existing finding using the supplied original code. Separately identify new defects in the changed area or shared contracts. Omit rechecks where proof is missing. Cite the original path and symbol. Do not expand the implementation scope.",
					{ changed: [...changed], impacted: currentIssues, originals },
					assessment,
				)
			: { rechecked: [], newFindings: [] };
	const update = evaluateUpdate(
		prior,
		scope,
		revision,
		observed.rechecked.filter(({ id }) =>
			currentIssues.some((item) => item.id === id),
		),
		observed.newFindings
			.filter(({ path }) => available.has(path))
			.map((item) => ({
				...item,
				dependencies: item.dependencies.filter((path) => sources.has(path)),
				id:
					"F" +
					sha256Hex(JSON.stringify([item.path, item.symbol, item.text]))
						.slice(0, 15)
						.toUpperCase(),
			})),
	);
	const related: ProjectFinding[] = update.snapshot.findings
		.filter((item) => affectedByEvaluation(item, relevant))
		.slice(0, 40)
		.map((item) =>
			sources.has(item.path) ? item : { ...item, state: "recheck" },
		);
	return { update, related };
}
