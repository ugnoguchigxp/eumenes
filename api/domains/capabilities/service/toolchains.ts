import type { Database } from "bun:sqlite";
import { get, retainedDefinition } from "../repository";
import { zSchema } from "./schema";
import { createArtifacts } from "./artifacts";
import { indexSearch, validateToolchain } from "./registry";
import {
	producersInTransaction,
	producesInTransaction,
	resourceKindsInTransaction,
} from "./resource-kinds";
import {
	artifactInTransaction,
	bindingInTransaction as storedBindingInTransaction,
} from "./documents";
import {
	dot,
	packVector,
	unpackVector,
	vectorSpaceKey,
} from "../../../infrastructure/vector";
import { textChunks } from "../../../infrastructure/text-chunks";
import {
	hash,
	readToolParameters,
	readToolRevisionId,
	READ_TOOLS,
	validators,
	type FixedDefinition,
	type FixedDocument,
	type BindingV1,
	type ToolchainCard,
	type VectorSpace,
} from "../contracts";

export { dot, packVector, unpackVector, vectorSpaceKey };
/** The passages a toolchain is found by: its purpose, use cases and example requests. */
export function toolchainPassages(d: FixedDefinition) {
	return [
		`${d.title}: ${d.summary}`,
		...d.useWhen,
		...(d.examples ?? []),
	].flatMap(textChunks);
}

/**
 * The search's slots by kind (the toolchain search and choice design, section 3): the dedicated toolchains closest
 * to the request, and pipelines and general toolchains of their own, those within `near` of the closest candidate.
 */
export const CANDIDATE_SLOTS = {
	dedicated: 3,
	pipeline: 2,
	general: 2,
	near: 0.05,
} as const;
type Slots = {
	dedicated: number;
	pipeline: number;
	general: number;
	near: number;
};
type CandidateKind = "dedicated" | "pipeline" | "general";

/** Trigram FTS5 query matching 3-character spans of NFKC-normalized text (null when <3 chars). */
function trigramQuery(text: string): string | null {
	const chars = [
		...text.normalize("NFKC").replace(/\s+/g, "").replaceAll("\x00", ""),
	];
	const grams = new Set<string>();
	for (let i = 0; i + 3 <= chars.length; i++)
		grams.add(chars.slice(i, i + 3).join(""));
	if (!grams.size) return null;
	return [...grams].map((g) => `"${g.replaceAll('"', '""')}"`).join(" OR ");
}

/** Keeps up to `slots[kind]` ranked ids per candidate kind, preserving rank order. */
function capByKind(
	ranked: readonly string[],
	kind: (id: string) => CandidateKind,
	slots: Pick<Slots, CandidateKind> = CANDIDATE_SLOTS,
): string[] {
	const used: Record<CandidateKind, number> = {
		dedicated: 0,
		pipeline: 0,
		general: 0,
	};
	return ranked.filter((id) => {
		const k = kind(id);
		if (used[k] >= slots[k]) return false;
		used[k]++;
		return true;
	});
}

/**
 * The conversation's read tools as the search sees them (spec conversation-read-tools-design 2026-10-31 §2.6): in no
 * catalog and with no package, their passages indexed and ranked with the toolchains' (in the dedicated slots).
 */
export const readToolEntries: FixedDefinition[] = READ_TOOLS.map((tool) => ({
	kind: "toolchain",
	id: tool.name,
	revision: tool.revision,
	revisionId: readToolRevisionId(tool),
	hash: "",
	generation: 0,
	title: tool.title,
	summary: tool.description,
	aliases: [],
	tags: [],
	useWhen: tool.useWhen,
	avoidWhen: [],
	dependencies: [],
	examples: tool.examples,
	functionName: tool.name,
}));
const readToolSchemas = new Map(
	READ_TOOLS.map((tool) => [
		readToolRevisionId(tool),
		readToolParameters(tool.name),
	]),
);

