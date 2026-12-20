import type { Database } from "bun:sqlite";
import type { ProjectionEntry, ScopeRef } from "eumenes-world-model";
import { listEntities } from "eumenes-world-model/sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import type { ConsolidationContext } from "../contracts/consolidation";
import {
	reviewRows,
	reviewRow,
	saveReview,
	readReviewReceipt,
	saveReviewReceipt,
	type ReviewRow,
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
	route?: string;
};

type Catalog = NonNullable<ReturnType<typeof reviewCatalog>>;
function classifyPair(
	world: WorldService | undefined,
	purpose: string,
	db: Database,
	scope: ScopeRef,
	view: Catalog,
	left: string,
	right: string,
	route: string,
) {
	const raw = view.pair(left, right);
	if (!raw) return null;
	const consolidation =
		world?.consolidation.prepare(
			db,
			scope,
			purpose,
			raw.left.assertion,
			raw.right.assertion,
			route,
		) ?? null;
	return {
		...raw,
		fingerprint: consolidation
			? consolidatedReviewFingerprint(raw.id, consolidation.pair.preparedKey)
			: raw.fingerprint,
		consolidation,
	};
}
const consolidatedReviewFingerprint = (id: string, key: string) =>
	sha256Hex(JSON.stringify([id, key]));
type ReviewPair = NonNullable<ReturnType<typeof classifyPair>>;

