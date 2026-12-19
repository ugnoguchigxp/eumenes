import type { Database } from "bun:sqlite";
import { getLogger } from "../../../infrastructure/logger";
import { measureStage } from "../../../infrastructure/performance";
import type { ToolchainCard } from "../../capabilities";
import { isSystemPrompt } from "../contracts";
import type { ToolchainRoutingPort } from "../contracts/toolchains";
import {
	availableToolchainsInTransaction,
	screenAllowsToolchain,
} from "./delegate-conversation";
import { availableReadTools } from "./executor-read";
import { TOOL_NAMES, toolRejection, type ParsedCall } from "./generation-tools";
import { preparedScreenIsCurrent } from "./run-screen";
import { sessionTargetsInTransaction } from "./specialist-context";

import {
	candidateOf,
	type ExecutorContext,
	type ToolOutcome,
} from "./executor-context";

const log = getLogger("dialogue");
/** How a search marks the development assignee the settings name. */
export const DEVELOPMENT_ROLE = "既定の開発担当";
/** How many of the user's latest utterances, this one included, may name the assignee of a search. */
const NAMING_UTTERANCES = 6;

/**
 * The user's own latest words, newest first: the utterance of this run and those before it. A name given a few turns
 * earlier still says whom the work is for.
 */
function userMentions(
	deps: ExecutorContext["deps"],
	db: Database,
	run: { conversationId: string; inputMessageId: string },
) {
	const own = deps.conversation.messageInTransaction(db, run.inputMessageId);
	const before = deps.conversation
		.turnsBeforeInTransaction(
			db,
			run.conversationId,
			run.inputMessageId,
			NAMING_UTTERANCES * 3,
		)
		.filter(
			(message) =>
				message.role === "user" &&
				!deps.memory?.isSourceRevokedInTransaction(db, message.id),
		);
	return [
		...(own?.message.role === "user" ? [own.message] : []),
		...before.reverse(),
	]
		.slice(0, NAMING_UTTERANCES)
		.map((message) => message.text);
}
/** What an instant toolchain's adapter may hand back as the answer. */
// An answer, or a read resource (at most 600 estimated tokens) with its JSON frame.
const INSTANT_MAX_CHARS = 2000;

/* The search for toolchains, the instant answers, and the trace of an answer (sections 6.1, 6.2, 6.5). */
export async function find(
	x: ExecutorContext,
	call: ParsedCall,
	query: string,
	signal: AbortSignal,
	standingAssignee?: string | null,
): Promise<ToolOutcome> {
	const { deps, offered, current, acted } = x;
	const { store, toolchains } = deps;
	if (!toolchains) return { result: { candidates: [] } };
	// The record keeps the query's vector (the procedures and the past choices are found by it).
	let embeddingFailed = false;
	const vector = await measureStage("dialogue", "query_embedding", () =>
		toolchains.embedQuery(query, signal),
	).catch(() => {
		signal.throwIfAborted();
		embeddingFailed = true;
		return undefined;
	});
	signal.throwIfAborted();
	return store.write((tx) => {
		const run = current(tx);
		// A host-written prompt (a schedule, a notice) acts for no one present: it starts no work.
		if (isSystemPrompt(run.sourceKind))
			return { result: { candidates: [], code: "not_from_user" } };
		// The development assignee the settings name stands in every search (the user's decision, 2026-12-05).
		const development =
			deps.larm.snapshotInTransaction?.(tx).development?.defaultAgent ?? null;
		const standing =
			standingAssignee === undefined ? development : standingAssignee;
		const route = toolchains.routeInTransaction(tx, {
			runId: run.id,
			text: query,
			...(vector ? { query: vector } : {}),
			// The read tools are found by the same search (spec conversation-read-tools-design 2026-10-31 §2.6).
			available: new Set([
				...availableToolchainsInTransaction(
					deps,
					tx,
					preparedScreenIsCurrent(deps, x.input) ? run : undefined,
				),
				...availableReadTools(deps, tx),
			]),
			strict: true,
			lexicalFallback: true,
			mentions: userMentions(deps, tx, run),
			...(standing ? { standing: [standing] } : {}),
		});
		x.state.search = {
			route,
			text: query,
			...(vector ? { query: vector } : {}),
		};
		offered.clear();
		x.state.newlyOffered.clear();
		for (const card of route.cards) {
			offered.set(card.id, card);
			x.state.newlyOffered.add(card.id);
		}
		acted(tx, `find_toolchain:${call.call.id}`, {
			action: "find_toolchain",
			candidates: route.cards.map((card) => ({
				id: card.id,
				title: card.title,
			})),
		});
		log.info("dialogue.candidates_selected", {
			candidateCount: route.cards.length,
			retrieval: route.retrieval,
			...(route.unavailable?.length
				? { unavailable: route.unavailable.map((u) => u.id).join(",") }
				: {}),
		});
		return {
			result: {
				...(embeddingFailed
					? { code: "embedding_unavailable", retrieval: route.retrieval }
					: {}),
				candidates: route.cards.map((card) => ({
					...candidateOf(
						card,
						sessionTargetsInTransaction(deps, tx, card, run.id),
						(card.produces ?? []).flatMap(
							(kind) => deps.resources?.registry.kind(kind)?.label ?? [],
						),
					),
					...(card.id === development ? { role: DEVELOPMENT_ROLE } : {}),
				})),
				// Named or standing but not available now: the reply says so and offers no other assignee for it.
				...(route.unavailable?.length
					? {
							unavailable: route.unavailable.map(({ id, title }) => ({
								id,
								title,
								...(id === development ? { role: DEVELOPMENT_ROLE } : {}),
							})),
						}
					: {}),
			},
			search: { cards: route.cards, ...(vector ? { query: vector } : {}) },
		};
	});
}

