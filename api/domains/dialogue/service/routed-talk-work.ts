import { getLogger } from "../../../infrastructure/logger";
import { systemContext } from "../../../infrastructure/system-context";
import type { AgentToolDefinition } from "../contracts";
import { delegateArgs, TOOL_NAMES } from "./generation-tools";
import { handWith, type Fields } from "./routed-actions";
import type { ChoiceCandidate } from "./routed-choice";
import { offerSources } from "./conversation-offers";
import { retainedChoice, switchingOf } from "./routed-search";
import { fieldsOf } from "./routed-fields";
import type { Turn } from "./routed-turn";
import { ASK_STEP } from "./tool-exchange";
import { latestInstantInputsInTransaction } from "./work-intent";

/** The resources `## State` presents that go with a request, at most. */
const RESOURCE_REFS = 8;
/** What a search's query and a hand-over's request keep of the reply's words. */
const QUERY_CHARS = 2000;
const REQUEST_CHARS = 8000;
const log = getLogger("dialogue");

/**
 * What `delegate` may do to work already handed over (the agent's `assignments`): the user's answer to its question,
 * a change of its conditions, calling it off, or deciding a registered goal's start confirmation.
 */
export const ASSIGNMENT_ACTIONS = [
	"answer",
	"amend",
	"cancel",
	"approve",
	"decline",
] as const;

/** The reply's two tools; what they do is the host's text, when to use them the agent's rules. */
export const TALK_WORK_TOOLS: readonly AgentToolDefinition[] = [
	{
		name: TOOL_NAMES.search,
		description: systemContext("dialogue.contexts.local.talk-find", {}),
		parameters: {
			type: "object",
			additionalProperties: false,
			required: ["query"],
			properties: { query: { type: "string" } },
		},
	},
	{
		name: TOOL_NAMES.delegate,
		description: systemContext("dialogue.contexts.local.talk-delegate", {}),
		parameters: {
			type: "object",
			additionalProperties: false,
			required: ["toolchain", "request"],
			properties: {
				toolchain: {
					type: "string",
					minLength: 1,
					description: "提示された宛先候補ID",
				},
				request: {
					type: "string",
					minLength: 1,
					maxLength: REQUEST_CHARS,
					description: "担当への作業指示全文",
				},
				inputs: {
					type: "object",
					additionalProperties: true,
					description: "候補の commandInputs に示された項目だけ",
				},
				diagnosticRef: { type: "string", description: "該当診断参照 e<n>" },
				refs: {
					type: "array",
					maxItems: RESOURCE_REFS,
					items: { type: "string", pattern: "^a[0-9]+$" },
					description:
						"依頼で指定された資料番号だけ。画像を読む担当には対象画像の番号を1件渡す。",
				},
				resolveUnsaved: {
					type: "string",
					enum: ["discard"],
					description:
						"切替の確認待ちで、未保存作業の破棄と切替に利用者が明確に同意したときだけ",
				},
				assignment: {
					type: "object",
					additionalProperties: false,
					required: ["id", "action"],
					description:
						"assignments の操作。答え・変更後の条件は request。登録目標の着手確認への本人の明示の同意は approve、見送りは decline。request に今回の発言をそのまま引用する。",
					properties: {
						id: { type: "string" },
						action: { type: "string", enum: [...ASSIGNMENT_ACTIONS] },
					},
				},
			},
		},
	},
];

type Answer = { content: string; end?: boolean };

const answer = (value: Record<string, unknown>, end = false): Answer => ({
	content: JSON.stringify(value),
	...(end ? { end: true } : {}),
});

const SAFE_ISSUE_TOKEN = /^[a-zA-Z0-9._\-[\]]+$/;

/** Extract safe path/reason pairs from validation failures without forwarding raw input values. */
function safeIssues(raw: unknown): Array<{ path: string; reason: string }> {
	if (!Array.isArray(raw)) return [];
	return raw.slice(0, 8).flatMap((entry) => {
		if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
		const item = entry as { path?: unknown; reason?: unknown };
		return typeof item.path === "string" &&
			typeof item.reason === "string" &&
			item.path.length <= 80 &&
			item.reason.length <= 80 &&
			SAFE_ISSUE_TOKEN.test(item.path) &&
			SAFE_ISSUE_TOKEN.test(item.reason)
			? [{ path: item.path, reason: item.reason }]
			: [];
	});
}

