import type { Database } from "bun:sqlite";
import type { AgencyHostDeps } from "./host-types";
import { recordPrefix, staleInputSources, staleMemoryRefs } from "./input";
import { currentRef, reviewRefs } from "./always-on-recall";
import type { AgendaScope } from "./always-on-scope";

/**
 * What a scope's last look at its sources found current, and what it looked under: while memory's generation is the
 * same and no cited item's validity has ended, a source found current stays current unless the message it names
 * changed (the conversation's outbox). The next look reads only the sources new since, the changed messages', and the
 * few the catalog and the records stamp (their owners keep no version of them).
 */
/**
 * One pass over many scopes reads memory's generation once (the first look reads it, the others take it). Read before
 * any of the looks, it can only be older than what they check: a change meanwhile shows as a new generation next time.
 */
export type LookPass = { generation?: string };

type Look = {
	sources: Set<string>;
	generation: string;
	outbox: number;
	/** When the first memory item a source names stops being valid (Infinity: none does). */
	expiresAt: number;
};

/** The checkpoint's looks at what each scope rests on (spec proactive-agent-attention-2026-12-04 §6.2). */
export function createSourceLooks(deps: AgencyHostDeps, now: () => number) {
	const looks = new WeakMap<AgendaScope, Look>();
	const memoryItemOf = (ref: string) =>
		ref.startsWith("memory:")
			? ref.slice("memory:".length)
			: deps.memory.referenceInputs?.targetOf(ref)?.kind === "state"
				? deps.memory.referenceInputs.targetOf(ref)!.id
				: null;
	/** The messages the outbox changed after `after`. */
	function changedMessages(db: Database, after: number) {
		const ids = new Set<string>();
		for (let cursor = after; ;) {
			const page = deps.conversation.changesInTransaction(db, cursor, 200);
			for (const event of page)
				if (event.sourceKind === "message") ids.add(event.sourceId);
			if (page.length < 200) break;
			cursor = page[page.length - 1]!.seq;
		}
		return ids;
	}
	/** Which of a scope's sources to look at again, and the versions of this look. */
	function toLook(
		db: Database,
		c: AgendaScope,
		sources: readonly string[],
		pass: LookPass,
	) {
		const generation = (pass.generation ??= [
			deps.memory.status().enabled && deps.memory.status().healthy
				? "memory"
				: "no-memory",
			deps.memory.referenceInputs?.generationInTransaction(db) ?? "",
		].join("|"));
		const outbox = deps.conversation.outboxHeadInTransaction(db);
		const before = looks.get(c);
		if (
			!before ||
			before.generation !== generation ||
			now() >= before.expiresAt
		)
			return { check: [...sources], generation, outbox, before: null };
		const changed =
			before.outbox === outbox
				? new Set<string>()
				: changedMessages(db, before.outbox);
		const check = sources.filter((ref) => {
			if (!before.sources.has(ref)) return true;
			if (ref.startsWith("capability:") || ref.startsWith(recordPrefix))
				return true;
			if (!changed.size) return false;
			const target = deps.memory.referenceInputs?.targetOf(ref);
			return target?.kind === "message" && changed.has(target.id);
		});
		return { check, generation, outbox, before };
	}

	return {
		/** The sources of `c` no longer current, looking again only at what may have changed since the last look. */
		stale(
			db: Database,
			c: AgendaScope,
			sources: readonly string[],
			pass: LookPass = {},
		) {
			const look = toLook(db, c, sources, pass);
			// What rests on a corrected record is held under review (marks), not forgotten with it.
			const review = look.check.length ? reviewRefs(deps, db) : new Set();
			const found = look.check.length
				? [
						...staleInputSources(deps, db, look.check),
						...staleMemoryRefs(deps, db, look.check).filter(
							(ref) => !review.has(ref),
						),
					]
				: [];
			const gone = new Set(found);
			// The validity ends are read again whenever a memory source was looked at.
			const items = look.check.some((ref) => memoryItemOf(ref) !== null)
				? [
						...new Set(
							sources.flatMap((ref) => {
								const id = memoryItemOf(currentRef(deps, db, ref));
								return id === null ? [] : [id];
							}),
						),
					]
				: null;
			looks.set(c, {
				sources: new Set(sources.filter((ref) => !gone.has(ref))),
				generation: look.generation,
				outbox: look.outbox,
				expiresAt:
					items === null
						? (look.before?.expiresAt ?? Infinity)
						: (deps.memory.referenceInputs?.nextValidityEndInTransaction(
								db,
								items,
								now(),
							) ?? Infinity),
			});
			return found;
		},
		/** When the first validity end of what any of `scopes` cites comes (Infinity: none). */
		nextValidityEnd(scopes: Iterable<AgendaScope>) {
			let at = Infinity;
			for (const c of scopes)
				at = Math.min(at, looks.get(c)?.expiresAt ?? Infinity);
			return at;
		},
	};
}
