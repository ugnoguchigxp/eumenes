import type { Database } from "bun:sqlite";
import { getLogger } from "../../../infrastructure/logger";
import { StaleAnswerInput } from "../../inference";
import type { MemoryService } from "../../memory";
import type { GenerateInput } from "./context";
import { lineText } from "./input-text";
import type { ArgumentSources, ChoiceCandidate } from "./routed-choice";
import type { Turn } from "./routed-turn";

const log = getLogger("dialogue");
type Fact = ReturnType<MemoryService["argumentFactsInTransaction"]>[number];
type Proof = NonNullable<GenerateInput["argumentMemory"]>;

export function argumentMemoryCurrent(
	db: Database,
	memory: MemoryService | undefined,
	proof: Proof | undefined,
): boolean {
	if (!proof) return true;
	try {
		return !!memory?.argumentFactsCurrentInTransaction(
			db,
			proof.itemIds,
			proof.sources,
		);
	} catch {
		return false;
	}
}

export function assertArgumentMemory(turn: Turn) {
	turn.signal.throwIfAborted();
	if (
		!turn.deps.store.read((db) =>
			argumentMemoryCurrent(db, turn.deps.memory, turn.input.argumentMemory),
		)
	)
		throw new StaleAnswerInput();
}

function rememberFacts(input: GenerateInput, facts: Iterable<Fact>) {
	const itemIds = new Set(input.argumentMemory?.itemIds);
	const sources = new Set(input.argumentMemory?.sources);
	for (const fact of facts) {
		itemIds.add(fact.id);
		for (const source of fact.refs.sources) sources.add(source);
	}
	if (itemIds.size)
		input.argumentMemory = { itemIds: [...itemIds], sources: [...sources] };
}

export function argumentFacts(
	turn: Turn,
	candidate: ChoiceCandidate,
	query?: string,
): Map<string, Fact> {
	const { deps, input } = turn;
	const memory = deps.memory;
	if (!candidate.memoryInputs || !memory || input.final.kind !== "utterances")
		return new Map();
	const facts = deps.store.readSnapshot((db) =>
		memory.argumentFactsInTransaction(
			db,
			query === undefined
				? { displayed: input.memoryItemIds }
				: { query, shown: input.memoryItemIds },
		),
	);
	return new Map(facts.map((fact, index) => [`fact_${index + 1}`, fact]));
}

export function memoryInputContext(
	candidate: ChoiceCandidate,
	facts: ReadonlyMap<string, Fact>,
	known?: Readonly<Record<string, unknown>>,
	canLookup = false,
) {
	const fields = candidate.memoryInputs?.fields;
	if (!fields) return undefined;
	return [
		"## Argument evidence",
		`記憶から補える入力欄: ${fields.join(", ")}`,
		...(canLookup && !known
			? [
					"必要な値を今の資料で決められない場合は lookup_memory。検索結果を確認した後に質問できます。",
				]
			: []),
		...(candidate.memoryInputs?.guidance
			? [`対象を選ぶ条件: ${lineText(candidate.memoryInputs.guidance)}`]
			: []),
		...(known ? [`変更しない入力: ${lineText(JSON.stringify(known))}`] : []),
		...Array.from(
			facts,
			([ref, { text, source, since, until }]) =>
				`- ${ref} ${lineText(JSON.stringify({ text, source, since, until }))}`,
		),
	].join("\n");
}

export function knownArgumentInputs(
	raw: unknown,
	candidate: ChoiceCandidate,
	options: ArgumentSources | undefined,
) {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	const inputs = raw as Record<string, unknown>;
	const schema = candidate.inputs as
		{ properties?: Record<string, unknown>; required?: string[] } | undefined;
	const fields = candidate.memoryInputs?.fields ?? [];
	for (const key of Object.keys(inputs)) {
		if (!Object.hasOwn(schema?.properties ?? {}, key)) return null;
		if (
			fields.includes(key) &&
			(typeof inputs[key] !== "string" ||
				!(options?.originalRequest ?? "").includes(inputs[key]))
		)
			return null;
	}
	if (
		(schema?.required ?? []).some(
			(key) => !fields.includes(key) && !Object.hasOwn(inputs, key),
		)
	)
		return null;
	return inputs;
}

export function protectArgumentFacts(
	turn: Turn,
	facts: ReadonlyMap<string, Fact>,
) {
	rememberFacts(turn.input, facts.values());
	assertArgumentMemory(turn);
}

export async function prepareMemoryArguments(
	turn: Turn,
	candidate: ChoiceCandidate,
	facts: ReadonlyMap<string, Fact>,
	chosen: Record<string, unknown>,
	known: Readonly<Record<string, unknown>>,
) {
	if (
		!candidate.memoryInputs ||
		typeof chosen.memoryRef !== "string" ||
		typeof chosen.quote !== "string" ||
		chosen.quote.length > 80 ||
		!chosen.quote.trim()
	)
		return null;
	const picked = facts.get(chosen.memoryRef);
	if (!picked?.text.includes(chosen.quote)) return null;
	protectArgumentFacts(turn, facts);
	const prepare = turn.deps.store.read(
		(db) =>
			turn.deps.toolchains?.instantInTransaction?.(
				db,
				candidate.memoryInputs!.revisionId,
			)?.prepareMemoryInputs,
	);
	if (!prepare) return null;
	const additions = await prepare(chosen.quote, known, turn.signal);
	assertArgumentMemory(turn);
	if (!additions) return null;
	const inputs = { ...known };
	for (const [field, value] of Object.entries(additions)) {
		if (!candidate.memoryInputs.fields.includes(field)) return null;
		if (!Object.hasOwn(inputs, field)) inputs[field] = value;
		else if (inputs[field] !== value) return null;
	}
	log.info("dialogue.argument_memory_resolved", { count: facts.size });
	return inputs;
}
