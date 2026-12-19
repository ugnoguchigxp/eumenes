import { askBack, type Step } from "./routed-actions";
import {
	fillMessages,
	fillSchema,
	type ArgumentSources,
	type ChoiceCandidate,
} from "./routed-choice";
import { styleOf } from "./routed-search";
import type { Turn } from "./routed-turn";
import { getLogger } from "../../../infrastructure/logger";
import { REPAIR_TOOLCHAIN } from "./diagnostic-evidence";
import {
	argumentFacts,
	assertArgumentMemory,
	knownArgumentInputs,
	memoryInputContext,
	prepareMemoryArguments,
	protectArgumentFacts,
} from "./argument-memory";

const log = getLogger("dialogue");

export type Filled =
	{ fields: Record<string, unknown> } | { step: Step; question?: string };

/** Fill arguments for a particular candidate; a question keeps the request the conversation wrote. */
export function fieldsOf(
	turn: Turn,
	text: string,
	candidate: ChoiceCandidate,
	asked?: string,
	diagnosticProvided = false,
	options?: ArgumentSources,
): Promise<Filled> {
	const inputs = candidate.inputs as { properties?: object } | undefined;
	if (
		!(
			candidate.id === REPAIR_TOOLCHAIN &&
			!diagnosticProvided &&
			turn.routed?.diagnosticRefs?.length
		) &&
		!inputs?.properties &&
		!candidate.targets?.length
	)
		return Promise.resolve({ fields: {} });
	return fill(turn, text, candidate, asked, options);
}

/** The conversation model fills the one candidate's fields (it may also find nothing to ask for, or ask back). */
async function fill(
	turn: Turn,
	text: string,
	candidate: ChoiceCandidate,
	asked?: string,
	options?: ArgumentSources,
): Promise<Filled> {
	const routed = turn.routed!;
	const { deps, input } = turn;
	const canLookup =
		candidate.memoryInputs &&
		deps.memory &&
		input.final.kind === "utterances" &&
		!turn.argumentMemorySearched &&
		!turn.executed.some(({ call }) => call.name === "read_memory") &&
		deps.store.read((db) => deps.memory!.readyInTransaction(db));
	let facts = argumentFacts(turn, candidate);
	const choose = (known?: Record<string, unknown>) =>
		turn.choose(
			fillMessages({
				style: styleOf(turn),
				routed,
				candidate,
				utterance: text,
				...options,
				memoryContext: memoryInputContext(candidate, facts, known, !!canLookup),
				afterMemoryLookup: !!known,
			}),
			fillSchema(
				candidate,
				routed,
				candidate.memoryInputs
					? {
							lookup: !!canLookup && !known,
							refs: [...facts.keys()],
							afterLookup: !!known,
						}
					: undefined,
			),
			undefined,
			"fill",
		);
	const question = (say: string): Filled =>
		options?.questionMode === "save"
			? { step: "done", question: say }
			: { step: askBack(turn, say, asked) };
	let chosen = await choose();
	let known: Record<string, unknown> | undefined;
	if (chosen && chosen !== "cut" && chosen.choice === "lookup_memory") {
		if (
			!canLookup ||
			!onlyKeys(chosen, ["choice", "query", "knownInputs"]) ||
			typeof chosen.query !== "string" ||
			!chosen.query.trim() ||
			chosen.query.length > 60
		)
			return { step: "talk" };
		known =
			knownArgumentInputs(chosen.knownInputs, candidate, options) ?? undefined;
		if (!known) return { step: "talk" };
		turn.argumentMemorySearched = true;
		const found = argumentFacts(turn, candidate, chosen.query);
		for (const fact of found.values())
			facts.set(`fact_${facts.size + 1}`, fact);
		protectArgumentFacts(turn, facts);
		log.info("dialogue.argument_memory_read", { count: found.size });
		chosen = await choose(known);
		assertArgumentMemory(turn);
	}
	log.info("dialogue.choice_made", {
		kind: "fill",
		decision:
			chosen === "cut" || !chosen
				? "unreadable"
				: chosen.choice === "ask"
					? "ask"
					: chosen.choice === "none"
						? "none"
						: "fill",
	});
	if (chosen === "cut" || !chosen || chosen.choice === "none")
		return { step: "talk" };
	if (
		chosen.choice === "ask" &&
		(!canLookup || !!known) &&
		typeof chosen.say === "string" &&
		chosen.say.trim() &&
		onlyKeys(chosen, ["choice", "say"])
	)
		return question(chosen.say);
	if (
		chosen.choice === "use_memory" &&
		candidate.memoryInputs &&
		onlyKeys(chosen, [
			"choice",
			"memoryRef",
			"quote",
			"say",
			...(!known ? ["knownInputs"] : []),
		])
	) {
		const partial =
			known ?? knownArgumentInputs(chosen.knownInputs, candidate, options);
		const inputs =
			partial &&
			(await prepareMemoryArguments(turn, candidate, facts, chosen, partial));
		if (inputs) return { fields: { choice: candidate.id, inputs } };
		return question(
			typeof chosen.say === "string" &&
				chosen.say.trim() &&
				chosen.say.length <= 80
				? chosen.say
				: "対象の場所を教えてもらえますか？",
		);
	}
	if (chosen.choice !== candidate.id) return { step: "talk" };
	if (candidate.memoryInputs) {
		if (known || !onlyKeys(chosen, ["choice", "inputs"]))
			return { step: "talk" };
		const selected = chosen.inputs as Record<string, unknown> | undefined;
		const primary = selected?.[candidate.memoryInputs.fields[0]!];
		// A complete set may use an explicit locality. A value from personal records
		// takes the witnessed branch, even when those records were already displayed.
		const explicit = [
			options?.originalRequest ?? turn.utterance,
			...(options?.referencedHistory ?? [])
				.filter(({ speaker }) => speaker === "user")
				.map(({ text }) => text),
		];
		const disclosed =
			typeof primary === "string" &&
			explicit.some((source) =>
				source.normalize("NFKC").includes(primary.normalize("NFKC")),
			);
		const previous = options?.previousInputs;
		const reused =
			!!previous &&
			candidate.memoryInputs.fields.every(
				(key) => selected?.[key] === previous[key],
			);
		if (!disclosed && !reused)
			return question("対象の場所を教えてもらえますか？");
	}
	return { fields: chosen };
}

function onlyKeys(
	value: Record<string, unknown>,
	allowed: readonly string[],
): boolean {
	return Object.keys(value).every((key) => allowed.includes(key));
}
