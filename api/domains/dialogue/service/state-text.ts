import type { Database } from "bun:sqlite";
import type { ConversationState, Utterance } from "../../conversation";
import type { Run } from "../contracts";
import { liveSession, markReported, unreportedEnded } from "../repository";
import type { DialogueDeps } from "./context";
import { planGoalLines } from "./state-plans";
import { INPUT_HEADINGS, gapText, jstNowLine, lineText } from "./input-text";
import {
	screenLinesInTransaction,
	type ResourceContextLine,
} from "./resource-context";
import {
	attachedLinesInTransaction,
	SHARED_LINES,
	sharedLinesInTransaction,
} from "./shared-files";

/** Bounds of the host's fields of `## State` (the conversation input specification, section 7.1). */
const STATE_LIMITS = {
	work: 8,
	presented: 4,
	/** The conversation's shared files not presented (spec/server-scratch-cache-design-2026-11-07.md §8.1). */
	shared: SHARED_LINES,
	/** A gap this long since the last utterance is said in the `今` line. */
	gapMs: 30 * 60 * 1000,
} as const;

const TERMINAL_KIND_LABEL = {
	started: "開始",
	steered: "Steer",
	stopped: "停止",
	completed: "完了",
	waiting: "待機",
} as const;

const TERMINAL_SOURCE_LABEL = {
	request: "依頼",
	queued_steer: "予約Steer",
	manual: "手動",
} as const;

function terminalStateLines(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	maxLines: number,
): string[] {
	if (maxLines <= 0) return [];
	const snap = deps.terminalState?.(tx, conversationId, 5);
	if (!snap) return [];
	const lines: string[] = [];
	if (snap.alive) {
		const activityLabel =
			snap.activity === "working"
				? "作業中"
				: snap.activity === "waiting"
					? "許可待ち"
					: "待機中";
		const promptPart = snap.activePrompt
			? `（${lineText(snap.activePrompt).slice(0, 120)}）`
			: "";
		lines.push(`- 対話端末: ${activityLabel}${promptPart}`);
	}
	const eventBudget = Math.min(5, Math.max(0, maxLines - lines.length));
	if (eventBudget > 0) {
		for (const ev of snap.recentEvents.slice(-eventBudget)) {
			const kindLabel = TERMINAL_KIND_LABEL[ev.kind];
			const sourceLabel = TERMINAL_SOURCE_LABEL[ev.source];
			const reasonPart = ev.reason ? `/${ev.reason}` : "";
			const summaryPart = ev.summary
				? `: ${lineText(ev.summary).slice(0, 200)}`
				: "";
			const filesPart = ev.files.length
				? ` [変更${ev.files.length}件: ${ev.files.slice(0, 3).join(", ")}${ev.files.length > 3 ? " など" : ""}]`
				: "";
			lines.push(
				`- 対話端末(${kindLabel}/${sourceLabel}${reasonPart})${summaryPart}${filesPart}`,
			);
		}
	}
	return lines;
}

/**
 * What the host knows of a specialist's work: the one in progress, a suspended one, a switch waiting for the user,
 * one that ended (once). Each line ends with the adapter's fixed-form line of the work and its saved result (§4.3).
 */
function specialistLines(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	consume: boolean,
): string[] {
	const port = deps.specialist;
	if (!port) return [];
	const lines: string[] = [];
	const withReport = (line: string, report: string | null | undefined) =>
		report ? `${line}: ${lineText(report).slice(0, 200)}` : line;
	const live = liveSession(tx, conversationId);
	if (live?.state === "active" || live?.state === "suspended") {
		const work = port.workStateInTransaction(tx, live.adapterRef, live.workRef);
		const report = work
			? port.workReportInTransaction?.(tx, live.adapterRef, live.workRef)
			: null;
		const label = lineText(work?.label ?? live.label ?? "");
		if (live.state === "active")
			lines.push(
				withReport(
					`- 担当との作業 ${lineText(live.title)}「${label}」作業中`,
					report,
				),
			);
		else {
			const notes = [
				work?.dirty ? "未保存" : null,
				live.expiresAt ? `${jstNowLine(Date.parse(live.expiresAt))}まで` : null,
				live.pendingSwitch ? "別の作業への切替の確認待ち" : null,
			].filter((note): note is string => !!note);
			lines.push(
				withReport(
					`- 担当との作業 ${lineText(live.title)}「${label}」保留中${notes.length ? `（${notes.join("、")}）` : ""}`,
					report,
				),
			);
		}
	}
	if (consume) {
		const ended = unreportedEnded(tx, conversationId);
		if (ended) {
			lines.push(
				withReport(
					`- 担当との作業 ${lineText(ended.title)}「${lineText(ended.label ?? "")}」終了（${lineText(ended.endReason ?? "")}）`,
					ended.report,
				),
			);
			markReported(tx, conversationId);
		}
	}
	return lines;
}

