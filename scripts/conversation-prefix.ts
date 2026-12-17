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
	wireMode?: "new" | "reset" | "append";
	sdkThreadSlot?: number;
};

function prefixKey(call: PrefixInput) {
	return JSON.stringify([
		call.source,
		call.conversationId,
		call.bootId,
		call.step,
	]);
}

type HeadChange = "first_seen" | "instructions" | "format" | "same" | "unknown";
type Sample = {
	step: NonNullable<PrefixInput["step"]>;
	mode: PrefixInput["wireMode"] | null;
	head: HeadChange;
	sameThread: boolean | null;
};

/** Classify the observable SDK header before slicing by turn number. A match says
 * nothing about the provider's actual cache read or the variable prompt tail. */
export function sdkHeads(calls: ReadonlyMap<string, PrefixInput>) {
	const last = new Map<
		string,
		{ instructions: string; format: string; slot?: number }
	>();
	const samples = new Map<string, Sample>();
	for (const [id, call] of calls) {
		if (!call.step || !call.wire) continue;
		const [instructions, format] = call.wire;
		let head: HeadChange = "unknown";
		let sameThread: boolean | null = null;
		if (
			call.source &&
			call.conversationId &&
			call.bootId &&
			!call.step.startsWith("unclassified") &&
			instructions?.label === "instructions" &&
			format?.label === "format"
		) {
			const key = prefixKey(call);
			const prior = last.get(key);
			head = !prior
				? "first_seen"
				: prior.instructions !== instructions.hash
					? "instructions"
					: prior.format !== format.hash
						? "format"
						: "same";
			if (prior?.slot !== undefined && call.sdkThreadSlot !== undefined)
				sameThread = prior.slot === call.sdkThreadSlot;
			if (call.outcome === "succeeded")
				last.set(key, {
					instructions: instructions.hash,
					format: format.hash,
					slot: call.sdkThreadSlot,
				});
		}
		samples.set(id, {
			step: call.step,
			mode: call.wireMode ?? null,
			head,
			sameThread,
		});
	}
	return samples;
}

export function sdkGroups(ids: string[], samples: ReturnType<typeof sdkHeads>) {
	const groups = new Map<string, Sample & { ids: string[] }>();
	for (const id of ids) {
		const sample = samples.get(id);
		if (!sample) continue;
		const key = JSON.stringify(sample);
		const group = groups.get(key) ?? { ...sample, ids: [] };
		group.ids.push(id);
		groups.set(key, group);
	}
	return [...groups.values()];
}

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
		const key = prefixKey(call);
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
