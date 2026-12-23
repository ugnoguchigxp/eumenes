import { z } from "zod";
import {
	broadEvaluationPath,
	requirement,
	type PreparationInput,
} from "../../domains/projects";
import {
	isLockfile,
	isDependencyLockfile,
	sourceView,
	symbolIn,
	symbolName,
	symbolViews,
	type PreparationSource,
	type SourceFile,
} from "./preparation-source";
import { packageSources, publicVersions } from "./preparation-versions";
import {
	issuedPublicTopics,
	publicVersionPattern,
} from "./public-research-topics";

const pathList = z.array(z.string().min(1).max(300)).max(30);
const small = z.string().trim().min(1).max(1800);
const selection = z.strictObject({ prefixes: pathList, files: pathList });
const fact = z.strictObject({
	source: z.string(),
	symbol: z.string().max(160),
	start: z.int().positive(),
	end: z.int().positive(),
	quote: z.string().trim().min(1).max(360),
	fact: small,
});
const foundFacts = z.strictObject({
	facts: z.array(fact).max(40),
	unknowns: z.array(small).max(16),
});
const investigation = z.strictObject({
	requirements: z
		.array(
			requirement.omit({ id: true, excerpt: true }).required({ kind: true }),
		)
		.min(1)
		.max(24),
	...foundFacts.shape,
	locations: z
		.array(
			z.strictObject({
				path: z.string().max(300),
				symbol: z.string().max(160),
			}),
		)
		.max(8),
	external: z
		.array(
			z.strictObject({
				topic: z.string().max(160).nullable(),
				reason: small,
				required: z.boolean(),
				target: z
					.union([
						z.strictObject({
							version: z.string().regex(publicVersionPattern),
							source: z.string(),
						}),
						z.literal("unconfirmed"),
					])
					.nullish(),
			}),
		)
		.max(4),
});

export type InvokePreparation = <T>(
	instruction: string,
	data: unknown,
	schema: z.ZodType<T>,
) => Promise<T>;
export type ExternalNeed = {
	topic: string | null;
	reason: string;
	required: boolean;
	version?: string | null;
};
type Excerpt = {
	ref: string;
	path: string;
	rows: ReturnType<typeof sourceView>;
};
type RequestExcerpt = { ref: string; input: string; excerpt: string };
type Message = { id: string; text: string };

async function selectSources(
	source: PreparationSource,
	invoke: InvokePreparation,
	messages: Message[],
	previous: unknown,
) {
	if (source.compact)
		return source.first.filter((path) => !isDependencyLockfile(path));
	const related = await invoke(
		"Choose relevant source files or exact inventory prefixes covering rules, implementation, callers and tests. Use supplied paths and prefixes, including exact file paths named in the request. Inspect existing behavior before planning.",
		{
			messages,
			previous,
			inventory: source.first,
			prefixes: source.descriptions,
		},
		selection,
	);
	const nearby = source.list([...related.prefixes, ...related.files]);
	const incomplete =
		related.prefixes.length ||
		related.files.some((path) => !source.first.includes(path));
	const choose =
		nearby.length && incomplete
			? await invoke(
					"Choose exact file paths needed to understand current behavior, constraints and tests. Use only the supplied file names.",
					{ messages, files: nearby, basics: source.basics },
					selection,
				)
			: related;
	return [...new Set([...source.basics, ...choose.files, ...related.files])]
		.filter((path) => source.has(path) && !isDependencyLockfile(path))
		.slice(0, 24);
}

const normalize = (value: string) => value.trim().replace(/\s+/gu, " ");

function verifyFacts(
	facts: z.infer<typeof fact>[],
	excerpts: Excerpt[],
	files: ReadonlyMap<string, SourceFile>,
) {
	const unknowns: string[] = [];
	const internal = facts.flatMap(
		({ source, symbol, start, end, quote, fact }, index) => {
			const excerpt = excerpts.find(({ ref }) => ref === source);
			const rows =
				excerpt?.rows.filter(([line]) => start <= line && line <= end) ?? [];
			const evidence = rows.map(([, text]) => text).join("\n");
			if (
				!excerpt ||
				start > end ||
				end - start > 16 ||
				rows.length !== end - start + 1 ||
				!normalize(evidence).includes(normalize(quote)) ||
				(symbol && !symbolIn(evidence, symbol))
			) {
				unknowns.push(
					`${source} の行 ${start}–${end} は原典と照合できませんでした。`,
				);
				return [];
			}
			return [
				{
					id: "I" + (index + 1),
					path: excerpt.path,
					symbol,
					start,
					end,
					quote,
					fact,
					digest: files.get(excerpt.path)!.digest,
				},
			];
		},
	);
	return { internal, unknowns };
}