/** The most toolchains a naming adds to a search's candidates. */
export const NAMED_MAX = 2;
/** Width-folded, lower-cased, without spaces: full-width letters and spaces fold into the plain ones. */
const nameKey = (text: string) =>
	text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");

/**
 * The toolchains the user named by one of their aliases, newest naming first. A search query is the model's words;
 * the user may have named the assignee a few turns before it (2026-12-05: a request for Claude Code went to the Web
 * app studio, the query having left the name out).
 */
function namedIn(
	mentions: readonly string[],
	active: readonly FixedDefinition[],
): FixedDefinition[] {
	const named: FixedDefinition[] = [];
	for (const text of mentions.map(nameKey)) {
		for (const d of active) {
			if (named.includes(d) || readToolSchemas.has(d.revisionId)) continue;
			if (
				d.aliases.some(
					(alias) =>
						nameKey(alias).length >= 2 && text.includes(nameKey(alias)),
				)
			)
				named.push(d);
		}
		if (named.length >= NAMED_MAX) break;
	}
	return named.slice(0, NAMED_MAX);
}

/** The candidates as cards, in their order: their rank, similarity and whether a past choice suggested them. */
function cardsOf(
	db: Database,
	candidates: readonly FixedDefinition[],
	active: readonly FixedDefinition[],
	similarity: ReadonlyMap<string, number>,
	historical: ReadonlySet<string>,
	ftsRanks?: ReadonlyMap<string, number>,
): ToolchainCard[] {
	const functionOf = new Map(active.map((d) => [d.id, d.functionName!]));
	const producers = producersInTransaction(db);
	return candidates.map((d, i) => ({
		revisionId: d.revisionId,
		id: d.id,
		functionName: d.functionName!,
		title: d.title,
		summary: d.summary,
		useWhen: d.useWhen,
		...(d.avoidWhen.length ? { avoidWhen: d.avoidWhen } : {}),
		...(d.minImpact ? { minImpact: d.minImpact } : {}),
		...(d.general ? { general: true as const } : {}),
		...(producers.has(d.id) ? { produces: producers.get(d.id)! } : {}),
		...(readToolSchemas.has(d.revisionId)
			? {
					execution: "read" as const,
					read: { parameters: readToolSchemas.get(d.revisionId)! },
				}
			: {}),
		redirects: (d.redirects ?? []).flatMap((r) =>
			functionOf.has(r.toolchainId)
				? [
						{
							when: r.when,
							toolchainId: r.toolchainId,
							functionName: functionOf.get(r.toolchainId)!,
						},
					]
				: [],
		),
		score: {
			rank: i + 1,
			ftsRank: ftsRanks?.get(d.id) ?? null,
			similarity: similarity.has(d.revisionId)
				? Number(similarity.get(d.revisionId)!.toFixed(4))
				: null,
			fromHistory: historical.has(d.revisionId),
		},
	}));
}

/** A pipeline by its stored binding, a general toolchain by its definition, any other dedicated. */
export function kindOf(db: Database, d: FixedDefinition): CandidateKind {
	if (d.general) return "general";
	return d.bindingRevisionId &&
		storedBindingInTransaction(db, d.bindingRevisionId)?.document.execution ===
			"pipeline"
		? "pipeline"
		: "dedicated";
}
/**
 * The ranked entries (closest first) each kind's slots take, in the ranked order. Past the closest dedicated ones,
 * an entry farther than `near` from the closest can take no slot, nor can any after it.
 */
