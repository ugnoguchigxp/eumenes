import { z } from "zod";
import {
	affectedByEvaluation,
	broadEvaluationPath,
	evaluateUpdate,
	finding,
	findingRecheck,
	type Evaluation,
	type EvaluationSource,
	type ProjectFinding,
} from "../../domains/projects";
import { sha256Hex } from "../../infrastructure/digest";
import {
	isDependencyLockfile,
	sourceView,
	symbolViews,
	type SourceFile,
} from "./preparation-source";

const assessment = z.strictObject({
	rechecked: z.array(findingRecheck).max(40),
	newFindings: z
		.array(
			finding.omit({
				id: true,
				state: true,
				revision: true,
				digest: true,
				review: true,
			}),
		)
		.max(12),
});

export async function assessPreparation(input: {
	prior: Evaluation | null;
	source: EvaluationSource;
	delta: { paths: string[]; uncertain: boolean };
	selected: string[];
	sampled: string[];
	sources: ReadonlyMap<string, SourceFile>;
	versions?: Readonly<Record<string, string>>;
	invoke(
		role: string,
		data: unknown,
		schema: typeof assessment,
	): Promise<z.infer<typeof assessment>>;
}) {
	const { prior, source, delta, selected, sampled, sources } = input;
	const relevant = new Set(selected);
	const related = (evaluation: Evaluation): ProjectFinding[] =>
		evaluation.findings
			.filter((item) => affectedByEvaluation(item, relevant))
			.slice(0, 40)
			.map((item) =>
				item.state === "out_of_scope" ||
				[item.path, ...item.dependencies].every((path) => sources.has(path))
					? item
					: { ...item, state: "recheck" },
			);
	if (
		prior?.source?.basis === source.basis &&
		!delta.uncertain &&
		!delta.paths.length
	) {
		return {
			update: { previous: prior.stamp, snapshot: prior, changes: [] },
			related: related(prior),
			changed: false,
		};
	}
	const scope = { ...prior?.scope };
	const previousObserved = prior?.source?.observed ?? prior?.scope ?? {};
	const currentObserved = { ...previousObserved };
	for (const path of sampled) {
		const content = sources.get(path);
		if (content) currentObserved[path] = content.digest;
		else delete currentObserved[path];
	}
	const changed = new Set([
		...sampled.filter(
			(path) =>
				Object.hasOwn(previousObserved, path) &&
				previousObserved[path] !== currentObserved[path],
		),
		...delta.paths.filter(
			(path) =>
				!Object.hasOwn(previousObserved, path) ||
				previousObserved[path] !== sources.get(path)?.digest,
		),
	]);
	const uncertain = delta.uncertain || !!(prior && !prior.source);
	const broad = uncertain || [...changed].some(broadEvaluationPath);
	const impacted = (prior?.findings ?? []).filter(
		(item) =>
			item.state !== "out_of_scope" &&
			(broad ||
				affectedByEvaluation(item, changed) ||
				(item.state === "recheck" && affectedByEvaluation(item, relevant))),
	);
	const pending = new Set([...(prior?.pending ?? []), ...changed]);
	const areas = new Set([...changed, ...(broad || !prior ? selected : [])]);
	const requested = new Set([
		...areas,
		...impacted.flatMap(({ path, dependencies }) => [path, ...dependencies]),
	]);
	const candidates = [...sources.values()]
		.filter(
			({ path }) =>
				!isDependencyLockfile(path) &&
				(requested.has(path) || pending.has(path)),
		)
		.map((file) => {
			const rows = sourceView(file, 3200);
			return { file, rows, complete: rows.length === file.lines.length };
		});
	const acceptedFiles = candidates
		.filter(
			({ file, rows, complete }) =>
				rows.length && (requested.has(file.path) || complete),
		)
		.slice(0, 30);
	const originals = acceptedFiles.map(({ file, rows, complete }) => ({
		path: file.path,
		rows,
		complete,
		locations: impacted
			.filter(({ path, symbol }) => path === file.path && symbol)
			.slice(0, 4)
			.flatMap(({ symbol }) => symbolViews(file, symbol))
			.slice(0, 4),
	}));
	const complete = new Set(
		originals.filter((file) => file.complete).map(({ path }) => path),
	);
	const available = new Map(
		acceptedFiles.map(({ file }) => [file.path, file.digest]),
	);
	const currentIssues = impacted
		.filter(
			({ path, dependencies }) =>
				complete.has(path) &&
				dependencies.every((dependency) => complete.has(dependency)),
		)
		.slice(0, 40);
	const inspected = new Map(
		[...available].filter(([path]) => areas.has(path) || pending.has(path)),
	);
	const observed =
		currentIssues.length || inspected.size
			? await input.invoke(
					"Assess only the supplied original code. For an existing finding return still_present if the original defect persists, resolved if the supplied originals demonstrate the fix, and insufficient_evidence otherwise. Report new defects only in the supplied review paths. Cite the original path and symbol. Do not expand the implementation scope.",
					{
						changed: [...changed].slice(0, 100),
						reviewPaths: [...inspected.keys()],
						sharedContractsChanged: broad,
						versions: input.versions,
						impacted: currentIssues,
						originals,
					},
					assessment,
				)
			: { rechecked: [], newFindings: [] };
	for (const path of areas) pending.add(path);
	for (const path of changed) if (!sources.has(path)) delete scope[path];
	for (const path of complete)
		if (
			inspected.has(path) ||
			currentIssues.some(
				(item) => item.path === path || item.dependencies.includes(path),
			)
		) {
			scope[path] = available.get(path)!;
			pending.delete(path);
		}
	const update = evaluateUpdate(
		prior,
		scope,
		source.revision,
		observed.rechecked.filter(({ id }) =>
			currentIssues.some((item) => item.id === id),
		),
		observed.newFindings
			.filter(
				({ path, dependencies }) =>
					inspected.has(path) &&
					dependencies.every((dependency) => sampled.includes(dependency)),
			)
			.map((item) => ({
				...item,
				id:
					"F" +
					sha256Hex(JSON.stringify([item.path, item.symbol, item.text]))
						.slice(0, 15)
						.toUpperCase(),
			})),
		{
			source: { ...source, observed: currentObserved },
			paths: changed,
			uncertain,
			inspected,
			pending: [...pending].sort(),
		},
	);
	return {
		update,
		related: related(update.snapshot),
		changed: changed.size > 0 || uncertain,
	};
}