function studyOriginals(
	invoke: InvokePreparation,
	input: PreparationInput,
	requirementSources: RequestExcerpt[],
	excerpts: Excerpt[],
	versions: Record<string, string>,
	messages: Message[],
) {
	const publicTopics = issuedPublicTopics(versions);
	const sources = z.enum(requirementSources.map(({ ref }) => ref));
	return invoke(
		[
			"Report verified source observations with an issued excerpt ref, exact start and end rows up to 17 lines, and a brief verbatim quote in that range. Use an exact symbol present in those rows, or an empty symbol for prose or structural evidence. Keep unconfirmed claims in unknowns.",
			"If relevant code is beyond the supplied rows, return locations requesting an exact path already in the excerpts and a symbol to locate. Use [] if the available rows suffice.",
			"Extract each user requirement using an issued requirementSources ID. The host attaches the original passage. An implementation outcome is a required property, behavior or artifact of the resulting work. Research, the choice of coding agent, plan presentation, the approval wait, edit/verify/repair steps, and specified verification commands are workflow or evidence constraints. Group repeated descriptions and retain each observable outcome. For a prepare or plan goal, preserve the expected contents of that deliverable. Use originalRequest to preserve prohibitions and priorities.",
			"Report external evidence needs even when externalResearch is local_only. Select each supplied topic that answers a concrete part of the user's question, or null for a question no listed topic covers. Record why and whether the outcome depends on it. A default behavior and the command or API needed to change it are different questions. Report [] only when no external evidence is needed. An explicit requirement to check a primary source is a required need. A missing version or search permission can leave a required need unresolved.",
			"For an expressly requested public target version different from the current version, supply target.version as the exact major.minor.patch and target.source as the issued Q ID containing that exact target. Use target: unconfirmed if the request needs a target version and it cannot be established. Use null or omit target if the current version is the requested scope. Keep separate needs for distinct versions.",
		].join("\n"),
		{
			messages,
			requirementSources,
			originalRequest: input.original?.text,
			goal: input.choice.goal,
			excerpts,
			publicTopics,
			externalResearch: input.choice.externalResearch ?? "when_needed",
		},
		investigation
			.extend({
				requirements: z
					.array(
						investigation.shape.requirements.element.extend({
							source: sources,
						}),
					)
					.min(1)
					.max(24),
				facts: z
					.array(
						fact.extend({ source: z.enum(excerpts.map(({ ref }) => ref)) }),
					)
					.max(40),
				external: z
					.array(
						investigation.shape.external.element.extend({
							topic: z.enum(publicTopics.map(({ ref }) => ref)).nullable(),
							target: z
								.union([
									z.strictObject({
										version: z.string().regex(publicVersionPattern),
										source: sources,
									}),
									z.literal("unconfirmed"),
								])
								.nullish(),
						}),
					)
					.max(4),
			})
			.refine(
				({ requirements }) =>
					requirements.some(
						({ kind, mandatory }) => kind === "outcome" && mandatory,
					),
				{
					path: ["requirements"],
					message:
						"Keep at least one mandatory outcome for the requested deliverable.",
				},
			),
	);
}

