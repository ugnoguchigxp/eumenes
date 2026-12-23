import type { Database } from "bun:sqlite";
import type { StateItem } from "eumenes-memory/sqlite";
import {
	reviewRecords,
	type ReviewDisplay,
	type ReviewVersion,
} from "../repository/review";
import {
	pairKey,
	valid,
	type Material,
	type reviewSources,
} from "./review-sources";

export type ReviewCitation = ReviewVersion & {
	source: StateItem["evidence"][number];
	refs: readonly string[];
};

export type ReviewSelectionInput = {
	surface: "profile" | "search" | "agency";
	ordered: readonly ReviewVersion[];
	fits(id: string): boolean;
};

export type ReviewSelection = {
	ids: string[];
	sources: ReadonlyMap<string, readonly ReviewCitation[]>;
	displays: readonly ReviewDisplay[];
};

export type ReviewProjection = {
	select(db: Database, options: ReviewSelectionInput): ReviewSelection;
	record(db: Database, displays: readonly ReviewDisplay[]): void;
};

export function reviewCitation(m: Material): ReviewCitation {
	return {
		id: m.item.itemId,
		revision: m.item.revision,
		source: m.item.evidence[0]!,
		refs: m.refs,
	};
}

/** Versioned witnesses plus the identities used by the ordinary forget purge. */
export function reviewCitationRefs(citations: readonly ReviewCitation[]) {
	return citations.flatMap(({ id, source, refs }) => [
		...refs,
		`memory:${id}`,
		source.id,
	]);
}
const explicit = ({ item }: Material) =>
	item.origin === "user_confirmed" || item.origin === "user_edited";

export function createReviewProjection(
	scope: string,
	read: ReturnType<typeof reviewSources>,
	enabled: (db: Database) => boolean,
) {
	const repo = (db: Database) => reviewRecords(db, scope);

	function group(
		db: Database,
		options: ReviewSelectionInput,
		previewItems?: Map<string, Material>,
	) {
		const records = repo(db);
		const candidates = enabled(db)
			? records.equivalents(options.ordered.map(({ id }) => id))
			: [];
		const { items } = previewItems
			? { items: previewItems }
			: candidates.length
				? read(db, new Set(candidates.flatMap(({ a, b }) => [a, b])))
				: { items: new Map<string, Material>() };
		const denied = candidates.length ? records.denied() : new Set<string>();
		const edges = new Set(
			candidates
				.filter((p) => !denied.has(p.key) && valid(scope, items, p))
				.map((p) => p.key),
		);
		const ids: string[] = [];
		const displays: ReviewDisplay[] = [];
		const groups: Material[][] = [];
		for (const { id, revision } of options.ordered) {
			const m = items.get(id);
			const valid = m?.item.revision === revision;
			const match = valid
				? groups.find(
						(group) =>
							(!explicit(m) || explicit(group[0]!)) &&
							group.every((other) =>
								edges.has(
									other.item.itemId < id
										? pairKey(scope, other, m)
										: pairKey(scope, m, other),
								),
							),
					)
				: undefined;
			if (match) {
				const rep = match[0]!.item;
				const peer = m!;
				const key =
					rep.itemId < id
						? pairKey(scope, match[0]!, peer)
						: pairKey(scope, peer, match[0]!);
				displays.push({
					representative: rep.itemId,
					revision: rep.revision,
					peer: id,
					version: revision,
					pair_key: key,
				});
				match.push(peer);
			} else if (options.fits(id)) {
				ids.push(id);
				if (valid) groups.push([m]);
			}
		}
		return {
			ids,
			displays,
			sources: new Map(
				groups
					.filter((g) => g.length > 1)
					.map((g) => [g[0]!.item.itemId, g.map(reviewCitation)]),
			),
		};
	}
	function record(db: Database, displays: readonly ReviewDisplay[]) {
		const records = repo(db);
		for (const d of displays)
			records.display(
				d.representative,
				d.revision,
				d.peer,
				d.version,
				d.pair_key,
			);
	}
	function preview(
		db: Database,
		options: Omit<ReviewSelectionInput, "fits"> & {
			fits(selected: readonly string[], next: string): boolean;
		},
	) {
		const { items } = read(db);
		const selected: string[] = [];
		const result = group(
			db,
			{
				...options,
				ordered: options.ordered.filter(({ id, revision }) => {
					const material = items.get(id);
					return (
						material?.item.revision === revision &&
						(options.surface !== "profile" || explicit(material))
					);
				}),
				fits(id) {
					if (!options.fits(selected, id)) return false;
					selected.push(id);
					return true;
				},
			},
			items,
		);
		record(db, result.displays);
		return result.ids.map((id) => {
			const m = items.get(id)!;
			return {
				id,
				text: m.item.value.text,
				origin: m.item.origin,
				polarity: m.item.value.polarity,
				sources: result.sources.get(id) ?? [reviewCitation(m)],
			};
		});
	}

	return { select: group, record, preview };
}
