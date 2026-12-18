import type { Database } from "bun:sqlite";
import { readInitiativeControl } from "../../domains/dialogue";
import { unitsOf, overlap } from "./always-on-recall";
import type { Knowledge } from "./curiosity-knowledge";
import { fingerprint } from "./curiosity-material";

export type ExperienceInput = {
	version: string;
	refs: string[];
	data: unknown;
};
/** Recall selects relevant, still permitted experiences. The responding model
 * decides how (or whether) to act on them within the current conversation. */
export function experienceFor(
	db: Database,
	id: string,
	words: string,
	state: Knowledge,
	now: number,
): ExperienceInput | null {
	const authority = readInitiativeControl(db, now, { conversationId: id });
	if (!id || authority.experience || state.expired.length) return null;
	const wanted = unitsOf(words.slice(-1200));
	const ranked = state.interests
		.flatMap(({ interest: i, origins, exceptions, propositions }) => {
			if (i.status === "dormant" || i.status === "faded") return [];
			const score = overlap(wanted, i.topic + " " + i.reason);
			if (
				!score &&
				!(
					i.status === "active" &&
					i.origin === "user_relation" &&
					origins.some((o) => o.conversationIds.includes(id))
				)
			)
				return [];
			const rows = state.observations.filter((o) => i.evidence.includes(o.ref));
			if (
				rows.length !== origins.length ||
				!rows.every((o) => o.dependencies.length)
			)
				return [];
			// An answer may rest on a later source than the original interest.
			// Revoking either one must also withdraw the pending reply.
			const nodes = state.graph.nodes
				.filter((n) => propositions.includes(n.id))
				.slice(-2);
			const proofs = new Set(
				nodes.flatMap((n) => n.evidence.map((c) => c.proof)),
			);
			const checks = state.observations.filter(
				(o) => o.origin === "check" && proofs.has(o.version),
			);
			const refs = [...rows, ...checks].flatMap(
				(o) =>
					o.memoryRefs ?? o.dependencies.filter((d) => d.startsWith("memory:")),
			);
			if (!refs.length) return [];
			const review = nodes.map((n) => ({
				target: n.target,
				status: n.status,
				answers: n.answers.slice(0, 2),
			}));
			const data = {
				id: i.id,
				revision: i.revision,
				topic: i.topic,
				origin: i.origin,
				status: i.status,
				// A short chronology, never the transcript or the user's identity.
				history: rows
					.slice(0, 3)
					.toReversed()
					.map(({ kind, origin, at }) => ({
						kind,
						origin,
						at: at > 0 ? new Date(at).toISOString() : null,
					})),
				reason: i.reason,
				exceptions: exceptions.slice(-1),
				review,
			};
			return [{ score, refs, data }];
		})
		.sort(
			(a, b) =>
				b.score - a.score ||
				b.data.revision - a.data.revision ||
				a.data.id.localeCompare(b.data.id),
		)
		.slice(0, 2);
	if (!ranked.length) return null;
	const data = ranked.map((r) => r.data);
	const refs = [...new Set(ranked.flatMap((r) => r.refs))];
	if (JSON.stringify(data).length > 3000) return null;
	return { data, refs, version: fingerprint([authority.version, data, refs]) };
}
