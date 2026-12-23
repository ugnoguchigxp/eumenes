import { source, currentWorkSources } from "./work-sources";
export {
	currentWorkSources,
	previousInstantInputsInTransaction,
	latestInstantInputsInTransaction,
	featureEvidenceInTransaction,
} from "./work-sources";
import { z } from "zod";
import { SET_QUIET } from "eumenes-agency/agenda";
import { silentDecision } from "../../inference";
import { replyIntake, silentIntake, replyVariants } from "./reply-intake";
import type { Database } from "bun:sqlite";
import { action, intentChoices, developmentSchema } from "./work-intent-schema";
import { getLogger } from "../../../infrastructure/logger";
import { systemContext } from "../../../infrastructure/system-context";
import { readToolInputs } from "../../capabilities";
import { byId } from "../repository";
import {
	saveWorkIntake,
	workIntake,
	type WorkIntake,
	type WorkSource,
} from "../repository/work-intake";
import { artifactLaunchers } from "./artifact-open";
import { currentImagesInTransaction } from "./shared-files";
import { DISPLAY_RECEIPT, type DialogueDeps } from "./context";
import {
	isOperationChoice,
	parseOperationChoice,
	type ConversationOperations,
} from "./conversation-operations";
import { generationStale } from "./generation-stream";
import { operationRejection } from "./operation-authority";
import type { Turn } from "./routed-turn";
import { isAgendaSnapshot } from "../contracts/agency-always-on";
import { agencyRecord } from "../repository/agency";

const log = getLogger("dialogue");

type ArtifactIntent = {
	kind: "open_artifact" | "read_screen_result";
	query: string;
	sources: WorkSource[];
	screenOnly: boolean;
};

type IntakeTurn = {
	deps: DialogueDeps;
	input: Pick<
		Turn["input"],
		"conversationId" | "inputMessageId" | "final" | "codexLog" | "messages"
	> & {
		routed?: Pick<
			NonNullable<Turn["input"]["routed"]>,
			"workHistory" | "closedScreenTitle" | "resources"
		>;
	};
	routed?: Pick<NonNullable<Turn["routed"]>, "resources" | "diagnosticRefs">;
};

export function inputOf(
	turn: IntakeTurn,
	recalledIds: readonly string[] = [],
	excluded?: ReadonlySet<string>,
	pending?: { text: string; createdAt: string },
) {
	const { deps, input } = turn;
	return deps.store.read((db) => {
		const own = pending
			? {
					message: {
						...pending,
						id: input.inputMessageId,
						role: "user" as const,
					},
					ordinal: Number.POSITIVE_INFINITY,
					revision: "",
				}
			: source(deps, db, input.conversationId, input.inputMessageId);
		if (
			own?.message.role !== "user" ||
			input.final.kind !== "utterances" ||
			!input.final.messageIds.includes(own.message.id)
		)
			return null;
		const recalled = new Set(recalledIds);
		const recent = input.routed?.workHistory ?? [];
		const ids = new Set([
			...recent.map(({ id }) => id),
			...input.final.messageIds,
			...recalled,
		]);
		const history = [...ids]
			.flatMap((id) => {
				const found = source(deps, db, input.conversationId, id);
				if (
					!found ||
					found.ordinal >= own.ordinal ||
					(excluded?.has(id) && !recalled.has(id))
				)
					return [];
				return [
					{
						id,
						speaker: found.message.role === "user" ? "user" : "agent",
						text:
							input.codexLog && !deps.jointCodexIntake
								? found.message.text
								: found.message.text.slice(0, 1600),
						createdAt: found.message.createdAt,
						revision: found.revision,
						runId: found.message.runId,
						ordinal: found.ordinal,
						recalled: recalled.has(id),
					},
				];
			})
			.sort((a, b) => a.ordinal - b.ordinal);
		const following = input.final.messageIds.flatMap((id) => {
			const found = source(deps, db, input.conversationId, id);
			return found?.message.role === "user" && found.ordinal > own.ordinal
				? [
						{
							id,
							speaker: "user" as const,
							text: found.message.text,
							revision: found.revision,
						},
					]
				: [];
		});
		// A search can identify an earlier subject, but cannot turn a past answer
		// into the current proposal. Background utterances have no run of their own.
		const previous = history.findLast(
			(h) =>
				h.speaker === "agent" &&
				h.runId &&
				recent.some((entry) => entry.id === h.id && !entry.beforeClose),
		);
		const prior = previous?.runId ? workIntake(db, previous.runId) : null;
		const displayed = previous?.runId
			? byId(db, previous.runId)?.artifactOpenRevisionId
			: undefined;
		const proposalCandidate =
			previous &&
			!displayed &&
			(!prior || prior.conversationResult) &&
			deps.conversation.originalMessageInTransaction(db, previous.id)
				? previous
				: null;
		let previousAction = displayed ? DISPLAY_RECEIPT : undefined;
		if (proposalCandidate && prior?.conversationResult) {
			const [utterance] =
				deps.conversation.input.utterancesByMessageIdsInTransaction(
					db,
					input.conversationId,
					[proposalCandidate.id],
				);
			if (utterance?.toolCalls.some(({ name }) => name === SET_QUIET))
				previousAction = "直前の話しかけを控える依頼には応答済みです。";
		}
		const proposal = previousAction ? null : proposalCandidate;
		const awaiting =
			prior?.state === "waiting" &&
			prior.plan &&
			prior.plan.kind !== "conversation_operation" &&
			currentWorkSources(deps, db, input.conversationId, prior.sources)
				? { ...prior, plan: prior.plan }
				: null;
		return {
			own,
			history,
			following,
			previous,
			proposal,
			awaiting,
			displayed,
			previousAction,
		};
	});
}

