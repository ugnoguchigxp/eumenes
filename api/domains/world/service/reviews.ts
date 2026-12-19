import type { Database } from "bun:sqlite";
import type { ProjectionEntry, ScopeRef } from "eumenes-world-model";
import { listEntities } from "eumenes-world-model/sqlite";
import {
	reviewRows,
	saveReview,
	readReviewReceipt,
	saveReviewReceipt,
} from "../repository/reviews";
import {
	setExcluded,
	workingSetMutationVersion,
} from "../repository/working-set";
import { reviewChoice, type ReviewOutput } from "../contracts/reviews";
import type { WorldService } from "./world-service";
import {
	indexCandidates,
	candidatePairs,
	reviewCatalog,
} from "./review-catalog";

const MAX_REVIEW_PAIRS = 6;
const MAX_REVIEW_BYTES = 24 * 1024;
const MAX_SUBJECT_OPTIONS = 100;

function details(entry: ProjectionEntry) {
	const { assertion } = entry;
	return {
		target: entry.subjectId,
		predicate: entry.predicate,
		value: assertion.payload,
		condition: assertion.condition,
		period: assertion.validTime ?? null,
		origin: assertion.origin,
		evidence: assertion.evidence,
		sources: entry.sources,
	};
}

function readVerifiedMaterial(
	world: WorldService | undefined,
	purpose: string,
	db: Database,
	scope: ScopeRef,
	entry: ProjectionEntry,
) {
	const evidence = entry.assertion.evidence;
	if (!evidence.length) return null;
	const originals: Array<{
		source: (typeof evidence)[number]["source"];
		kind: (typeof evidence)[number]["kind"];
		quote: string;
	}> = [];
	for (let i = 0; i < evidence.length; i++) {
		const item = evidence[i]!;
		const original = world?.readReviewEvidence(db, scope, item.source, purpose);
		if (!original?.trim()) return null;
		if (i < 4)
			originals.push({
				source: item.source,
				kind: item.kind,
				quote: original.length > 600 ? original.slice(0, 600) + "…" : original,
			});
	}
	return { ...details(entry), originals };
}

export type ReviewOptions = {
	maxPairs?: number;
	skipPairs?: ReadonlySet<string>;
	holdOversize?: (key: string) => void;
};

