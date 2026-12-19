import type { Database } from "bun:sqlite";
import {
	buildProjection,
	type ProjectionEntry,
	type ScopeRef,
} from "eumenes-world-model";
import { sha256Hex } from "../../../infrastructure/digest";
import {
	reviewGeneration,
	reviewRows,
	saveReview,
	readReviewReceipt,
	saveReviewReceipt,
} from "../repository/reviews";
import { setExcluded } from "../repository/working-set";
import { reviewChoice, type ReviewOutput } from "../contracts/reviews";
import type { WorldService } from "./world-service";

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

function related(a: ProjectionEntry, b: ProjectionEntry) {
	return (
		a.subjectId === b.subjectId ||
		(a.assertion.payload.kind === "relation" &&
			a.assertion.payload.objectId === b.subjectId) ||
		(b.assertion.payload.kind === "relation" &&
			b.assertion.payload.objectId === a.subjectId)
	);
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

	function material(db: Database, scope: ScopeRef, entry: ProjectionEntry) {
		const evidence = entry.assertion.evidence.slice(0, 4).flatMap((e) => {
			const original = world?.readReviewEvidence(db, scope, e.source, purpose);
			if (original == null) return [];
			return [
				{
					source: e.source,
					kind: e.kind,
					quote:
						original.length > 600 ? original.slice(0, 600) + "…" : original,
				},
			];
		});
		return { ...details(entry), originals: evidence };
	}

	function snapshot(db: Database, scope: ScopeRef) {
		const subjects = targets();
		if (
			!world ||
			!subjects.length ||
			!world.statusInTransaction(db, scope).usable
		)
			return null;
		const read = world.readSnapshot(db, {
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

	function catalog(db: Database, scope: ScopeRef) {
		const read = snapshot(db, scope);
		if (!read || !world) return null;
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

	function* unchecked(db: Database, scope: ScopeRef) {
		const view = catalog(db, scope);
		if (!view) return;
		const checked = new Map(reviewRows(db, scope).map((row) => [row.id, row]));
		const offered = new Set(targets());
		for (const [index, left] of view.entries.entries()) {
			for (let i = index + 1; i < view.entries.length; i++) {
				const right = view.entries[i]!;
				if (!offered.has(left.subjectId) && !offered.has(right.subjectId))
					continue;
				const pair = view.pair(left.id, right.id);
				if (pair && checked.get(pair.id)?.fingerprint !== pair.fingerprint)
					yield pair;
			}
		}
	}

	type ReviewPair = NonNullable<
		ReturnType<NonNullable<ReturnType<typeof catalog>>["pair"]>
	>;

	function prepare(db: Database, scope: ScopeRef) {
		const pairs = new Map<string, ReviewPair>();
		const data: Array<{
			ref: string;
			left: ReturnType<typeof material>;
			right: ReturnType<typeof material>;
		}> = [];
		let bytes = 0;
		for (const pair of unchecked(db, scope)) {
			const ref = `p${pairs.size + 1}`;
			const item = {
				ref,
				left: material(db, scope, pair.left),
				right: material(db, scope, pair.right),
			};
			const cost = Buffer.byteLength(JSON.stringify(item));
			if (cost + bytes > 24 * 1024) continue;
			bytes += cost;
			pairs.set(ref, pair);
			data.push(item);
			if (pairs.size === 6) return { scope, pairs, data };
		}
		return pairs.size ? { scope, pairs, data } : null;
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
			if (
				pair.fingerprint !== view.pair(pair.leftId, pair.rightId)?.fingerprint
			)
				return "stale";
		}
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
		configure(next: () => readonly string[], exclude?: typeof blocked) {
			targets = next;
			if (exclude) blocked = exclude;
		},
		prepare,
		hasUnchecked: (db: Database, scope: ScopeRef) =>
			!unchecked(db, scope).next().done,
		adopt,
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
				return [
					{
						id: row.id,
						expect: row.fingerprint,
						classification: row.classification,
						left: material(db, scope, pair.left),
						right: material(db, scope, pair.right),
					},
				];
			});
			return { items, complete: view.complete };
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
				!["duplicate", "conflict"].includes(row.classification)
			)
				throw new Error("maintenance_conflict");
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
