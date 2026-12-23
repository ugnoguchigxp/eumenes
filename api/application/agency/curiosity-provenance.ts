import type { Database } from "bun:sqlite";
import {
	readInitiativeControl,
	type DiscoveryJournal,
	type DiscoveryOrigin,
	type InterestRecord,
} from "../../domains/dialogue";
import {
	shortRef,
	type Materials,
	type MaterialObservation,
} from "./curiosity-material";

export function feedback(
	db: Database,
	data: Materials,
	journal: DiscoveryJournal,
) {
	const list: MaterialObservation[] = [];
	for (const c of journal.claims) {
		const method = data.methods.find(
			(m) =>
				m.source.id === c.source.id && m.source.version === c.source.version,
		);
		if (!method) continue;
		// Follow the original permission chain even for an independent public
		// result. The check retains its own cause for independence accounting.
		const link = journal.proofs?.find((p) => p.proof === c.proof);
		const basis = new Set(link?.inputs);
		const cite = method.type === "public" ? method.citations : undefined;
		const citations =
			link?.operation && cite ? cite(db, link.operation, c.proof) : null;
		// The grant can be withdrawn even while the catalog entry still exists.
		// Do not cache URLs, or propagate an unchecked summary to later decisions.
		if ((link?.operation || cite) && !citations?.length) continue;
		// The journal is append-only in proof order. A result can be
		// downstream of another result, including a different source.
		const prior = [...data.observations, ...list];
		if (
			!basis.size ||
			[...basis].some((id) => !prior.some((o) => o.ref === id))
		)
			continue;
		const related = prior.filter(
			(o) =>
				basis.has(o.ref) || o.causes.some((id) => method.origins.includes(id)),
		);
		list.push({
			ref: shortRef("check", [c.proof, c.source]),
			version: c.proof,
			...(citations && { citations }),
			causes: method.origins.length ? method.origins : [c.source.id],
			memoryRefs: [...new Set(related.flatMap((o) => o.memoryRefs ?? []))],
			dependencies: [
				...new Set([
					...related.flatMap((o) => o.dependencies),
					...(method.dependencies ?? []),
				]),
			],
			conversationIds: [...new Set(related.flatMap((o) => o.conversationIds))],
			at: c.observedAt,
			origin: "check",
			kind: "原典の照合結果",
			text: JSON.stringify({ target: c.target, observed: c.value }).slice(
				0,
				800,
			),
		});
	}
	return list;
}

export const discoveryOrigin = ({
	ref,
	version,
	causes,
	dependencies,
	conversationIds,
}: DiscoveryOrigin): DiscoveryOrigin => ({
	ref,
	version,
	causes,
	dependencies,
	conversationIds,
});

/** Read a given conversation's control once per projection, even when an
 * observation is cited by several proofs. A timed stop can expire while idle. */
export function discoveryControls(
	db: Database,
	at: number,
	raw: MaterialObservation[],
	all: InterestRecord[],
) {
	const byConversation = new Map<
		string,
		ReturnType<typeof readInitiativeControl>
	>();
	const ids = new Set(raw.flatMap((o) => o.conversationIds));
	for (const i of all)
		for (const o of i.origins) for (const id of o.conversationIds) ids.add(id);
	for (const conversationId of [...ids].sort())
		byConversation.set(
			conversationId,
			readInitiativeControl(db, at, { conversationId }),
		);
	const held = (o: DiscoveryOrigin) =>
		o.conversationIds.some(
			(id) => byConversation.get(id)?.experience !== false,
		);
	const stopped = new Set<string>(),
		excluded = new Set<string>();
	const controls = [...byConversation.values()];
	for (const record of all) {
		const interestId = record.interest.id;
		const control = readInitiativeControl(db, at, { interestId });
		controls.push(control);
		if (control.experience || record.origins.some(held)) {
			stopped.add(interestId);
			for (const id of record.interest.evidence) excluded.add(id);
		}
	}
	for (const o of raw) if (held(o)) excluded.add(o.ref);
	let nextAt: number | null = null;
	for (const c of controls)
		if (c.nextAt !== null) nextAt = Math.min(nextAt ?? Infinity, c.nextAt);
	return {
		stopped,
		excluded,
		nextAt,
		versions: controls.map((c) => c.version),
	};
}

/** Suppression is reversible. Follow proposal and proof edges to a fixed
 * point before constructing the graph, including any derived check that is
 * still fresh and therefore absent from the stored observation list. */
export function visibleDiscoveries(
	raw: MaterialObservation[],
	journal: DiscoveryJournal,
	stopped: ReadonlySet<string>,
	excluded: Set<string>,
) {
	const hidden = new Set<string>();
	const live = new Set(raw.map((o) => o.ref));
	for (;;) {
		const before = hidden.size + excluded.size;
		for (const observation of raw)
			if (
				observation.worldRelation?.workRefs.every(
					(ref) => !live.has(ref) || excluded.has(ref),
				)
			)
				excluded.add(observation.ref);
		for (const q of journal.questions)
			if (
				(q.interest && stopped.has(q.interest.id)) ||
				(q.related && hidden.has(q.related)) ||
				q.proposal.basis.some((b) => !live.has(b.id) || excluded.has(b.id))
			)
				hidden.add(q.id);
		for (const link of journal.proofs ?? []) {
			if (
				!hidden.has(link.question) &&
				link.inputs.every((id) => live.has(id) && !excluded.has(id))
			)
				continue;
			for (const o of raw)
				if (o.origin === "check" && o.version === link.proof)
					excluded.add(o.ref);
		}
		if (before === hidden.size + excluded.size) break;
	}
	return {
		observations: raw.filter((o) => !excluded.has(o.ref)),
		questions: journal.questions.filter((q) => !hidden.has(q.id)),
	};
}
