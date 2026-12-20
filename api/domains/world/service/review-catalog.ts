import type { Database } from "bun:sqlite";
import {
	buildProjection,
	type ProjectionEntry,
	type ScopeRef,
} from "eumenes-world-model";
import { sha256Hex } from "../../../infrastructure/digest";
import { reviewGeneration } from "../repository/reviews";
import type { WorldService } from "./world-service";

const ALTERNATE_PREDICATES = 3;

function normalizedPredicate(entry: ProjectionEntry) {
	return entry.predicate
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[\p{P}\p{Z}]/gu, "");
}

/** Compare every matching predicate, plus nearby alternate spellings and explicit inverse links. */
export function indexCandidates(entries: readonly ProjectionEntry[]) {
	const subjects = new Map<string, ProjectionEntry[]>();
	const links = new Map<string, ProjectionEntry[]>();
	for (const entry of entries) {
		const group = subjects.get(entry.subjectId) ?? [];
		if (!subjects.has(entry.subjectId)) subjects.set(entry.subjectId, group);
		group.push(entry);
		const payload = entry.assertion.payload;
		if (payload.kind === "relation" && payload.objectId !== entry.subjectId) {
			const key = JSON.stringify([entry.subjectId, payload.objectId]);
			const bucket = links.get(key) ?? [];
			if (!links.has(key)) links.set(key, bucket);
			bucket.push(entry);
		}
	}
	let narrowed = false;
	const groups = [...subjects.values()].map((group) => {
		const byPredicate = new Map<string, ProjectionEntry[]>();
		for (const entry of group) {
			const key = normalizedPredicate(entry);
			const bucket = byPredicate.get(key) ?? [];
			if (!byPredicate.has(key)) byPredicate.set(key, bucket);
			bucket.push(entry);
		}
		if (
			byPredicate.size > ALTERNATE_PREDICATES + 1 ||
			(byPredicate.size > 1 &&
				[...byPredicate.values()].some(
					(bucket) => bucket.length > ALTERNATE_PREDICATES,
				))
		)
			narrowed = true;
		return [...byPredicate].sort(([a], [b]) => a.localeCompare(b));
	});
	return { groups, links, narrowed };
}

export function* candidatePairs({
	groups,
	links,
}: ReturnType<typeof indexCandidates>) {
	for (const ordered of groups) {
		for (const [index, [, current]] of ordered.entries()) {
			for (const [i, left] of current.entries()) {
				for (let j = i + 1; j < current.length; j++)
					yield [left, current[j]!] as const;
				// A bounded comparison across predicates keeps room for reworded claims.
				for (const [, neighbor] of ordered.slice(
					index + 1,
					index + 1 + ALTERNATE_PREDICATES,
				)) {
					for (const right of neighbor.slice(0, ALTERNATE_PREDICATES))
						yield [left, right] as const;
				}
				const payload = left.assertion.payload;
				if (payload.kind !== "relation" || left.subjectId >= payload.objectId)
					continue;
				for (const right of links.get(
					JSON.stringify([payload.objectId, left.subjectId]),
				) ?? [])
					yield [left, right] as const;
			}
		}
	}
}

function related(a: ProjectionEntry, b: ProjectionEntry) {
	const pa = a.assertion.payload;
	const pb = b.assertion.payload;
	if (a.subjectId !== b.subjectId) {
		return (
			pa.kind === "relation" &&
			pb.kind === "relation" &&
			a.subjectId === pb.objectId &&
			pa.objectId === b.subjectId
		);
	}
	if (normalizedPredicate(a) === normalizedPredicate(b)) return true;
	if (pa.kind === "relation" && pb.kind === "relation")
		return pa.objectId === pb.objectId;
	if (pa.kind === "relation" && pb.kind === "value")
		return pb.value.kind === "string";
	if (pb.kind === "relation" && pa.kind === "value")
		return pa.value.kind === "string";
	if (pa.kind === "value" && pb.kind === "value") {
		const ka = pa.value.kind;
		const kb = pb.value.kind;
		return !(
			(ka === "boolean" && kb === "number") ||
			(ka === "number" && kb === "boolean")
		);
	}
	return false;
}

function snapshot(
	db: Database,
	scope: ScopeRef,
	world: WorldService,
	purpose: string,
	subjects: readonly string[],
	blocked: (db: Database, ids: readonly string[]) => ReadonlySet<string>,
) {
	if (
		!world ||
		!subjects.length ||
		!world.statusInTransaction(db, scope).usable
	)
		return null;
	const read = world.readReviewSnapshot(db, {
		access: {
			principal: scope.principal,
			scopeKeys: [scope.scopeKey],
			purpose,
		},
		scope,
		asOf: Date.now(),
		focus: { subjectIds: [...subjects], depth: 1 },
	});
	if (read.status !== "ready") return null;
	const result = buildProjection(
		{ contractVersion: 1, snapshot: read.snapshot },
		sha256Hex,
	);
	if (!result.ok) return null;
	const hidden = blocked(
		db,
		result.value.entries.flatMap((entry) =>
			entry.sources
				.filter((ref) => ref.namespace === "conversation")
				.map((ref) => ref.id),
		),
	);
	const entries = result.value.entries
		.filter(
			(entry) =>
				entry.status !== "candidate" &&
				!entry.sources.some(
					(ref) => ref.namespace === "conversation" && hidden.has(ref.id),
				),
		)
		.toSorted((a, b) => a.id.localeCompare(b.id));
	return {
		entries,
		complete: !read.coverage.partial && read.snapshot.complete,
	};
}

export function reviewCatalog(
	db: Database,
	scope: ScopeRef,
	world: WorldService,
	purpose: string,
	targets: readonly string[],
	blocked: (db: Database, ids: readonly string[]) => ReadonlySet<string>,
) {
	const read = snapshot(db, scope, world, purpose, targets, blocked);
	if (!read) return null;
	const epoch = [world.forgetEpoch(db, scope), world.restoreEpoch(db)];
	const byId = new Map(
		read.entries.map((entry) => [
			entry.id,
			{
				entry,
				fingerprint: sha256Hex(
					JSON.stringify([
						entry.id,
						entry.revision,
						entry.status,
						entry.sources,
						reviewGeneration(db, scope, entry.id),
					]),
				),
			},
		]),
	);
	return {
		...read,
		pair(leftId: string, rightId: string) {
			const left = byId.get(leftId);
			const right = byId.get(rightId);
			if (!left || !right || !related(left.entry, right.entry)) return null;
			return {
				id: sha256Hex(JSON.stringify([leftId, rightId])),
				leftId,
				rightId,
				left: left.entry,
				right: right.entry,
				fingerprint: sha256Hex(
					JSON.stringify([epoch, left.fingerprint, right.fingerprint]),
				),
			};
		},
	};
}