export function intentRequest(
	turn: IntakeTurn,
	{
		own,
		history,
		following,
		previous,
		proposal,
		awaiting,
		displayed,
		previousAction,
	}: NonNullable<ReturnType<typeof inputOf>>,
	historyRead: boolean,
	operations: ConversationOperations | undefined,
	repair?: string,
	projects?: ProjectContext,
) {
	const { deps } = turn;
	const { launchers, features, assignees, assignmentQuestions, currentImages } =
		deps.store.readSnapshot((db) => {
			const snapshot = agencyRecord(db, turn.input.conversationId)?.snapshot;
			return {
				launchers: artifactLaunchers(deps, db),
				currentImages: currentImagesInTransaction(deps, db, turn.input),
				features: deps.toolchains?.workIntakeFeaturesInTransaction?.(db),
				assignees: taskAssignees(turn, db),
				assignmentQuestions: isAgendaSnapshot(snapshot)
					? snapshot.agent.items.flatMap((item) =>
							item.delegatedTo &&
							item.question &&
							snapshot.tickets.some(
								(ticket) => ticket.assignment && ticket.itemId === item.id,
							)
								? [item.question]
								: [],
						)
					: [],
			};
		});
	// An instant answer has no research note. Date it against the new request,
	// so re-reading the history cannot change the age halfway through the turn.
	const askedAt = Date.parse(own.message.createdAt);
	const data = {
		...(projects && { projects }),
		history: history.map(({ id, speaker, text, createdAt }) => ({
			id,
			speaker,
			text: previousAction && id === previous?.id ? previousAction : text,
			...(speaker === "agent"
				? {
						madeMinutesAgo: Math.max(
							0,
							Math.floor((askedAt - Date.parse(createdAt)) / 60000),
						),
					}
				: {}),
		})),
		proposalRef: proposal?.id,
		displayRequested: displayed,
		previousAction,
		closedScreenTitle: turn.input.routed?.closedScreenTitle,
		waiting: awaiting?.plan
			? { request: awaiting.plan.request, question: awaiting.say }
			: undefined,
		resources: turn.routed?.resources ?? [],
		currentImages,
		diagnostics: turn.routed?.diagnosticRefs,
		launchers,
		...(assignmentQuestions.length ? { assignmentQuestions } : {}),
		...(features?.length ? { features } : {}),
		...(assignees.length ? { assignees } : {}),
		conversationOperations: operations,
		historyRead,
		repair,
		user: own.message.text,
		following: following.map(({ id, text }) => ({ id, text })),
	};
	const choices = intentChoices(
		[...history, ...following].map(({ id }) => id),
		historyRead,
		operations,
		!!projects,
	);
	const schema = z.toJSONSchema(choices);
	const rules = [
		systemContext("dialogue.contexts.local.work-intent", {}),
		systemContext("dialogue.contexts.local.interaction-intent", {}),
		...(assignees.length
			? [systemContext("dialogue.contexts.local.registered-assignees", {})]
			: []),
		...(projects
			? [systemContext("dialogue.contexts.local.project-intake", {})]
			: []),
	].join("\n");
	return { data, schema, rules, choices };
}

export type ProjectContext = { ongoing: boolean; awaitingAnswer: boolean };