/** The talk turn's hand-over tools for one reply: `delegate` takes a toolchain this conversation has been offered. */
export function createTalkWork(turn: Turn) {
	const found = new Map<string, ChoiceCandidate>(
		turn.input.offers?.map(({ card }) => [card.id, retainedChoice(turn, card)]),
	);
	const lastInstantInputs = new Map<string, Record<string, unknown>>();
	const tools = TALK_WORK_TOOLS;

	async function find(args: Record<string, unknown>): Promise<Answer> {
		const query = typeof args.query === "string" ? args.query.trim() : "";
		if (!query || query.length > QUERY_CHARS)
			return answer({ candidates: [], code: "invalid_arguments" });
		const searched = await turn.act(TOOL_NAMES.search, {
			query,
		});
		if ("refused" in searched)
			return answer({ candidates: [], code: searched.refused.message });
		const result = searched.outcome.result as {
			candidates?: Array<
				ChoiceCandidate & { produces?: readonly string[]; role?: string }
			>;
			code?: unknown;
			unavailable?: Array<{ id: string; title: string; role?: string }>;
		};
		found.clear();
		const shown: Record<string, unknown>[] = [];
		for (const card of searched.outcome.search?.cards ?? []) {
			if (card.read) continue;
			const choice = result.candidates?.find((c) => c.id === card.id);
			if (!choice) continue;
			found.set(card.id, choice);
			shown.push({
				id: card.id,
				title: card.title,
				summary: card.summary,
				useWhen: card.useWhen,
				...(card.avoidWhen?.length ? { avoidWhen: card.avoidWhen } : {}),
				execution: choice.execution,
				...(choice.execution === "task" && choice.inputs
					? { inputs: choice.inputs }
					: {}),
				...(choice.commandInputs
					? { commandInputs: choice.commandInputs }
					: {}),
				...(choice.produces?.length ? { produces: choice.produces } : {}),
				...(choice.role ? { role: choice.role } : {}),
			});
		}
		// Named or standing assignees that are not available now: said, so no other one is offered in their place.
		const unavailable = result.unavailable?.length
			? { unavailable: result.unavailable }
			: {};
		// Later turns see of this search what the reply saw.
		const kept = turn.exchange.at(-1);
		if (kept?.name === TOOL_NAMES.search)
			kept.result = {
				sources: turn.deps.store.read((db) =>
					offerSources(
						turn.deps,
						db,
						turn.input.final.kind === "utterances"
							? turn.input.final.messageIds
							: [],
					),
				),
				candidates: shown.map((c) => ({
					...c,
					revisionId: searched.outcome.search!.cards.find(
						(card) => card.id === c.id,
					)!.revisionId,
				})),
				...(typeof result.code === "string" ? { code: result.code } : {}),
			};
		return answer({
			candidates: shown,
			...unavailable,
			...(shown.length
				? {
						// How to ask one of them: said with the candidates, not in every reply's system.
						rule: systemContext("dialogue.contexts.local.talk-find-rule", {}),
					}
				: {
						code:
							typeof result.code === "string" ? result.code : "no_candidate",
					}),
		});
	}

	async function delegate(args: Record<string, unknown>): Promise<Answer> {
		// Work already handed over is the agency's: its host takes the call before it comes here, and a conversation
		// without one has no assignments.
		if (args.assignment !== undefined)
			return answer({ delegated: false, code: "assignment_unavailable" });
		const request = typeof args.request === "string" ? args.request.trim() : "";
		if (!request || request.length > REQUEST_CHARS)
			return answer({
				delegated: false,
				code: "invalid_arguments",
				field: "request",
			});
		if (args.resolveUnsaved !== undefined) return discard(args, request);
		if (typeof args.toolchain !== "string")
			return answer({
				delegated: false,
				code: "invalid_arguments",
				field: "toolchain",
			});
		if (!args.toolchain.trim() || !found.size)
			return answer({
				delegated: false,
				code: "toolchain_search_required",
				next: TOOL_NAMES.search,
			});
		const choice = found.get(args.toolchain);
		// Not among the candidates held for this turn (never found, or its saved revision was replaced): the reply searches
		// again rather than ending the turn on the refusal (2026-12-06: the saved Claude Code candidate was dropped after its
		// revision changed, and the agent told the person the request failed).
		if (!choice)
			return answer({
				delegated: false,
				code: "unknown_toolchain",
				next: TOOL_NAMES.search,
			});
		const selectedRefs = delegateArgs.shape.refs.safeParse(args.refs);
		if (!selectedRefs.success) {
			log.warn("dialogue.operation_rejected", {
				kind: TOOL_NAMES.delegate,
				reason: "invalid_refs",
			});
			return answer({
				delegated: false,
				code: "invalid_arguments",
				field: "refs",
			});
		}
		// The reply owns the request. The fill supplies arguments specific to the selected toolchain.
		const inputs = delegateArgs.shape.inputs.safeParse(args.inputs);
		if (!inputs.success || (inputs.data && !choice.commandInputs))
			return answer({
				delegated: false,
				code: "invalid_arguments",
				field: "inputs",
			});
		const previousInputs =
			choice.execution === "instant"
				? (lastInstantInputs.get(choice.id) ??
					turn.deps.store.read((db) =>
						latestInstantInputsInTransaction(
							turn.deps,
							db,
							turn.input.conversationId,
							(turn.input.routed?.workHistory ?? []).map(({ id }) => id),
							choice.id,
						),
					))
				: undefined;
		const said = turn.said();
		const filled = await fieldsOf(
			turn,
			request,
			choice,
			request,
			typeof args.diagnosticRef === "string",
			{
				originalRequest: turn.utterance,
				...(previousInputs ? { previousInputs } : {}),
			},
		);
		if ("step" in filled) {
			if (filled.step !== "done")
				return answer({ delegated: false, code: "request_unclear" });
			// The host asks and records the request so the next conversation turn can use the reply.
			if (turn.said() !== said) return answer({ asked: true }, true);
			if (turn.exchange.at(-1)?.name === ASK_STEP) turn.exchange.pop();
			return answer({ delegated: false, code: "request_unclear" });
		}
		if (choice.execution === "instant") {
			const nextInputs = filled.fields.inputs ?? {};
			const answered = await turn.act(TOOL_NAMES.delegate, {
				toolchain: choice.id,
				inputs: nextInputs,
			});
			if ("refused" in answered) {
				const issues = safeIssues(answered.refused.issues);
				return answer({
					answered: false,
					code: turn.reasonOf(answered.refused),
					...(issues.length ? { issues } : {}),
				});
			}
			const result = answered.outcome.result as {
				answered?: unknown;
				answer?: unknown;
				needsInput?: unknown;
				code?: unknown;
				issues?: unknown;
			};
			// The reply tells the answer in its own words (a read's result does the same).
			if (result.answered === true && typeof result.answer === "string") {
				const needsInput = result.needsInput === true;
				if (
					!needsInput &&
					nextInputs &&
					typeof nextInputs === "object" &&
					!Array.isArray(nextInputs)
				)
					lastInstantInputs.set(
						choice.id,
						nextInputs as Record<string, unknown>,
					);
				return answer({
					answered: true,
					answer: result.answer,
					...(needsInput ? { needsInput: true } : {}),
				});
			}
			const issues = safeIssues(result.issues);
			return answer({
				answered: false,
				code: typeof result.code === "string" ? result.code : "no_answer",
				...(issues.length ? { issues } : {}),
			});
		}
		const resources = turn.routed!.resources.slice(0, RESOURCE_REFS);
		// Unsaved work is let go only by the reply's own word on a switch that waits for it (`discard` above).
		const { resolveUnsaved: _unsaved, ...given } = filled.fields;
		const fields: Fields = {
			...(resources.length && !(choice.execution === "task" && choice.inputs)
				? { refs: resources }
				: {}),
			...given,
			...(inputs.data ? { inputs: inputs.data } : {}),
			...(selectedRefs.data === undefined ? {} : { refs: selectedRefs.data }),
			...(typeof args.diagnosticRef === "string"
				? { diagnosticRef: args.diagnosticRef }
				: {}),
			request,
		};
		const step = await handWith(turn, choice, fields, request);
		// The conversation went to a session (the host's announcement is the run's answer): the reply ends. An
		// assignment is the agent's: the reply goes on and tells the user in its own words.
		if (step === "done") return answer({ delegated: true }, true);
		if (typeof step === "object" && "assigned" in step)
			return answer(step.assigned);
		if (typeof step === "object" && step.question)
			return answer({
				delegated: false,
				code: step.code,
				question: step.question,
			});
		return answer({
			delegated: false,
			code: typeof step === "object" ? step.retry : "not_delegated",
		});
	}

	/**
	 * The user agreed to let the unsaved work go: the request goes to the toolchain the switch waits for, whatever
	 * the call names, and only while this turn's records hold such a switch.
	 */
	async function discard(
		args: Record<string, unknown>,
		request: string,
	): Promise<Answer> {
		const switching = switchingOf(turn);
		if (!switching || args.resolveUnsaved !== "discard")
			return answer({ delegated: false, code: "switch_unavailable" });
		const step = await handWith(
			turn,
			retainedChoice(turn, switching.card),
			{
				request,
				resolveUnsaved: "discard",
				...(turn.routed!.switchTarget
					? { target: turn.routed!.switchTarget }
					: {}),
			},
			request,
		);
		return step === "done"
			? answer({ delegated: true }, true)
			: answer({
					delegated: false,
					code:
						typeof step === "object" && "retry" in step
							? step.retry
							: "switch_unavailable",
				});
	}

	return {
		tools,
		handles: (name: string) => tools.some((tool) => tool.name === name),
		call(name: string, args: Record<string, unknown>) {
			return name === TOOL_NAMES.search ? find(args) : delegate(args);
		},
	};
}