export async function investigatePreparation(
	source: PreparationSource,
	input: PreparationInput,
	invoke: InvokePreparation,
	messages: Message[],
	requirementSources: RequestExcerpt[],
	delta: Awaited<ReturnType<PreparationSource["changes"]>>,
) {
	const selected = await selectSources(
		source,
		invoke,
		messages,
		input.previous?.payload.plan,
	);
	const { manifests, metadata } = packageSources(source, selected);
	const broad = delta.uncertain || delta.paths.some(broadEvaluationPath);
	const relatedPaths = (input.evaluation?.findings ?? [])
		.filter(
			({ path, dependencies }) =>
				broad ||
				[path, ...dependencies].some(
					(file) => selected.includes(file) || delta.paths.includes(file),
				),
		)
		.flatMap(({ path, dependencies }) => [path, ...dependencies]);
	const sampled = [
		...new Set([
			...selected,
			...metadata,
			...delta.paths.filter(broadEvaluationPath),
			...relatedPaths,
			...delta.paths,
			...(input.evaluation?.pending ?? []),
			...Object.keys(input.evaluation?.scope ?? {}),
		]),
	].slice(0, 100);
	const allowed = new Map<string, SourceFile>();
	for (const path of sampled) {
		const file = await source.read(path);
		if (file) allowed.set(path, file);
	}
	const excerpts = selected.flatMap((path, index): Excerpt[] => {
		const file = allowed.get(path);
		if (!file) return [];
		const rows = sourceView(file, 4200);
		return rows.length ? [{ ref: "S" + (index + 1), path, rows }] : [];
	});
	if (!excerpts.length)
		throw new Error("project_preparation_reference_invalid");
	const versions = publicVersions(allowed, manifests, metadata);
	const inspected = await studyOriginals(
		invoke,
		input,
		requirementSources,
		excerpts,
		versions,
		messages,
	);
	const focus = inspected.locations.flatMap(
		({ path, symbol }, index): Excerpt[] => {
			const issued = excerpts.find((item) => item.path === path);
			if (!issued || !symbolName.test(symbol)) return [];
			return symbolViews(
				allowed.get(path)!,
				symbol,
				issued.rows.at(-1)![0],
			).map((rows, window) => ({
				ref: `S${excerpts.length + index + 1}_${window + 1}`,
				path,
				rows,
			}));
		},
	);
	const followup = focus.length
		? await invoke(
				"Use the additional source windows to report relevant new facts and unknowns. Use exact issued excerpt refs, exact start and end rows up to 17 lines and a short verbatim quote. Use an exact symbol present in the cited rows, or an empty symbol for prose or structural evidence.",
				{ messages, focus },
				foundFacts.extend({
					facts: z
						.array(fact.extend({ source: z.enum(focus.map(({ ref }) => ref)) }))
						.max(40),
				}),
			)
		: { facts: [], unknowns: [] };
	const facts = [...inspected.facts, ...followup.facts];
	const { internal, unknowns } = verifyFacts(
		facts,
		[...excerpts, ...focus],
		allowed,
	);
	if (!internal.length)
		throw new Error("project_preparation_reference_invalid");
	const requirements = inspected.requirements.map((item, i) => {
		const evidence = requirementSources.find(({ ref }) => ref === item.source)!;
		return {
			...item,
			id: "R" + (i + 1),
			source: evidence.input,
			excerpt: evidence.excerpt.trim(),
		};
	});
	const externalNeeds: ExternalNeed[] = inspected.external.map(
		({ target, ...need }) => {
			if (target == null) return need;
			if (target === "unconfirmed") return { ...need, version: null };
			const excerpt = requirementSources.find(
				({ ref }) => ref === target.source,
			)?.excerpt;
			const versions = excerpt?.match(
				/(?<![.\d])\d+\.\d+\.\d+(?!\d|\.\d|[-+][\da-z])/gi,
			);
			return {
				...need,
				version: versions?.includes(target.version) ? target.version : null,
			};
		},
	);
	return {
		selected,
		sampled,
		allowed,
		versions,
		requirements,
		internal: internal.slice(0, 50),
		externalNeeds,
		unknowns: [
			...new Set([
				...metadata
					.filter((path) => isLockfile(path) && !allowed.has(path))
					.map((path) => {
						const limit = source.readLimit(path);
						return limit
							? `${path} が読取り上限の ${limit / 1024} KiB を超えているため、解決版を確認できませんでした。`
							: `${path} を読み取れず、解決版を確認できませんでした。`;
					}),
				...inspected.unknowns,
				...followup.unknowns,
				...unknowns,
			]),
		],
	};
}