export function intakeMessages(
	request: ReturnType<typeof intentRequest>,
	codex: boolean,
) {
	const { data, rules, schema } = request;
	const selection = codex ? silentIntake(data) : undefined;
	const messages = [
		{
			role: "system" as const,
			content: selection
				? rules +
					"\n" +
					systemContext("dialogue.contexts.local.silent-intake", {})
				: rules,
		},
		{ role: "user" as const, content: JSON.stringify(selection?.data ?? data) },
	];
	return {
		messages,
		selection,
		silent: selection && silentDecision(replyVariants(schema)),
	};
}

function chooseIntent(
	turn: Turn,
	evidence: NonNullable<ReturnType<typeof inputOf>>,
	historyRead: boolean,
	operations: ConversationOperations | undefined,
	excluded: Set<string>,
	repair?: string,
) {
	const { deps } = turn;
	const request = intentRequest(
		turn,
		evidence,
		historyRead,
		operations,
		repair,
	);
	const { data, schema } = request;
	const { own, history } = evidence;
	const step = historyRead
		? repair
			? "intake_history_repair"
			: "intake_history"
		: repair
			? "intake_repair"
			: "intake";
	// Rebuild aliases from this attempt's evidence. The actual schema still removes
	// history lookup after a read, and only offers currently available operations.
	if (turn.input.codexLog && !deps.jointCodexIntake) {
		const { messages, selection, silent } = intakeMessages(request, true);
		return turn
			.choose(messages, schema, silent, step)
			.then((value) => (value === "cut" ? value : selection!.expand(value)));
	}
	if (turn.input.codexLog && !historyRead && !repair) {
		const choice = replyIntake(
			data,
			schema,
			turn.input.codexLog,
			own.message.id,
			turn.input.utterances,
		);
		return turn.talk(undefined, false, choice.entry).then(() => {
			for (const entry of history)
				if (!choice.shown.has(entry.id)) excluded.add(entry.id);
			return choice.result();
		});
	}
	return turn.choose(
		intakeMessages(request, false).messages,
		schema,
		undefined,
		step,
	);
}

function taskAssignees({ deps: { toolchains } }: IntakeTurn, db: Database) {
	return (toolchains?.catalogInTransaction(db) ?? []).flatMap((entry) => {
		const binding = entry.runtime.binding;
		if (
			entry.selectable === false ||
			entry.runtime.execution !== "task" ||
			!binding?.available ||
			binding.requiresScreen
		)
			return [];
		const card = toolchains?.cardInTransaction(db, entry.revisionId);
		return card
			? [{ id: entry.id, title: card.title, summary: card.summary }]
			: [];
	});
}

function validateSources(
	{ own, history, following }: NonNullable<ReturnType<typeof inputOf>>,
	decided: { authority: string; contextRefs?: string[] },
): { rejected: string } | { sources: WorkSource[] } {
	if (!own.message.text.includes(decided.authority))
		return { rejected: "authority_quote_mismatch" } as const;
	const contextRefs = new Set(decided.contextRefs);
	const basis = [...history, ...following].filter(({ id }) =>
		contextRefs.has(id),
	);
	if (basis.length !== contextRefs.size)
		return { rejected: "unknown_history_reference" } as const;
	return {
		sources: [
			{ id: own.message.id, revision: own.revision },
			...basis.map(({ id, revision }) => ({ id, revision })),
		],
	};
}

function validateIntent(
	turn: Turn,
	evidence: NonNullable<ReturnType<typeof inputOf>>,
	chosen: Awaited<ReturnType<typeof chooseIntent>>,
) {
	const parsed = action.safeParse(chosen);
	if (!parsed.success) return { rejected: "invalid_fields" } as const;
	const decided = parsed.data;
	const validated = validateSources(evidence, decided);
	if ("rejected" in validated) return validated;
	const { history, previous, proposal, awaiting } = evidence;
	const { sources } = validated;
	if ("basis" in decided && decided.basis === "proposal") {
		if (!proposal || decided.basisRef !== proposal.id)
			return { rejected: "basis_unavailable" } as const;
		if (!sources.some((s) => s.id === proposal.id))
			sources.push({ id: proposal.id, revision: proposal.revision });
	}
	if (
		decided.choice === "open_artifact" ||
		decided.choice === "read_screen_result"
	) {
		if (
			"basis" in decided &&
			decided.basis === "user" &&
			decided.basisRef !== undefined
		)
			return { rejected: "basis_unavailable" } as const;
		const artifactIntent: ArtifactIntent = {
			kind: decided.choice,
			query: decided.query,
			sources,
			screenOnly: !!decided.screenOnly,
		};
		return { artifactIntent } as const;
	}
	const usesAnswer = decided.basis === "answer";
	const priorPlan = usesAnswer ? awaiting?.plan : null;
	const kind = priorPlan?.kind ?? decided.kind;
	const query = decided.query ?? priorPlan?.query;
	if (usesAnswer && !awaiting)
		return { rejected: "basis_unavailable" } as const;
	if (
		(decided.choice === "ask" && !decided.say) ||
		(kind === "feature" && decided.choice === "execute" && !query)
	)
		return { rejected: "missing_fields" } as const;
	if (
		decided.resources?.some((ref) => !turn.routed?.resources.includes(ref)) ||
		(decided.diagnosticRef &&
			!turn.routed?.diagnosticRefs?.includes(decided.diagnosticRef))
	)
		return { rejected: "unknown_reference" } as const;
	const workSources = new Map(
		[
			...sources,
			...(kind === "feature" ? history.filter(({ recalled }) => recalled) : []),
			...(usesAnswer && previous ? [previous] : []),
			...(usesAnswer ? awaiting!.sources : []),
		].map(({ id, revision }) => [id, { id, revision }]),
	);
	const continued = usesAnswer ? awaiting! : undefined;
	return {
		decided,
		kind,
		query,
		priorPlan,
		sources: [...workSources.values()],
		continued,
	};
}

