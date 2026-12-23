import type {
	PreparationDocument,
	PreparationInput,
} from "../../domains/projects";
import type { ExternalNeed } from "./preparation-investigation";
import {
	issuedPublicTopics,
	type ResearchChoice,
} from "./public-research-topics";

export type Research = (
	choice: ResearchChoice,
	signal: AbortSignal,
	known?: { urls: readonly string[]; search: boolean },
) => Promise<PreparationDocument["external"]>;

const noEvidence = "project_public_evidence_missing";

export async function collectExternal(
	input: PreparationInput,
	needs: ExternalNeed[],
	versions: Record<string, string>,
	research: Research | undefined,
	signal: AbortSignal,
) {
	const { steps } = input;
	const external: PreparationDocument["external"] = [];
	const localOnly = input.choice.externalResearch === "local_only";
	const topics = new Map(
		issuedPublicTopics(versions).map((topic) => [topic.ref, topic]),
	);
	const queries = new Map<
		string,
		{ ref: string; choice: ResearchChoice; required: boolean }
	>();
	const versionFor = (need: ExternalNeed) =>
		need.version === undefined
			? need.topic && topics.get(need.topic)?.version
			: need.version;
	for (const need of needs) {
		const topic = need.topic && topics.get(need.topic);
		const version = versionFor(need);
		if (!topic || !version) continue;
		const { ref, stack } = topic;
		const key = ref + "@" + version;
		queries.set(key, {
			ref,
			choice: { stack, version, topic: topic.topic },
			required: need.required || (queries.get(key)?.required ?? false),
		});
	}
	const hasEvidence = (topic: string | null, version: string) =>
		external.some((item) => item.topic === topic && item.version === version);
	const outstanding = () =>
		needs.filter((need) => {
			const version = versionFor(need);
			return !version || !hasEvidence(need.topic, version);
		});
	if (!needs.length || localOnly || !queries.size || !research) {
		await steps.skip(
			"external",
			"skipped",
			localOnly ? "local_only" : needs.length ? "unavailable" : "unneeded",
		);
	} else {
		const reviewed = new Map<string, Set<string>>();
		const check = async (key: string, search: boolean) => {
			const { ref, choice, required } = queries.get(key)!;
			signal.throwIfAborted();
			const seen = reviewed.get(key) ?? new Set<string>();
			const urls = [
				...new Set(
					external
						.filter(
							({ topic, version, url }) =>
								topic?.startsWith(choice.stack + ":") &&
								version === choice.version &&
								!seen.has(url),
						)
						.map(({ url }) => url),
				),
			];
			if (!search && !urls.length) return;
			reviewed.set(key, new Set([...seen, ...urls]));
			const rows = await research(choice, signal, { urls, search });
			for (const row of rows
				.filter(
					({ version, versionEvidence }) =>
						version === choice.version && versionEvidence,
				)
				.slice(0, 3)) {
				external.push({
					...row,
					id: "W" + (external.length + 1),
					topic: ref,
					required,
				});
			}
		};
		try {
			await steps.run(
				"external",
				[...queries.values()].map(({ choice }) => choice),
				async () => {
					for (const key of queries.keys()) await check(key, true);
					for (const [key, { ref, choice }] of queries)
						if (!hasEvidence(ref, choice.version)) await check(key, false);
					if (
						!external.length ||
						outstanding().some(({ required }) => required)
					)
						throw new Error(noEvidence);
					return external;
				},
				(result) => result,
			);
		} catch (error) {
			if (!(error instanceof Error) || error.message !== noEvidence)
				throw error;
		}
	}
	const pending = outstanding();
	const ready = !pending.some(({ required }) => required);
	const externalStatus = !needs.length
		? "採否に関わる外部調査は不要と判断しました。"
		: localOnly
			? "外部検索は禁止されており、資料の確認が残っています。"
			: !ready
				? "必要な外部資料の論点・適用版を確認できていません。"
				: pending.length && external.length
					? "公式の一次資料を確認しました。任意の未確認事項があります。"
					: external.length
						? "公式の一次資料で論点と適用版を確認しました。"
						: "任意の外部資料を確認できませんでした。";
	return {
		external,
		externalStatus,
		ready,
		unknowns: pending.map(({ reason }) => reason),
	};
}