function slotted<T>(
	ranked: readonly T[],
	similarityOf: (entry: T) => number,
	kind: (entry: T) => CandidateKind,
	slots: Slots = CANDIDATE_SLOTS,
): T[] {
	const best = ranked[0] ? similarityOf(ranked[0]) : 0;
	const taken: Record<CandidateKind, number> = {
		dedicated: 0,
		pipeline: 0,
		general: 0,
	};
	const out: T[] = [];
	for (const entry of ranked) {
		const far = best - similarityOf(entry) > slots.near;
		if (far && taken.dedicated >= slots.dedicated) break;
		const k = kind(entry);
		if (taken[k] >= slots[k] || (k !== "dedicated" && far)) continue;
		taken[k]++;
		out.push(entry);
	}
	return out;
}
/** The index's passage vectors of one space. */
function indexRows(db: Database, spaceKey: string) {
	return (
		db
			.query(
				"SELECT revision_id,vector FROM capability_toolchain_vectors WHERE space=?",
			)
			.all(spaceKey) as { revision_id: string; vector: Uint8Array }[]
	).map((row) => ({
		revisionId: row.revision_id,
		values: unpackVector(row.vector),
	}));
}
/** Each toolchain's closest passage to the request. */
function similaritiesOf(
	rows: ReturnType<typeof indexRows>,
	values: ArrayLike<number>,
	active: ReadonlyMap<string, FixedDefinition>,
) {
	const similarity = new Map<string, number>();
	for (const row of rows) {
		if (!active.has(row.revisionId) || row.values.length !== values.length)
			continue;
		const score = dot(row.values, values);
		if (
			Number.isFinite(score) &&
			score > (similarity.get(row.revisionId) ?? -Infinity)
		)
			similarity.set(row.revisionId, score);
	}
	return similarity;
}
/** The toolchains the index found, closest first (ties by id). */
function rankBy(
	active: readonly FixedDefinition[],
	similarity: ReadonlyMap<string, number>,
) {
	return active
		.filter((d) => similarity.has(d.revisionId))
		.sort(
			(a, b) =>
				similarity.get(b.revisionId)! - similarity.get(a.revisionId)! ||
				a.id.localeCompare(b.id),
		);
}
/**
 * The search check's ranking (the toolchain search and choice design, section 6): for each past request, by its
 * stored vector and its space's key, the toolchains closest first and those the slots take. The index is read once
 * per space, and each toolchain's kind once.
 */
function rankPastRequests(
	db: Database,
	active: readonly FixedDefinition[],
	queries: ReadonlyArray<{ spaceKey: string; values: ArrayLike<number> }>,
) {
	const byRevision = new Map(active.map((d) => [d.revisionId, d]));
	const kinds = new Map<string, CandidateKind>();
	const kind = (d: FixedDefinition) => {
		if (!kinds.has(d.revisionId)) kinds.set(d.revisionId, kindOf(db, d));
		return kinds.get(d.revisionId)!;
	};
	const spaces = new Map<string, ReturnType<typeof indexRows>>();
	return queries.map((query) => {
		if (!spaces.has(query.spaceKey))
			spaces.set(query.spaceKey, indexRows(db, query.spaceKey));
		const similarity = similaritiesOf(
			spaces.get(query.spaceKey)!,
			query.values,
			byRevision,
		);
		const ranked = rankBy(active, similarity);
		return {
			ranked: ranked.map((d) => d.id),
			offered: slotted(ranked, (d) => similarity.get(d.revisionId)!, kind).map(
				(d) => d.id,
			),
		};
	});
}

type ToolchainSearch = {
	text: string;
	vector?: { space: VectorSpace; values: number[] };
	available: (toolchainId: string) => boolean;
	fromHistory?: string[];
	limit?: number;
	strict?: boolean;
	lexicalFallback?: boolean;
	/** Fill the slots of each kind (`CANDIDATE_SLOTS`) instead of the first `limit`. */
	slots?: true;
	/** Exactly these toolchains and read tools, in this order, without a search. */
	ids?: readonly string[];
	/** Every active toolchain, withdrawn ones too: the exact revision of a work asks for its own card. */
	unselectable?: true;
	/**
	 * The user's recent words, newest first: a toolchain named there by one of its aliases is offered even when the
	 * similarity does not rank it (`NAMED_MAX` at most, first, newest naming first).
	 */
	mentions?: readonly string[];
	/**
	 * Toolchains every search offers, after the found ones, whatever the similarity: the development assignee the
	 * settings name (`development.defaultAgent`). An unavailable one is left out (see `unavailableNamedInTransaction`).
	 */
	standing?: readonly string[];
};