function saveIntake(
	turn: Turn,
	decision: Omit<Parameters<typeof saveWorkIntake>[1], "runId">,
) {
	const { deps, input, signal } = turn;
	return deps.store.write((db) => {
		signal.throwIfAborted();
		if (
			generationStale(deps, db, input) ||
			operationRejection(db, {
				inference: deps.larm,
				receipt: turn.result().receipt,
				settle: { runId: input.runId },
			}) ||
			!currentWorkSources(deps, db, input.conversationId, decision.sources)
		)
			throw new Error("work_intake_source_changed");
		if (byId(db, input.runId)?.status !== "running")
			throw new Error("run_changed");
		if (!saveWorkIntake(db, { ...decision, runId: input.runId }))
			throw new Error("work_intake_changed");
		return workIntake(db, input.runId)!;
	});
}

function saveDecision(
	turn: Turn,
	{
		decided,
		kind,
		query,
		priorPlan,
		sources,
		continued,
	}: Extract<ReturnType<typeof validateIntent>, { decided: unknown }>,
) {
	return saveIntake(turn, {
		previous: continued,
		plan: {
			request: decided.request,
			kind,
			assignee: priorPlan?.assignee ?? decided.assignee,
			...(kind === "feature"
				? { query, lookupOnly: priorPlan?.lookupOnly ?? decided.lookupOnly }
				: {}),
			refs: decided.resources ?? priorPlan?.refs,
			diagnosticRef: decided.diagnosticRef ?? priorPlan?.diagnosticRef,
		},
		sources,
		screenOnly: !!(decided.screenOnly || continued?.screenOnly),
		question: decided.choice === "ask" ? decided.say : undefined,
	});
}

function validateOperation(
	turn: Turn,
	evidence: NonNullable<ReturnType<typeof inputOf>>,
	chosen: unknown,
	available: ConversationOperations | undefined,
): { rejected: string } | { result: Promise<WorkIntake> } {
	const decided = parseOperationChoice(chosen, available);
	if (!decided) return { rejected: "invalid_fields" } as const;
	const validated = validateSources(evidence, decided);
	if ("rejected" in validated) return validated;
	const { operation } = decided;
	return {
		result: saveIntake(turn, {
			plan: {
				kind: "conversation_operation",
				...("question" in operation ? operation : { operation }),
			},
			sources: validated.sources,
			screenOnly: !!decided.screenOnly,
		}),
	} as const;
}

async function chooseDevelopmentOperation(
	turn: Turn,
	evidence: NonNullable<ReturnType<typeof inputOf>>,
	development: NonNullable<ConversationOperations["development"]>,
) {
	const available: ConversationOperations = {
		development,
		goalRecording: false,
		goalRegistration: false,
		notes: [],
	};
	const { data, expand } = silentIntake({
		history: [],
		following: [],
		user: evidence.own.message.text,
		conversationOperations: available,
	});
	const schema = developmentSchema(available);
	const decision = silentDecision(replyVariants(schema));
	let repair: string | undefined;
	for (const step of ["intake", "intake_repair"] as const) {
		const answer = await turn.choose(
			[
				{
					role: "system",
					content: systemContext(
						"dialogue.contexts.local.development-intake",
						{},
					),
				},
				{ role: "user", content: JSON.stringify({ ...data, repair }) },
			],
			decision.format,
			decision,
			step,
		);
		if (answer === "cut" || answer?.choice === "reply") return "reply";
		const validated = validateOperation(
			turn,
			evidence,
			expand(answer),
			available,
		);
		if ("result" in validated) return validated.result;
		repair = validated.rejected;
		log.warn("dialogue.work_intent_rejected", { reason: repair });
	}
	return "invalid";
}

