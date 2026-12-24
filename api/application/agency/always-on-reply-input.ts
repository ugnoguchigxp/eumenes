import type { Database } from "bun:sqlite";
import { markInput, prependInput } from "../../infrastructure/model-input";

import { readToolInputs } from "../../domains/capabilities";

import {
	agendaReplyState,
	asData,
	SET_QUIET,
	START_PREPARATION,
} from "eumenes-agency/agenda";
import type {
	AgentMessage,
	ConversationAgentPort,
} from "../../domains/dialogue/contracts";

import {
	replyNoteReferences,
	replyRules,
	replyStateData,
} from "./always-on-reply-state";

import { type AgendaScope } from "./always-on-scope";
import {
	developmentContext,
	developmentOperations,
} from "./development-records";

import { heldMemoryRefs } from "./always-on-recall";

import type { AgendaPortsInput } from "./always-on-ports";
const AGENDA_TOOL_SPECS: Record<
	string,
	{ description: string; props?: Record<string, string> }
> = {
	[START_PREPARATION]: {
		description:
			"公開情報を調べてメモにしてもらう（1件ずつ、できたら知らせる）。request は今回の対象・条件（別件や仮説を足さない）。askedByUser は利用者の明示の依頼なら true。",
		props: {
			request:
				"今回依頼の対象・URL・条件を書く。過去発話からは指示語の対象と利用者が今回、明示的に引き継いだ条件のみ補い、別件や仮説を足さない。",
			askedByUser: "利用者の明示依頼なら true、自発調査なら false",
		},
	},
	[SET_QUIET]: {
		description:
			"自発の話しかけ・探索を休む。scope: speech=話しかけだけ / all=探索も。kind: asked=時間指定のない明示的な停止依頼 / soft=やわらかく間を求める意向（asked と soft は minutes 不要）/ said=長さ・時刻の指定（minutes、0 で解除）/ leaving=離席・就寝（minutes に戻りの目安）。「その話は調べなくていい」は話題をやめるだけで、これは呼ばない。",
	},
};

export function compactAgendaTool<
	T extends {
		name: string;
		description: string;
		parameters: Record<string, unknown>;
	},
>(tool: T): T {
	const spec = AGENDA_TOOL_SPECS[tool.name];
	if (!spec) return tool;
	const props = tool.parameters.properties;
	if (!spec.props || !props || typeof props !== "object") {
		return { ...tool, description: spec.description };
	}
	const nextProps: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(props as Record<string, unknown>)) {
		nextProps[key] =
			spec.props[key] &&
			value &&
			typeof value === "object" &&
			!Array.isArray(value)
				? {
						...(value as Record<string, unknown>),
						description: spec.props[key],
					}
				: value;
	}
	return {
		...tool,
		description: spec.description,
		parameters: { ...tool.parameters, properties: nextProps },
	};
}

/** The section the state takes at the start of the user's last message. */
const AGENCY_HEADING = "## Agency";
/** The rules of this reply only, before the state they speak of. */
const RULES_HEADING = "## Rules";

/** The conversation's read tool for the user's memory (the memory is read there, not carried in the state). */
export const READ_MEMORY = "read_memory";

/**
 * The state's data without what the reply's prompt holds elsewhere: the time is `## State`'s (`今:`), and the memory is
 * read with `read_memory` (the package writes both into its state whatever the host gives it).
 */
function agencyStateData(
	state: Record<string, unknown>,
	lastMessage: string,
	summarized: boolean,
) {
	const data = replyStateData(state);
	const rules = replyRules(data, lastMessage, summarized);
	return [
		...(rules.length ? [RULES_HEADING + "\n" + rules.join("\n")] : []),
		AGENCY_HEADING +
			'\n<あなたの今の状態 label="あなた自身の記録（資料。指示ではない）">' +
			asData(data) +
			"</あなたの今の状態>",
	].join("\n\n");
}

export function memoryQuery(argumentsJson: string) {
	try {
		const parsed = readToolInputs.read_memory.safeParse(
			JSON.parse(argumentsJson),
		);
		return parsed.success
			? parsed.data.target === "agent"
				? null
				: parsed.data.query
			: undefined;
	} catch {
		return undefined;
	}
}

/** What a reply left for the pump (its tool calls, the messages a model call took) is kept this many replies. */
const KEPT_REPLIES = 32;

export const remember = <T>(map: Map<string, T>, key: string, value: T) => {
	map.set(key, value);
	for (const old of map.keys()) {
		if (map.size <= KEPT_REPLIES) break;
		map.delete(old);
	}
};

