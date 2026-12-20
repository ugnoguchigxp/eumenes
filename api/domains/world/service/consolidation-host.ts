import type { Database } from "bun:sqlite";
import type { Assertion, ScopeRef } from "eumenes-world-model";
import type { SourceRef } from "eumenes-memory";
import type { WorldReadRequest, WorldReadResult } from "../contracts";
import type { createWorldConsolidation } from "./consolidation";

export function createConsolidationHost({
	consolidation,
	context,
	read,
	usable,
	changed,
}: {
	consolidation: ReturnType<typeof createWorldConsolidation>;
	context(
		db: Database,
		scope: ScopeRef,
		purpose: string,
	): Parameters<ReturnType<typeof createWorldConsolidation>["prepare"]>[0];
	read(
		db: Database,
		request: WorldReadRequest,
		includeExcluded: boolean,
		raw: boolean,
	): WorldReadResult;
	usable(db: Database, scope: ScopeRef): boolean;
	changed(): void;
}) {
	function requireWriter(db: Database) {
		if (!db.inTransaction) throw new Error("transaction_required");
	}
	return {
		mode: consolidation.mode,
		setMode(db: Database, scope: ScopeRef, mode: unknown) {
			requireWriter(db);
			consolidation.setMode(db, scope, mode);
			changed();
		},
		pairs: consolidation.pairs,
		history(db: Database, request: WorldReadRequest) {
			const inventory = read(db, request, false, true);
			if (inventory.status !== "ready") return [];
			const ctx = context(db, request.scope, request.access.purpose);
			const currentPairs = consolidation.currentPairs(
				ctx,
				inventory.snapshot.assertions,
			);
			const claims = new Map(
				inventory.snapshot.assertions.map((a) => [a.id, a]),
			);
			const mode = consolidation.mode(db, request.scope).mode;
			const groups =
				mode === "exact" || mode === "semantic"
					? consolidation.activeGroups(
							ctx,
							inventory.snapshot.assertions,
							currentPairs,
						)
					: [];
			const groupOf = new Map(
				groups.flatMap((group) => group.ids.map((id) => [id, group] as const)),
			);
			return currentPairs.flatMap((pair) => {
				const left = claims.get(pair.left.id);
				const right = claims.get(pair.right.id);
				if (
					!left ||
					!right ||
					left.revision !== pair.left.revision ||
					right.revision !== pair.right.revision ||
					consolidation.isSeparate(db, request.scope, left.id, right.id)
				)
					return [];
				const group = groupOf.get(left.id);
				const applied = !!group && group === groupOf.get(right.id);
				return [
					{
						pair,
						left,
						right,
						mode,
						applied,
						representative: claims.get(
							applied ? group.representative : pair.representative,
						)!,
					},
				];
			});
		},
		isSeparate: consolidation.isSeparate,
		keepSeparate(db: Database, scope: ScopeRef, left: string, right: string) {
			requireWriter(db);
			consolidation.keepSeparate(db, scope, left, right);
			changed();
		},
		bind(
			db: Database,
			request: WorldReadRequest,
			ref: { id: string; revision: number },
			input: unknown,
			anchor: SourceRef,
		) {
			requireWriter(db);
			const inventory = read(db, request, false, true);
			if (inventory.status !== "ready") return false;
			const claim = inventory.snapshot.assertions.find(
				(a) => a.id === ref.id && a.revision === ref.revision,
			);
			const saved =
				!!claim &&
				consolidation.bind(
					context(db, request.scope, request.access.purpose),
					claim,
					input,
					anchor,
				);
			if (saved) changed();
			return saved;
		},
		prepare(
			db: Database,
			scope: ScopeRef,
			purpose: string,
			left: Assertion,
			right: Assertion,
			route: string,
		) {
			return consolidation.prepare(
				context(db, scope, purpose),
				left,
				right,
				route,
			);
		},
		adopt(
			db: Database,
			scope: ScopeRef,
			purpose: string,
			prepared: NonNullable<ReturnType<typeof consolidation.prepare>>,
			left: Assertion,
			right: Assertion,
			route: string,
			choice?: Parameters<typeof consolidation.adopt>[5],
		) {
			requireWriter(db);
			return (
				usable(db, scope) &&
				consolidation.adopt(
					context(db, scope, purpose),
					prepared,
					left,
					right,
					route,
					choice,
				)
			);
		},
		equivalentVersions: consolidation.equivalentVersions,
		stopFact: consolidation.stopFact,
		forgetSources: consolidation.forgetSources,
	};
}