/** An instant toolchain answers inside the generation: no announcement and no TODO (section 6.5). */
export async function instant(
	x: ExecutorContext,
	_call: ParsedCall,
	card: ToolchainCard,
	raw: Record<string, unknown> | undefined,
	signal: AbortSignal,
): Promise<ToolOutcome> {
	const { deps, current, acted } = x;
	const { store, toolchains } = deps;
	const parsed = card.instant!.parse(raw ?? {});
	if (!parsed.ok)
		throw toolRejection(
			"invalid_tool_arguments",
			parsed.issues?.length
				? parsed.issues.map(({ path, reason }) => ({
						tool: TOOL_NAMES.delegate,
						path: path === "inputs" ? "inputs" : `inputs.${path}`,
						reason,
					}))
				: [
						{
							tool: TOOL_NAMES.delegate,
							path: "inputs",
							reason: "invalid_instant_inputs",
						},
					],
		);
	// Every authority is checked before the adapter runs, not only after.
	const authorize = (db: Database) => {
		signal.throwIfAborted();
		const run = current(db);
		const { runtime } = toolchains!.resolveInTransaction(db, card.revisionId);
		const screenRun = preparedScreenIsCurrent(deps, x.input) ? run : undefined;
		return {
			run,
			allowed: screenAllowsToolchain(deps, db, screenRun, runtime),
		};
	};
	const prepared = store.read((db) => {
		const { run, allowed } = authorize(db);
		return {
			conversationId: run.conversationId,
			allowed,
			instant: allowed
				? toolchains!.instantInTransaction?.(db, card.revisionId)
				: undefined,
		};
	});
	if (!prepared.instant)
		return {
			result: {
				answered: false,
				code: prepared.allowed ? "toolchain_unavailable" : "screen_closed",
			},
		};
	const started = Date.now();
	const answered = await prepared.instant.run(parsed.value, signal, {
		conversationId: prepared.conversationId,
		assertCurrent: (db) => {
			const { allowed } = db ? authorize(db) : store.read(authorize);
			if (!allowed) throw new Error("screen_closed");
		},
	});
	signal.throwIfAborted();
	const answer =
		answered.ok &&
		answered.answer.trim() &&
		answered.answer.length <= INSTANT_MAX_CHARS
			? answered.answer.trim()
			: null;
	const needsInput = answered.ok && answered.needsInput === true;
	log[answer ? "info" : "warn"]("dialogue.instant_answered", {
		toolchainId: card.id,
		durationMs: Date.now() - started,
		...(answer
			? needsInput
				? { needsInput: true }
				: {}
			: { reason: answered.ok ? "answer_invalid" : answered.code }),
	});
	await store.write((tx) => {
		current(tx);
		acted(tx, `delegate:${card.id}:instant`, {
			action: "delegate",
			toolchain: card.id,
			instant: true,
			answered: !!answer,
		});
	});
	if (answer && !needsInput) x.state.instant = { card, inputs: parsed.value };
	return answer
		? {
				result: {
					answered: true,
					answer,
					...(needsInput ? { needsInput: true } : {}),
				},
			}
		: {
				result: {
					answered: false,
					// Why it has no answer, for the reply that takes the request over.
					...(answered.ok ? {} : { code: answered.code }),
					...(!answered.ok && answered.issues?.length
						? { issues: answered.issues }
						: {}),
					...(prepared.instant.fallback
						? { fallback: prepared.instant.fallback.toolchainId }
						: {}),
				},
			};
}

/**
 * The trace of an utterance generation that answered without handing work over. `refused`: it asked a toolchain
 * and every such call was refused (its output broke the contract).
 */
export function answered(
	x: ExecutorContext,
	refused = false,
): Omit<
	Parameters<ToolchainRoutingPort["recordSelectionInTransaction"]>[1],
	"runId"
> {
	const { input } = x;
	// An instant toolchain's answer, a read the search offered, or the work handed to the agent as its assignment
	// is that one's decision with its request.
	const used = x.state.instant ?? x.state.read;
	const chosen = used
		? {
				card: used.card,
				request:
					used === x.state.instant && input.argumentMemory
						? undefined
						: JSON.stringify(used.inputs),
			}
		: x.state.assigned;
	return {
		conversationId: input.conversationId,
		retrieval: x.state.search?.route.retrieval ?? "none",
		candidates: (x.state.search?.route.cards ?? []).map((card) => ({
			toolchainId: card.id,
			revisionId: card.revisionId,
			functionName: card.functionName,
			...card.score,
		})),
		historyRefs:
			x.state.search?.route.past.map((past) => past.selectionId) ?? [],
		...(chosen
			? {
					decision: "toolchain" as const,
					toolchainId: chosen.card.id,
					toolchainRevisionId: chosen.card.revisionId,
					functionName: chosen.card.functionName,
					request: chosen.request,
				}
			: { decision: refused ? ("rejected" as const) : ("answer" as const) }),
		...(x.state.search?.query ? { query: x.state.search.query } : {}),
	};
}