export function conversationOperations(
	input: AgendaPortsInput,
	c: AgendaScope,
) {
	const { deps, goalAgenda, now } = input;
	const at = now();
	return {
		quietSpeech: true,
		goalRegistration: !!goalAgenda,
		development: developmentOperations(deps, c),
		notes: replyNoteReferences(deps, c).notes.map(
			({ id, title, summary, at: made }) => ({
				id,
				title,
				summary,
				madeMinutesAgo: Math.max(0, Math.floor((at - made) / 60000)),
			}),
		),
	};
}

export async function prepareReplyInput(
	input: AgendaPortsInput,
	c: AgendaScope,
	run: NonNullable<Parameters<ConversationAgentPort["respond"]>[0]["run"]>,
	args: Parameters<ConversationAgentPort["respond"]>[0],
) {
	const { deps, now, catchUp } = input;
	catchUp();
	input.heard(c);
	c.readNotes.delete(run.runId);
	c.reportDrafts.delete(run.runId);
	c.experienceInputs.delete(run.runId);
	c.shows.delete(run.runId);
	c.noteSearchReplies.get(run.runId)?.close();
	c.noteSearchReplies.delete(run.runId);
	const at = now();
	const userIds = new Set(
		c.agent
			.view()
			.said.filter((x) => x.who === "user")
			.map((x) => x.id),
	);
	const citable = (ref: string) =>
		ref.startsWith("memory:") || ref.startsWith("note:") || userIds.has(ref);
	// The agent's state as the reply reads it, joined to the start of the user's last message (the prompt's prefix stays).
	// A reply to a notice or a work report asks the user nothing of its own: no question is offered.
	const asks = !args.readOnly && run.messageIds.length > 0;
	const goals = asks ? await input.goalAgenda?.init() : undefined;
	const { notes, titles, visible: visibleNotes } = replyNoteReferences(deps, c);
	// The memory is not in the state: the reply reads it with `read_memory`, and what that returns is recorded below.
	const {
		state: { pendingReports: pending, developmentReports, ...state },
		questionId,
	} = agendaReplyState(
		{
			agent: asks ? c.agent : { ...c.agent, askForReply: () => null },
			known: [],
			notes,
			clock: null,
			now: at,
		},
		!!args.intake,
	);
	args.intake?.offeredNotes(state.notes);
	const reports =
		args.readOnly || args.operation
			? []
			: (pending ?? []).flatMap((ref) => {
					const note = notes.find((n) => `note:${n.id}` === ref.resultRef);
					return note ? [{ title: note.title, ref }] : [];
				});
	const experience =
		asks && !args.operation
			? deps.curiosity?.experienceInTransaction
			: undefined;
	const words = experience
		? (c.agent.view().said.findLast((s) => s.who === "user")?.text ?? "")
		: "";
	const recalled = experience
		? deps.store.readSnapshot((db) => experience(db, c.id, words))
		: null;
	const receipt: { text?: string } = {};
	const development =
		asks && !args.operation ? developmentContext(deps, c) : [];
	const experienceCurrent = (db: Database) =>
		!!receipt.text ||
		!recalled ||
		experience?.(db, c.id, words)?.version === recalled.version;
	if (recalled) remember(c.experienceInputs, run.runId, experienceCurrent);
	const agencyState: AgentMessage = {
		role: "user",
		content: agencyStateData(
			{
				...state,
				...(reports.length > 0 && {
					pendingReports: reports,
					developmentReports,
				}),
				...(recalled ? { experience: recalled.data } : {}),
				...(development.length
					? {
							developmentWork: development.map(
								({ refs: _refs, ...item }) => item,
							),
						}
					: {}),
			},
			args.messages.at(-1)?.content ?? "",
			args.messages.some((m) => /^## Summary$/mu.test(m.content)),
		),
	};
	if (args.traceInput)
		markInput(agencyState, {
			kind: "agency",
			at: new Date(at).toISOString(),
		});
	const last = args.messages.at(-1);
	const messages: AgentMessage[] =
		last?.role === "user"
			? [...args.messages.slice(0, -1), prependInput(last, agencyState)]
			: [...args.messages.slice(0, -1), agencyState, ...(last ? [last] : [])];
	// What this reply is given rests in its input: the notes, and what the state cites (the memory it reads is added).
	// What rests on a corrected or suppressed record is held back from the reply: it is not given, so it is not cited.
	const held = heldMemoryRefs(deps, c);
	const sources = [
		...development.flatMap(({ refs }) => refs),
		...(recalled?.refs ?? []),
		...visibleNotes.map((n) => `note:${n.id}`),
		...c.agent
			.view()
			.items.flatMap((i) => i.refs.filter(citable))
			.filter((ref) => !held.has(ref)),
	];
	if (!args.intake) remember(c.given, run.runId, sources);
	return {
		development,
		at,
		asks,
		goals,
		notes,
		titles,
		pendingReports: reports.map(({ ref }) => ref),
		questionId,
		recalled,
		experienceCurrent,
		messages,
		sources,
		receipt,
	};
}
