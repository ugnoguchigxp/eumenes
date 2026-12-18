import type { ReplyMessage } from "eumenes-agency";
import { withGoalReplyTools } from "eumenes-agency/agenda/runtime";
import {
	MEMORY_REQUEST_TOOL,
	parseRegisteredMemoryInput,
	type GoalOperation,
} from "../../domains/dialogue";
import { systemContext } from "../../infrastructure/system-context";
import { repairIssues } from "../../infrastructure/validation-log";

/**
 * Compact goal rules appended statically to the system prompt so the KV cache stays stable across goal registration.
 */
export function goalReplyInstructions(
	messages: ReplyMessage[],
	registeredWork = false,
	intake = false,
): ReplyMessage[] {
	const [system, ...rest] = messages;
	if (!system || system.role !== "system") return messages;
	const rules =
		(registeredWork
			? systemContext("dialogue.contexts.agency.goal-work", {}) + "\n"
			: "") +
		(intake
			? systemContext("dialogue.contexts.agency.goal-intake", {})
			: systemContext("dialogue.contexts.agency.goal-reply", {}));
	return [{ ...system, content: `${system.content}\n\n${rules}` }, ...rest];
}

/** The `memory` tool's name (the conversation's own tool: the goal operations come through it). */
const MEMORY = MEMORY_REQUEST_TOOL.name;

type Listed = {
	slots?: Array<{
		slot: number;
		goal: { goalId: string; revision: number } | null;
		designNoteId?: string | null;
		designDigest?: string | null;
		progressVersion?: number;
	}>;
};

const refused = (reason: string, more: Record<string, unknown> = {}) => ({
	content: JSON.stringify({ status: "refused", reason, ...more }),
});

/**
 * The conversation's `memory` tool carries registered goal operations. The goal host's
 * contract (the package's `withGoalReplyTools`: the quote stands in the user's words of this reply, the work
 * permission, the goal's current revision) applies each operation as before; this names the goal's id, its revision
 * and the design's digest from the slot, so the model copies none of them. A permission for a design that is no
 * longer the current one is refused with the current note, as a digest that did not match was.
 */
export function goalMemoryTools(
	...args: Parameters<typeof withGoalReplyTools>
): ReturnType<typeof withGoalReplyTools> {
	const [base] = args;
	const port = withGoalReplyTools(...args);
	type Call = Parameters<typeof port.call>[0];
	const ask = (
		call: Call,
		name: string,
		input: Record<string, unknown>,
		signal: AbortSignal,
	) => port.call({ ...call, name, arguments: JSON.stringify(input) }, signal);
	// A conversation that offers no `memory` (it has no steward) still has its goals: the tool is offered for them.
	const offered = base.tools.some((tool) => tool.name === MEMORY);
	return {
		...base,
		tools: offered ? base.tools : [...base.tools, MEMORY_REQUEST_TOOL],
		async call(call, signal) {
			const asked = goalCall(call);
			if (asked === null)
				return call.name === MEMORY && !offered
					? refused("memory_unavailable")
					: base.call(call, signal);
			if (!asked.parsed.success)
				return refused(
					"invalid_goal_input",
					asked.flat
						? { fields: repairIssues(asked.parsed.error, asked.input) }
						: {},
				);
			const { goal, quote } = asked.parsed.data;
			if (goal.action === "list")
				return briefList(await ask(call, "list_goals", {}, signal));
			if (!quote) return refused("user_request_not_found");
			const work = goal.workPermission
				? { workPermission: goal.workPermission }
				: {};
			if (goal.action === "register")
				return ask(
					call,
					"register_goal",
					{
						slot: goal.slot ?? null,
						desiredState: goal.desiredState,
						priority: goal.priority ?? null,
						...(goal.deadline ? { deadline: goal.deadline } : {}),
						quote,
						...work,
					},
					signal,
				);
			let listed: Listed;
			try {
				listed = JSON.parse(
					(await ask(call, "list_goals", {}, signal)).content,
				) as Listed;
			} catch {
				return refused("goal_unavailable");
			}
			const row = listed.slots?.find((entry) => entry.slot === goal.slot);
			if (!row?.goal) return refused("goal_slot_empty");
			const design = designOf(goal, row);
			if ("refused" in design) return design.refused;
			return ask(
				call,
				"update_goal",
				{
					action: goal.action,
					...(goal.criterionIds
						? {
								criterionIds: goal.criterionIds,
								progressVersion: row.progressVersion,
							}
						: {}),
					...(goal.memoryRef ? { memoryRef: goal.memoryRef } : {}),
					slot: row.slot,
					goalId: row.goal.goalId,
					revision: row.goal.revision,
					design: design.design,
					desiredState: goal.desiredState ?? null,
					...(goal.deadline ? { deadline: goal.deadline } : {}),
					priority: goal.priority ?? null,
					quote,
					...work,
					...(goal.permit ? { permit: goal.permit } : {}),
				},
				signal,
			);
		},
	};
}