type ReviewExecution = {
	scope: ScopeRef;
	pairs: Map<string, ReviewPair>;
	pairKeys: readonly string[];
	route: string;
};
function createReviewExecution(
	world: WorldService | undefined,
	purpose: string,
	catalog: (db: Database, scope: ScopeRef) => Catalog | null,
	currentRoute: () => string,
	exactPairs: (
		db: Database,
		scope: ScopeRef,
		route: string,
	) => Iterable<{ pair: ReviewPair }>,
	dirty: () => void,
) {
	function adopt(
		db: Database,
		prepared: ReviewExecution,
		output: ReviewOutput,
		route = currentRoute(),
		countApplied?: (count: number) => void,
	) {
		const { scope, pairs } = prepared;
		const view = catalog(db, scope);
		if (!view || prepared.route !== route) return "stale";
		const seen = new Set<string>();
		if (output.pairs.length !== pairs.size) return "invalid";
		for (const { ref } of output.pairs) {
			const pair = pairs.get(ref);
			if (!pair || seen.has(ref)) return "invalid";
			seen.add(ref);
		}
		dirty();
		let applied = 0;
		let replayed = false;
		for (const result of output.pairs) {
			const saved = pairs.get(result.ref)!;
			const pair = classifyPair(
				world,
				purpose,
				db,
				scope,
				view,
				saved.leftId,
				saved.rightId,
				route,
			);
			if (
				!pair ||
				saved.fingerprint !== pair.fingerprint ||
				!readVerifiedMaterial(world, purpose, db, scope, pair.left) ||
				!readVerifiedMaterial(world, purpose, db, scope, pair.right)
			)
				continue;
			const { id, leftId, rightId, fingerprint } = pair;
			if (reviewRow(db, scope, id)?.fingerprint === fingerprint) {
				replayed = true;
				continue;
			}
			if (
				saved.consolidation?.membershipKey !== pair.consolidation?.membershipKey
			)
				continue;
			const consolidated =
				world &&
				saved.consolidation &&
				result.classification === "duplicate" &&
				result.consolidation &&
				world.consolidation.adopt(
					db,
					scope,
					purpose,
					saved.consolidation,
					pair.left.assertion,
					pair.right.assertion,
					route,
					result.consolidation,
				);
			saveReview(db, scope, {
				id,
				leftId,
				rightId,
				fingerprint,
				classification: result.classification,
				reviewed:
					consolidated &&
					world?.consolidation.mode(db, scope).mode === "semantic"
						? 1
						: 0,
			});
			applied++;
		}
		countApplied?.(applied);
		return applied || replayed ? "applied" : "stale";
	}

	function applyExact(db: Database, scope: ScopeRef) {
		if (!world) return;
		const route = currentRoute();
		let n = 0;
		for (const { pair } of exactPairs(db, scope, route)) {
			if (n++ >= MAX_REVIEW_PAIRS) break;
			const verified = world.consolidation.prepare(
				db,
				scope,
				purpose,
				pair.left.assertion,
				pair.right.assertion,
				route,
			);
			if (
				!verified ||
				!world.consolidation.adopt(
					db,
					scope,
					purpose,
					verified,
					pair.left.assertion,
					pair.right.assertion,
					route,
				)
			)
				continue;
			saveReview(db, scope, {
				id: pair.id,
				leftId: pair.leftId,
				rightId: pair.rightId,
				fingerprint: consolidatedReviewFingerprint(
					pair.id,
					verified.pair.preparedKey,
				),
				classification: "duplicate",
				reviewed:
					world.consolidation.mode(db, scope).mode === "preview" ? 0 : 1,
			});
		}
	}

	return { adopt, applyExact };
}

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
	let currentRoute = () => "";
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
			currentRoute(),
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
	const pairOf = (
		db: Database,
		scope: ScopeRef,
		view: Catalog,
		left: string,
		right: string,
		route = currentRoute(),
	) => classifyPair(world, purpose, db, scope, view, left, right, route);

	function* unchecked(
		db: Database,
		scope: ScopeRef,
		skipPairs?: ReadonlySet<string>,
		route = currentRoute(),
		onlyExact = false,
	) {
		if (onlyExact && world?.consolidation.mode(db, scope).mode === "off")
			return;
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
			if (world?.consolidation.isSeparate(db, scope, left.id, right.id))
				continue;
			const pair = pairOf(db, scope, view, left.id, right.id, route);
			if (!pair || checked.get(pair.id)?.fingerprint === pair.fingerprint)
				continue;
			if ((pair.consolidation?.pair.kind === "exact") !== onlyExact) continue;
			const pairKey = `${pair.id}:${pair.fingerprint}`;
			if (skipPairs?.has(pairKey)) continue;
			const leftMaterial = readMaterial(pair.left);
			if (!leftMaterial) continue;
			const rightMaterial = readMaterial(pair.right);
			if (!rightMaterial) continue;
			const cost = Buffer.byteLength(
				JSON.stringify({
					ref: "p6",
					left: leftMaterial,
					right: rightMaterial,
					context: pair.consolidation?.contexts,
				}),
			);
			yield { pair, pairKey, leftMaterial, rightMaterial, cost };
		}
	}

	function prepare(db: Database, scope: ScopeRef, options?: ReviewOptions) {
		const maxPairs = Math.max(
			1,
			Math.min(MAX_REVIEW_PAIRS, options?.maxPairs ?? MAX_REVIEW_PAIRS),
		);
		const pairs = new Map<string, ReviewPair>();
		const pairKeys: string[] = [];
		const route = options?.route ?? currentRoute();
		const data: Array<{
			ref: string;
			left: NonNullable<ReturnType<typeof verifiedMaterial>>;
			right: NonNullable<ReturnType<typeof verifiedMaterial>>;
			context?: [ConsolidationContext[], ConsolidationContext[]];
		}> = [];
		let bytes = 0;
		for (const {
			pair,
			pairKey,
			leftMaterial,
			rightMaterial,
			cost,
		} of unchecked(db, scope, options?.skipPairs, route)) {
			if (cost > MAX_REVIEW_BYTES) {
				options?.holdOversize?.(pairKey);
				continue;
			}
			if (cost + bytes > MAX_REVIEW_BYTES) continue;
			const ref = `p${pairs.size + 1}`;
			bytes += cost;
			pairs.set(ref, pair);
			pairKeys.push(pairKey);
			data.push({
				ref,
				left: leftMaterial,
				right: rightMaterial,
				...(pair.consolidation ? { context: pair.consolidation.contexts } : {}),
			});
			if (pairs.size === maxPairs) break;
		}
		return pairs.size ? { scope, pairs, pairKeys, data, route } : null;
	}

	function currentCandidate(
		db: Database,
		scope: ScopeRef,
		view: NonNullable<ReturnType<typeof catalog>>,
		row: ReviewRow,
	) {
		if (row.reviewed || !["duplicate", "conflict"].includes(row.classification))
			return null;
		const pair = pairOf(db, scope, view, row.leftId, row.rightId);
		if (!pair || pair.fingerprint !== row.fingerprint) return null;
		const left = verifiedMaterial(db, scope, pair.left);
		const right = verifiedMaterial(db, scope, pair.right);
		return left && right
			? {
					id: row.id,
					expect: row.fingerprint,
					classification: row.classification,
					left,
					right,
				}
			: null;
	}

	return {
		configure(
			next: () => readonly string[],
			exclude?: typeof blocked,
			nextSourceVersion?: (db: Database) => string,
			nextRoute?: () => string,
		) {
			targets = next;
			if (exclude) blocked = exclude;
			if (nextSourceVersion) sourceVersion = nextSourceVersion;
			if (nextRoute) currentRoute = nextRoute;
			lastCleanSignature = null;
		},
		prepare,
		hasExact: (db: Database, scope: ScopeRef) =>
			!unchecked(db, scope, undefined, currentRoute(), true).next().done,
		...createReviewExecution(
			world,
			purpose,
			catalog,
			() => currentRoute(),
			(db, scope, route) => unchecked(db, scope, undefined, route, true),
			() => {
				lastCleanSignature = null;
			},
		),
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
				const candidate = currentCandidate(db, scope, view, row);
				return candidate ? [candidate] : [];
			});
			return {
				items,
				complete: view.complete && !indexCandidates(view.entries).narrowed,
			};
		},
		candidateInTransaction(
			db: Database,
			scope: ScopeRef,
			id: string,
			expect: string,
		) {
			const row = reviewRow(db, scope, id);
			if (!row || row.fingerprint !== expect) return null;
			const view = catalog(db, scope);
			return view ? currentCandidate(db, scope, view, row) : null;
		},
		receiptInTransaction: readReviewReceipt,
		reviewInTransaction(
			db: Database,
			scope: ScopeRef,
			input: unknown,
			operation?: string,
		) {
			const { id, expect, choice } = reviewChoice.parse(input);
			const row = reviewRow(db, scope, id);
			const view = catalog(db, scope);
			const pair =
				row && view && pairOf(db, scope, view, row.leftId, row.rightId);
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
			if (choice === "keep") {
				world?.consolidation.keepSeparate(db, scope, row.leftId, row.rightId);
				saveReview(db, scope, { ...row, reviewed: 1 });
			} else {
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