/**
 * Retrieve toolchains by similarity, or use the registered full-text index when requested and no vectors match.
 * Past choices are reference data and never change this similarity. Retrieval only:
 * the conversation model makes the choice.
 */
function candidatesOf(
	db: Database,
	input: ToolchainSearch,
	toolchains: readonly FixedDefinition[],
): ToolchainCard[] {
	const active = [...toolchains, ...readToolEntries].filter((d) =>
		input.available(d.id),
	);
	if (input.ids) {
		const byId = new Map(active.map((d) => [d.id, d]));
		return cardsOf(
			db,
			[...new Set(input.ids)].flatMap((id) => byId.get(id) ?? []),
			active,
			new Map(),
			new Set(),
		);
	}
	const similarity = input.vector
		? similaritiesOf(
				indexRows(db, vectorSpaceKey(input.vector.space)),
				input.vector.values,
				new Map(active.map((d) => [d.revisionId, d])),
			)
		: new Map<string, number>();
	const historical = new Set<string>();
	for (const id of input.fromHistory ?? []) {
		const d = active.find((x) => x.id === id);
		if (d) historical.add(d.revisionId);
	}
	const ranked = rankBy(active, similarity);
	const limit = Math.min(8, Math.max(1, input.limit ?? 4));
	const named = namedIn(input.mentions ?? [], active);
	const standing = (input.standing ?? []).flatMap(
		(id) => active.find((d) => d.id === id) ?? [],
	);
	const withNamed = (found: readonly FixedDefinition[]) => {
		const head = [...named, ...found.filter((d) => !named.includes(d))];
		return [...head, ...standing.filter((d) => !head.includes(d))];
	};
	if (!ranked.length && input.lexicalFallback) {
		const query = trigramQuery(input.text);
		if (!query)
			return cardsOf(db, withNamed([]), active, similarity, historical);
		const activeById = new Map(active.map((d) => [d.id, d]));
		const hits = db
			.query<{ id: string }, [string]>(
				`SELECT i.id FROM capability_search
				JOIN capability_items i ON i.key=capability_search.key
				WHERE capability_search MATCH ? AND i.kind='toolchain'
				ORDER BY bm25(capability_search), i.id`,
			)
			.all(query)
			.map(({ id }) => id)
			.filter((id) => activeById.has(id));
		const ids = input.slots
			? capByKind(
					hits,
					(id) => kindOf(db, activeById.get(id)!),
					CANDIDATE_SLOTS,
				)
			: hits.slice(0, limit);
		return cardsOf(
			db,
			withNamed(ids.map((id) => activeById.get(id)!)),
			active,
			similarity,
			historical,
			new Map(hits.map((id, index) => [id, index + 1])),
		);
	}
	// Preserve the existing all-capability fallback when embeddings are unavailable.
	const candidates = similarity.size
		? input.slots
			? slotted(
					ranked,
					(d) => similarity.get(d.revisionId)!,
					(d) => kindOf(db, d),
					CANDIDATE_SLOTS,
				)
			: ranked.slice(0, limit)
		: input.strict
			? []
			: // Every available toolchain; the read tools are found by similarity only.
				active.filter((d) => !readToolSchemas.has(d.revisionId));
	return cardsOf(db, withNamed(candidates), active, similarity, historical);
}

