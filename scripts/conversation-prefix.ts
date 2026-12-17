import type { InputSection } from "../api/domains/inference/service/input-sections";
import type { DialogueStep } from "../api/infrastructure/logger";

export type PrefixInput = {
	step: DialogueStep | "unclassified" | "unclassified_log" | null;
	source: string | null;
	outcome: "succeeded" | "failed" | "interrupted" | "unfinished";
	conversationId: string | null;
	bootId: string | null;
	sections?: InputSection[];
	wire?: InputSection[];
};

/** Compare each successful input with the preceding success of its step within one kind.
 * Digests use a per-process key. A failed or withdrawn call may not have populated the cache.
 */
export function prefixBreaks(calls: PrefixInput[], field: "sections" | "wire") {
	const last = new Map<string, InputSection[]>();
	const bins = new Map<
		string,
		{ count: number; matched: number; total: number }
	>();
	let pairs = 0;
	for (const call of calls) {
		const now = call[field];
		if (!now?.length || call.outcome !== "succeeded") continue;
		const key = JSON.stringify([
			call.source,
			call.conversationId,
			call.bootId,
			call.step,
		]);
		const before = last.get(key);
		last.set(key, now);
		if (!before) continue;
		let at = 0;
		let matched = 0;
		while (
			at < before.length &&
			at < now.length &&
			before[at]!.hash === now[at]!.hash
		) {
			matched += now[at]!.tokens;
			at++;
		}
		const label =
			at === now.length && at === before.length
				? "(identical)"
				: at === before.length
					? "(appended)"
					: at === now.length
						? "(shortened)"
						: now[at]!.label;
		const bin = bins.get(label) ?? { count: 0, matched: 0, total: 0 };
		bin.count++;
		bin.matched += matched;
		bin.total += now.reduce((n, x) => n + x.tokens, 0);
		bins.set(label, bin);
		pairs++;
	}
	return {
		pairs,
		breaks: [...bins]
			.map(([label, bin]) => ({
				label,
				count: bin.count,
				meanMatchedTokens: Math.round(bin.matched / bin.count),
				meanInputTokens: Math.round(bin.total / bin.count),
			}))
			.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
	};
}