type Json = Record<string, unknown>;
const isJson = (value: unknown): value is Json =>
	!!value && typeof value === "object" && !Array.isArray(value);
const head = (value: unknown, chars: number) =>
	typeof value === "string" && value.length > chars
		? `${value.slice(0, chars - 1)}…`
		: value;
/** What a reply reads of an attempt's request, of what it observed and of a report. */
const LIST_CHARS = { request: 200, observed: 300, report: 300, reports: 2 };
const HISTORY_ITEMS = 10;

/**
 * The slots as a reply reads them: the goals that are there, without what the host resolves for the model (the
 * goal's id, its scope, the design's digest) and without the evidence references (they name records the reply does
 * not read); the free slots by number. An attempt's and a report's words are cut to their heads: the whole is in the
 * work report note.
 */
function briefList(result: { content: string }) {
	let all: unknown;
	try {
		all = JSON.parse(result.content);
	} catch {
		return result;
	}
	if (!isJson(all) || !Array.isArray(all.slots)) return result;
	const rows = all.slots.filter(isJson);
	const history = Array.isArray(all.completedHistory)
		? all.completedHistory.filter(isJson)
		: [];
	return {
		...result,
		content: JSON.stringify({
			slots: rows.filter((row) => isJson(row.goal)).map(briefSlot),
			freeSlots: rows.filter((row) => !isJson(row.goal)).map((row) => row.slot),
			...(all.workspaces === undefined ? {} : { workspaces: all.workspaces }),
			...(history.length && {
				completedHistoryCount: history.length,
				completedHistory: history.slice(0, HISTORY_ITEMS).map((entry) => ({
					formerSlot: entry.formerSlot,
					completedAt: entry.completedAt,
					desiredState: entry.desiredState,
					report: isJson(entry.report)
						? {
								text: head(entry.report.text, LIST_CHARS.report),
								noteId: entry.report.noteId,
							}
						: null,
				})),
			}),
		}),
	};
}

function briefSlot(row: Json) {
	const {
		designDigest: _digest,
		progressVersion: _version,
		goal,
		progress,
		...rest
	} = row;
	const { goalId: _id, scopeKey: _scope, ...words } = goal as Json;
	if (!isJson(progress)) return { ...rest, goal: words, progress: null };
	const { evidence: _evidence, attempt, reports, ...state } = progress;
	return {
		...rest,
		goal: words,
		progress: {
			...state,
			attempt: isJson(attempt)
				? {
						request: head(attempt.request, LIST_CHARS.request),
						outcome: attempt.outcome,
						observed: head(attempt.observed, LIST_CHARS.observed),
					}
				: null,
			...(Array.isArray(reports)
				? {
						reports: reports
							.filter(isJson)
							.slice(-LIST_CHARS.reports)
							.map((report) => head(report.text, LIST_CHARS.report)),
					}
				: {}),
		},
	};
}

/** A `memory` call that operates the registered goals (parsed), or null for any other call. */
function goalCall(call: { name: string; arguments: string }) {
	if (call.name !== MEMORY) return null;
	let input: unknown;
	try {
		input = JSON.parse(call.arguments);
	} catch {
		return null;
	}
	const goal = parseRegisteredMemoryInput(input);
	return goal && { ...goal, input };
}

/**
 * The design a mock permission stands on: the slot's current design, when the note the agent names is that one. A
 * goal without a design yet is permitted with none. A design the user was shown that the slot does not hold now
 * (another one, or none while it is made again) is refused: a permission with no design would pass on to whichever
 * design comes next.
 */
function designOf(
	goal: GoalOperation,
	row: NonNullable<Listed["slots"]>[number],
):
	| { design: { id: string; digest: string } | null }
	| { refused: ReturnType<typeof refused> } {
	if (goal.action !== "authorize_mock") return { design: null };
	const given = goal.design?.replace(/^note:/u, "");
	const current =
		row.designNoteId && row.designDigest
			? { id: row.designNoteId, digest: row.designDigest }
			: null;
	if (given !== current?.id && (given || current))
		return {
			refused: refused("design_not_current", {
				designNoteId: current?.id ?? null,
			}),
		};
	return { design: current };
}