export function createWorldReviews(
	world?: WorldService,
	purpose = "dialogue.read",
) {
	let targets: () => readonly string[] = () => [];
	let blocked: (
		db: Database,
		ids: readonly string[],
	) => ReadonlySet<string> = () => new Set();
	let sourceVersion: ((db: Database) => string) | undefined;
	let lastCleanSignature: string | null = null;

	function cleanSignature(
		db: Database,
		scope: ScopeRef,
		skipPairs?: ReadonlySet<string>,
	): string | null {
		if (!world) return null;
		const subjects = targets();
		if (!subjects.length || !world.statusInTransaction(db, scope).usable)
			return null;
		const skip = skipPairs?.size
			? [...skipPairs].sort((a, b) => a.localeCompare(b))
			: [];
		return JSON.stringify([
			scope.principal,
			scope.scopeKey,
			subjects,
			world.forgetEpoch(db, scope),
			world.restoreEpoch(db),
			world.mutationVersion(),
			workingSetMutationVersion(),
			sourceVersion?.(db),
			Math.floor(Date.now() / 60_000),
			skip,
		]);
	}

	const verifiedMaterial = (
		db: Database,
		scope: ScopeRef,
		entry: ProjectionEntry,
	) => readVerifiedMaterial(world, purpose, db, scope, entry);

	const catalog = (db: Database, scope: ScopeRef) =>
		world ? reviewCatalog(db, scope, world, purpose, targets(), blocked) : null;

	function* unchecked(
		db: Database,
		scope: ScopeRef,
		skipPairs?: ReadonlySet<string>,
	) {
		const view = catalog(db, scope);
		if (!view) return;
		const checked = new Map(reviewRows(db, scope).map((row) => [row.id, row]));
		const offered = new Set(targets());
		const materialCache = new Map<
			string,
			ReturnType<typeof verifiedMaterial>
		>();
		const readMaterial = (entry: ProjectionEntry) => {
			if (!materialCache.has(entry.id))
				materialCache.set(entry.id, verifiedMaterial(db, scope, entry));
			return materialCache.get(entry.id)!;
		};
		for (const [a, b] of candidatePairs(indexCandidates(view.entries))) {
			const [left, right] = a.id.localeCompare(b.id) < 0 ? [a, b] : [b, a];
			if (!offered.has(left.subjectId) && !offered.has(right.subjectId))
				continue;
			const pair = view.pair(left.id, right.id);
			if (!pair || checked.get(pair.id)?.fingerprint === pair.fingerprint)
				continue;
			const pairKey = `${pair.id}:${pair.fingerprint}`;
			if (skipPairs?.has(pairKey)) continue;
			const leftMaterial = readMaterial(pair.left);
			if (!leftMaterial) continue;
			const rightMaterial = readMaterial(pair.right);
			if (!rightMaterial) continue;
			const cost = Buffer.byteLength(
				JSON.stringify({ ref: "p6", left: leftMaterial, right: rightMaterial }),
			);
			yield { pair, pairKey, leftMaterial, rightMaterial, cost };
		}
	}

	type ReviewPair = NonNullable<
		ReturnType<NonNullable<ReturnType<typeof catalog>>["pair"]>
	>;

	function prepare(db: Database, scope: ScopeRef, options?: ReviewOptions) {
		const maxPairs = Math.max(
			1,
			Math.min(MAX_REVIEW_PAIRS, options?.maxPairs ?? MAX_REVIEW_PAIRS),
		);
		const pairs = new Map<string, ReviewPair>();
		const pairKeys: string[] = [];
		const data: Array<{
			ref: string;
			left: NonNullable<ReturnType<typeof verifiedMaterial>>;
			right: NonNullable<ReturnType<typeof verifiedMaterial>>;
		}> = [];
		let bytes = 0;
		for (const {
			pair,
			pairKey,
			leftMaterial,
			rightMaterial,
			cost,
		} of unchecked(db, scope, options?.skipPairs)) {
			if (cost > MAX_REVIEW_BYTES) {
				options?.holdOversize?.(pairKey);
				continue;
			}
			if (cost + bytes > MAX_REVIEW_BYTES) continue;
			const ref = `p${pairs.size + 1}`;
			bytes += cost;
			pairs.set(ref, pair);
			pairKeys.push(pairKey);
			data.push({ ref, left: leftMaterial, right: rightMaterial });
			if (pairs.size === maxPairs) return { scope, pairs, pairKeys, data };
		}
		return pairs.size ? { scope, pairs, pairKeys, data } : null;
	}

	function adopt(
		db: Database,
		prepared: NonNullable<ReturnType<typeof prepare>>,
		output: ReviewOutput,
	) {
		const { scope, pairs } = prepared;
		const view = catalog(db, scope);
		if (!view) return "stale";
		const seen = new Set<string>();
		if (output.pairs.length !== pairs.size) return "invalid";
		for (const { ref } of output.pairs) {
			const pair = pairs.get(ref);
			if (!pair || seen.has(ref)) return "invalid";
			seen.add(ref);
			const current = view.pair(pair.leftId, pair.rightId);
			if (
				!current ||
				pair.fingerprint !== current.fingerprint ||
				!verifiedMaterial(db, scope, current.left) ||
				!verifiedMaterial(db, scope, current.right)
			)
				return "stale";
		}
		lastCleanSignature = null;
		for (const result of output.pairs) {
			const { id, leftId, rightId, fingerprint } = pairs.get(result.ref)!;
			saveReview(db, scope, {
				id,
				leftId,
				rightId,
				fingerprint,
				classification: result.classification,
				reviewed: 0,
			});
		}
		return "applied";
	}

	return {
		configure(
			next: () => readonly string[],
			exclude?: typeof blocked,
			nextSourceVersion?: (db: Database) => string,
		) {
			targets = next;
			if (exclude) blocked = exclude;
			if (nextSourceVersion) sourceVersion = nextSourceVersion;
			lastCleanSignature = null;
		},
		prepare,
		hasUnchecked(
			db: Database,
			scope: ScopeRef,
			options?: Pick<ReviewOptions, "skipPairs">,
		) {
			const signature = cleanSignature(db, scope, options?.skipPairs);
			if (signature === null) return false;
			if (sourceVersion && signature === lastCleanSignature) return false;
			const hasAny = !unchecked(db, scope, options?.skipPairs).next().done;
			lastCleanSignature = hasAny ? null : signature;
			return hasAny;
		},
		adopt,
		listSubjectsInTransaction(db: Database, scope: ScopeRef, search = "") {
			if (!world || !world.statusInTransaction(db, scope).usable) return [];
			const result = listEntities(db, {
				contractVersion: 1,
				access: world.accessInTransaction(db, {
					access: {
						principal: scope.principal,
						scopeKeys: [scope.scopeKey],
						purpose,
					},
				}),
				scopeKey: scope.scopeKey,
				...(search ? { query: { aliasPrefix: search } } : {}),
				limit: MAX_SUBJECT_OPTIONS,
			});
			if (result.status !== "ready") return [];
			return result.entities.map((entity) => ({
				id: entity.id,
				label: entity.displayName
					? `${entity.displayName}（${entity.id}）`
					: entity.id,
			}));
		},
		listInTransaction(db: Database, scope: ScopeRef) {
			const view = catalog(db, scope);
			if (!view) return { items: [], complete: false };
			const items = reviewRows(db, scope).flatMap((row) => {
				if (
					row.reviewed ||
					!["duplicate", "conflict"].includes(row.classification)
				)
					return [];
				const pair = view.pair(row.leftId, row.rightId);
				if (!pair || pair.fingerprint !== row.fingerprint) return [];
				const left = verifiedMaterial(db, scope, pair.left);
				const right = verifiedMaterial(db, scope, pair.right);
				if (!left || !right) return [];
				return [
					{
						id: row.id,
						expect: row.fingerprint,
						classification: row.classification,
						left,
						right,
					},
				];
			});
			return {
				items,
				complete: view.complete && !indexCandidates(view.entries).narrowed,
			};
		},
		receiptInTransaction: readReviewReceipt,
		reviewInTransaction(
			db: Database,
			scope: ScopeRef,
			input: unknown,
			operation?: string,
		) {
			const { id, expect, choice } = reviewChoice.parse(input);
			const row = reviewRows(db, scope).find(
				(candidate) => candidate.id === id,
			);
			const view = catalog(db, scope);
			const pair = row && view?.pair(row.leftId, row.rightId);
			if (
				!row ||
				row.reviewed ||
				!pair ||
				row.fingerprint !== expect ||
				pair.fingerprint !== expect ||
				!["duplicate", "conflict"].includes(row.classification) ||
				!verifiedMaterial(db, scope, pair.left) ||
				!verifiedMaterial(db, scope, pair.right)
			)
				throw new Error("maintenance_conflict");
			lastCleanSignature = null;
			if (choice === "keep") saveReview(db, scope, { ...row, reviewed: 1 });
			else {
				const selected = pair[choice];
				setExcluded(
					db,
					scope,
					{
						kind: "claim",
						id: selected.id,
						revision: String(selected.revision),
					},
					true,
				);
			}
			if (operation) saveReviewReceipt(db, scope, operation, id, choice);
			return { id, choice };
		},
	};
}
export type WorldReviews = ReturnType<typeof createWorldReviews>;