async function recallWorkSources(turn: Turn, query?: string) {
	async function read(query?: string) {
		const result = await turn.act("read_history", { query });
		return "outcome" in result
			? (result.outcome.readSources?.messageIds ?? [])
			: [];
	}
	const matched = await read(query);
	// A referent can be described in different words. An empty search still permits reading the latest saved turns.
	const recent = query && !matched.length;
	const sources = recent ? await read() : matched;
	log.info("dialogue.work_history_read", {
		count: sources.length,
		kind: recent ? "recent_after_no_match" : "requested",
	});
	return sources;
}

export function intakeOperations(
	deps: DialogueDeps,
	scope: ReturnType<
		NonNullable<DialogueDeps["conversationAgent"]["operationContext"]>
	>,
	includeDevelopment: boolean,
) {
	const goalRecording = !!deps.steward;
	const development = includeDevelopment ? scope?.development : undefined;
	return scope &&
		(goalRecording ||
			scope.goalRegistration ||
			scope.notes.length ||
			development?.length ||
			scope.quietSpeech)
		? { ...scope, development, goalRecording }
		: undefined;
}

/** Save executable work before tool selection. Display is adopted with the reply. */
export async function prepareWorkIntake(
	turn: Turn,
): Promise<"reply" | "invalid" | WorkIntake | ArtifactIntent> {
	const { deps, input } = turn;
	const opening = deps.openingIntents?.get(input.runId);
	if (opening) {
		deps.openingIntents!.delete(input.runId);
		if (
			!deps.store.read((db) =>
				currentWorkSources(deps, db, input.conversationId, opening.sources),
			)
		)
			throw new Error("work_intake_source_changed");
		if (opening.decision.choice === "reply") return "reply";
	}
	let evidence = inputOf(turn);
	if (!evidence) return "reply";
	const scope = evidence.following.length
		? undefined
		: deps.conversationAgent.operationContext?.(input.conversationId);
	if (!opening && !input.codexLog && scope?.development?.length) {
		const result = await chooseDevelopmentOperation(
			turn,
			evidence,
			scope.development,
		);
		if (result !== "reply") return result;
	}
	const operations = intakeOperations(
		deps,
		scope,
		!!input.codexLog || !!opening,
	);
	// Only explicit retrieval can reintroduce evidence omitted from the actual first request.
	const excluded = new Set<string>();
	let historyRead = false;
	let repair: string | undefined;
	for (let attempt = 0; attempt < 3; attempt++) {
		const chosen =
			attempt === 0 && opening
				? opening.decision
				: await chooseIntent(
						turn,
						evidence,
						historyRead,
						operations,
						excluded,
						repair,
					);
		if (attempt === 0 && excluded.size) {
			// Keep revisions from the request. Re-reading here could attach the decision
			// to an edit the model never saw, or select a different proposal.
			evidence = {
				...evidence,
				history: evidence.history.filter((line) => !excluded.has(line.id)),
				proposal:
					evidence.proposal && excluded.has(evidence.proposal.id)
						? null
						: evidence.proposal,
			};
		}
		if (typeof chosen === "object" && chosen?.choice === "reply")
			return "reply";
		if (
			!historyRead &&
			typeof chosen === "object" &&
			chosen?.choice === "lookup_history"
		) {
			// A read uses only the query. Other fields of the flat provider schema cannot authorize an action.
			const query = readToolInputs.read_history.shape.query.safeParse(
				chosen.query,
			);
			const recalled = await recallWorkSources(
				turn,
				query.success ? query.data : undefined,
			);
			evidence = inputOf(turn, recalled, excluded);
			if (!evidence) return "invalid";
			historyRead = true;
			continue;
		}
		let rejected: string;
		if (
			typeof chosen === "object" &&
			chosen &&
			isOperationChoice(chosen.choice)
		) {
			const validated = validateOperation(turn, evidence, chosen, operations);
			if ("result" in validated) return validated.result;
			rejected = validated.rejected;
		} else {
			const validated = validateIntent(turn, evidence, chosen);
			if ("artifactIntent" in validated && validated.artifactIntent)
				return validated.artifactIntent;
			if ("decided" in validated && validated.decided)
				return saveDecision(turn, validated);
			rejected = validated.rejected ?? "invalid_fields";
		}
		log.warn("dialogue.work_intent_rejected", { reason: rejected });
		if (repair) break;
		repair = rejected;
	}
	return "invalid";
}