export function createToolchains(
	closure: (db: Database, revisionId: string) => FixedDefinition[],
	now: () => number,
) {
	function activeInTransaction(db: Database) {
		const rows = db
			.query(
				"SELECT active_revision_id FROM capability_items WHERE kind='toolchain' AND enabled=1 ORDER BY key",
			)
			.all() as { active_revision_id: string }[];
		return rows.flatMap((r) => {
			try {
				// The whole package (and its backend) must still be available.
				return [closure(db, r.active_revision_id)[0]!];
			} catch {
				return [];
			}
		});
	}
	/** The toolchains a selection may offer: the active ones, but those a revision withdrew from selection. */
	const selectableInTransaction = (db: Database) =>
		activeInTransaction(db).filter((d) => d.selectable !== false);
	function pendingVectorsInTransaction(db: Database, space: VectorSpace) {
		const key = vectorSpaceKey(space);
		return [...selectableInTransaction(db), ...readToolEntries].flatMap((d) =>
			toolchainPassages(d).flatMap((text, item) => {
				const row = db
					.query(
						"SELECT text_digest FROM capability_toolchain_vectors WHERE revision_id=? AND item=? AND space=?",
					)
					.get(d.revisionId, item, key) as { text_digest: string } | null;
				return row?.text_digest === hash(text)
					? []
					: [{ revisionId: d.revisionId, item, text }];
			}),
		);
	}
	function saveVectorsInTransaction(
		db: Database,
		space: VectorSpace,
		rows: Array<{
			revisionId: string;
			item: number;
			text: string;
			vector: number[];
		}>,
	) {
		const key = vectorSpaceKey(space);
		const active = new Map(
			[...selectableInTransaction(db), ...readToolEntries].map(
				(d) => [d.revisionId, d] as const,
			),
		);
		for (const row of rows) {
			const d = active.get(row.revisionId);
			// A changed or retired definition is simply not stored; the next refresh recomputes it.
			if (!d || toolchainPassages(d)[row.item] !== row.text) continue;
			if (row.vector.length !== space.dimension)
				throw new Error("invalid_embedding_result");
			db.query(
				"INSERT INTO capability_toolchain_vectors(revision_id,item,space,text_digest,vector) VALUES(?,?,?,?,?) ON CONFLICT(revision_id,item,space) DO UPDATE SET text_digest=excluded.text_digest,vector=excluded.vector",
			).run(
				row.revisionId,
				row.item,
				key,
				hash(row.text),
				packVector(row.vector),
			);
		}
	}
	/** The exact active toolchain revision and its package, or an error code. */
	function resolveInTransaction(db: Database, revisionId: string) {
		const d = activeInTransaction(db).find((x) => x.revisionId === revisionId);
		if (!d) throw new Error("toolchain_unavailable");
		return { toolchain: d, packageRevisionId: d.packageRevisionId! };
	}
	/**
	 * The fixed set a sub-agent loads: the package's profile (SystemContext), SKILL bodies and
	 * tool details (id, summary, input schema), resolved from the exact active revision.
	 */
	function setInTransaction(db: Database, revisionId: string) {
		const { toolchain, packageRevisionId } = resolveInTransaction(
			db,
			revisionId,
		);
		const all = closure(db, packageRevisionId);
		const pack = all[0]!;
		const byId = new Map(all.map((d) => [d.revisionId, d]));
		const profile = byId.get(pack.profileRevisionId ?? "")?.body?.trim();
		const skills = (pack.requiredSkillRevisionIds ?? []).map((id) =>
			byId.get(id)?.body?.trim(),
		);
		if (!profile || skills.some((b) => !b))
			throw new Error("required_context_missing");
		const binding = toolchain.bindingRevisionId
			? storedBindingInTransaction(db, toolchain.bindingRevisionId)
			: undefined;
		if (binding === null) throw new Error("required_context_missing");
		return {
			toolchain,
			package: pack,
			binding: binding as FixedDocument<BindingV1> | undefined,
			profile,
			skills: skills as string[],
			tools: (pack.toolRevisionIds ?? []).map((id) => {
				const tool = byId.get(id);
				if (!tool) throw new Error("required_context_missing");
				// A stored revision whose input schema this host no longer has (a replaced tool) is unusable.
				if (tool.schemaKey && !validators[tool.schemaKey])
					throw new Error("capability_unavailable");
				return {
					id: tool.id,
					revisionId: tool.revisionId,
					summary: tool.summary,
					schema: tool.schemaKey ? zSchema(tool.schemaKey) : null,
				};
			}),
		};
	}
	/**
	 * The binding and artifact registration a bound toolchain revision names. An instant binding
	 * has no screen, so its artifact is null.
	 */
	function bindingInTransaction(
		db: Database,
		toolchainRevisionId: string,
		options?: { retained: true },
	) {
		const d = options?.retained
			? retainedDefinition(db, toolchainRevisionId)
			: get(db, toolchainRevisionId);
		if (d?.kind !== "toolchain" || !d.bindingRevisionId) return null;
		const binding = storedBindingInTransaction(db, d.bindingRevisionId);
		if (!binding) return null;
		if (
			binding.document.execution === "instant" ||
			binding.document.execution === "task" ||
			binding.document.execution === "pipeline"
		)
			return d.artifactRevisionId ? null : { binding, artifact: null as null };
		const artifact = d.artifactRevisionId
			? artifactInTransaction(db, d.artifactRevisionId)
			: null;
		return artifact ? { binding, artifact } : null;
	}
	/**
	 * Make an existing revision of a toolchain the published one (also the way back to an
	 * earlier revision). Nothing is written unless the revision is complete and valid now.
	 */
	function publishRevisionInTransaction(
		db: Database,
		toolchainId: string,
		revisionId: string,
	) {
		const key = `toolchain:${toolchainId}`;
		const row = db
			.query("SELECT 1 FROM capability_revisions WHERE id=? AND item_key=?")
			.get(revisionId, key);
		if (!row) throw new Error("capability_not_found");
		const all = closure(db, revisionId);
		const d = get(db, revisionId)!;
		validateToolchain(db, d, all.slice(1));
		db.query(
			"UPDATE capability_items SET active_revision_id=?,generation=generation+1 WHERE key=?",
		).run(revisionId, key);
		indexSearch(db, d);
	}
	/** Every active toolchain's examples, for routing evaluation. */
	function examplesInTransaction(db: Database) {
		return selectableInTransaction(db).map((d) => ({
			id: d.id,
			functionName: d.functionName!,
			examples: d.examples ?? [],
		}));
	}
	return {
		toolchainsInTransaction: activeInTransaction,
		pendingToolchainVectorsInTransaction: pendingVectorsInTransaction,
		saveToolchainVectorsInTransaction: saveVectorsInTransaction,
		toolchainCandidatesInTransaction(db: Database, input: ToolchainSearch) {
			const toolchains = input.unselectable
				? activeInTransaction(db)
				: selectableInTransaction(db);
			return candidatesOf(db, input, toolchains);
		},
		/**
		 * The toolchains a search could not offer although the user named them (by an alias) or the settings name them
		 * as standing: active but not available now. The conversation says so instead of offering another assignee.
		 */
		unavailableNamedInTransaction(
			db: Database,
			input: Pick<ToolchainSearch, "available" | "mentions" | "standing">,
		): Array<{ id: string; title: string }> {
			const selectable = selectableInTransaction(db);
			const wanted = [
				...namedIn(input.mentions ?? [], selectable),
				...selectable.filter((d) => input.standing?.includes(d.id)),
			];
			return [...new Set(wanted)]
				.filter((d) => !input.available(d.id))
				.map((d) => ({ id: d.id, title: d.title }));
		},
		rankPastRequestsInTransaction: (
			db: Database,
			input: {
				queries: Parameters<typeof rankPastRequests>[2];
				available: (toolchainId: string) => boolean;
			},
		) =>
			rankPastRequests(
				db,
				[...selectableInTransaction(db), ...readToolEntries].filter((d) =>
					input.available(d.id),
				),
				input.queries,
			),
		resolveToolchainInTransaction: resolveInTransaction,
		toolchainSetInTransaction: setInTransaction,
		toolchainBindingInTransaction: bindingInTransaction,
		...createArtifacts({
			activeToolchains: activeInTransaction,
			bindingOf: bindingInTransaction,
			now,
		}),
		publishToolchainRevisionInTransaction: publishRevisionInTransaction,
		toolchainExamplesInTransaction: examplesInTransaction,
		producesInTransaction,
		resourceKindsInTransaction,
	};
}