export type StateInput = {
	conversationId: string;
	/** The run being prepared; absent for a background call, which shows no screen and consumes nothing. */
	run?: Run;
	/** The same frozen screen projection that normal talk receives. */
	screenLines?: readonly ResourceContextLine[];
	/** Use an empty list when the caller appends the agency section with its own provenance. */
	agencyLines?: readonly string[];
	nowMs: number;
	/** When the newest utterance before this input was said. */
	lastAt: number | null;
	/** The agent's newest utterance in the recent conversation. */
	lastAgent: Utterance | null;
	state: ConversationState | null;
	/** A specialist handed the user's words back (its line names it). */
	handoff?: string;
};

/** The host's and the model's fields of `## State`, without its heading. */
export function stateLinesInTransaction(
	deps: DialogueDeps,
	tx: Database,
	input: StateInput,
): string[] {
	return stateProjectionInTransaction(deps, tx, input).lines;
}

/** Keep the callable references with the host records that produced the visible lines. */
export function stateProjectionInTransaction(
	deps: DialogueDeps,
	tx: Database,
	input: StateInput,
) {
	const lines: string[] = [];
	const resources = new Set<string>();
	const gap =
		input.lastAt !== null && input.nowMs - input.lastAt >= STATE_LIMITS.gapMs
			? `（前の発言から${gapText(input.nowMs - input.lastAt)}）`
			: "";
	lines.push(`今: ${jstNowLine(input.nowMs)}${gap}`);

	lines.push(
		...(input.agencyLines ?? agencyStateLines(deps, tx, input.conversationId)),
	);
	const specialist = specialistLines(
		deps,
		tx,
		input.conversationId,
		!!input.run,
	);
	const handoff = input.handoff ? [`- ${lineText(input.handoff)}`] : [];
	const terminal = terminalStateLines(
		deps,
		tx,
		input.conversationId,
		STATE_LIMITS.work - specialist.length - handoff.length,
	);
	const work = [...specialist, ...terminal, ...handoff];
	if (work.length) lines.push("仕事:", ...work.slice(0, STATE_LIMITS.work));

	const appendResources = (heading: string, rows: ResourceContextLine[]) => {
		if (!rows.length) return;
		lines.push(heading);
		for (const row of rows) {
			lines.push(row.text);
			if (row.resource) resources.add(row.resource);
		}
	};
	const presented = presentedLines(deps, tx, input).slice(
		0,
		STATE_LIMITS.presented,
	);
	appendResources("提示中:", presented);
	if (input.run) {
		const shown = new Set(presented.flatMap(({ resource }) => resource ?? []));
		appendResources(
			"共有中:",
			sharedLinesInTransaction(deps, tx, input.conversationId, shown),
		);
	}
	lines.push(...planGoalLines(deps, tx));
	return { lines, resources: [...resources] };
}

/** No run is bound at intake, so only the previous reply has presented resources. */
export function intakeResources(
	deps: DialogueDeps,
	tx: Database,
	lastAgent: Utterance | null,
) {
	return presentedLines(deps, tx, { lastAgent })
		.slice(0, STATE_LIMITS.presented)
		.flatMap(({ resource }) => resource ?? []);
}

/**
 * What is in front of the user: the item on screen, and the resources the agent's newest reply showed. Drawn by
 * fixed rules from the records, never by the model.
 */
function presentedLines(
	deps: DialogueDeps,
	tx: Database,
	input: Pick<StateInput, "run" | "screenLines" | "lastAgent">,
): ResourceContextLine[] {
	const lines = input.run
		? [...(input.screenLines ?? screenLinesInTransaction(deps, tx, input.run))]
		: [];
	const shown = new Set(lines.flatMap(({ resource }) => resource ?? []));
	if (input.run) {
		// The input's own attachments and long paste (§8.1).
		lines.push(
			...attachedLinesInTransaction(deps, tx, input.run.inputMessageId, shown),
		);
	}
	const message = input.lastAgent?.messageId
		? deps.conversation.messageInTransaction(tx, input.lastAgent.messageId)
				?.message
		: undefined;
	if (!message) return lines;
	for (const row of deps.resourceLedger?.ofMessageInTransaction(
		tx,
		message.id,
	) ?? []) {
		const ref = `a${row.ref}`;
		if (shown.has(ref)) continue;
		shown.add(ref);
		lines.push({
			resource: ref,
			text: `- ${ref}「${lineText(row.label)}」（直前の返事で示した）`,
		});
	}
	return lines;
}

/** `## State` as the input shows it. */
export function stateText(lines: readonly string[]): string {
	return `${INPUT_HEADINGS.state}\n${lines.join("\n")}`;
}

/** The settled agency state, bounded and escaped as reference data. */
export function agencyStateLines(
	deps: DialogueDeps,
	db: Database,
	id: string,
): string[] {
	const lines = deps.agency?.stateForContextInTransaction?.(db, id) ?? [];
	return lines.length
		? [
				"あなた自身の関心・問い（資料）:",
				...lines.slice(0, 8).map((line) => `- ${lineText(line)}`),
			]
		: [];
}
