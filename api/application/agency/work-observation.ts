import type { Database } from "bun:sqlite";
import { sha256Hex } from "../../infrastructure/digest";
import { assignmentVersion } from "./assignment-references";
import type { AgendaScope } from "./always-on-scope";
import type { AgencyHostDeps } from "./host-types";
import { currentInput } from "./input";

/** The root of a ticket's work in the ledger. */
export const workRoot = (c: AgendaScope, ticketId: string) =>
	`agency:${c.scope}:${ticketId}`;

export function assignmentViews(
	deps: AgencyHostDeps,
	db: Database,
	c: AgendaScope,
) {
	const state = deps.state;
	if (!state) return [];
	return c.tickets.flatMap((ticket) => {
		if (!ticket.assignment) return [];
		const view = state.assignmentViewInTransaction(db, workRoot(c, ticket.id));
		return view ? [{ ticket, view }] : [];
	});
}

type TerminalVersions = ReturnType<
	NonNullable<
		AgencyHostDeps["developmentTerminals"]
	>["conversationVersionsInTransaction"]
>;

/** Never retain the heads across separate reads, even when the scopes are the same. */
export function workVersionReader(
	deps: AgencyHostDeps,
	db: Database,
	scopes: ReadonlyMap<string, AgendaScope>,
) {
	const heads = deps.developmentTerminals?.conversationVersionsInTransaction(
		db,
		[...scopes.keys()],
	);
	return (c: AgendaScope) => workVersionInTransaction(deps, db, c, heads);
}

export function workVersionInTransaction(
	deps: AgencyHostDeps,
	db: Database,
	c: AgendaScope,
	heads?: TerminalVersions,
) {
	const items = assignmentViews(deps, db, c).map(({ ticket, view }) => [
		ticket.id,
		assignmentVersion(view),
	]);
	const terminal = heads
		? heads.get(c.id)
		: deps.terminalObservationInTransaction?.(db, c.id);
	if (!terminal) return JSON.stringify(items);
	return JSON.stringify({
		items,
		terminal: [
			terminal.alive,
			terminal.activity,
			"seq" in terminal
				? terminal.seq
				: (terminal.recentEvents.at(-1)?.seq ?? 0),
		],
	});
}

/** Active work for the agenda and the version used to guard a line it is writing. */
export type WorkObservation = {
	text: string;
	digest: string;
	reportPending: boolean;
};

export function terminalAssignmentProgress(
	deps: AgencyHostDeps,
	db: Database,
	conversationId: string,
	attemptId: string,
) {
	const request = deps.developmentTerminals?.requestInTransaction(
		db,
		attemptId,
	);
	if (!request || request.conversationId !== conversationId) return null;
	const terminal = deps.terminalObservationInTransaction?.(db, conversationId);
	const event = terminal?.recentEvents.findLast(
		(item) => item.attemptId === attemptId,
	);
	const phase =
		request.state === "queued"
			? "端末への送信待ち"
			: request.state === "started"
				? "作業中"
				: request.state === "unknown"
					? "実行状況を確認できません"
					: request.state === "completed"
						? "担当の応答が終了"
						: "端末の着手確認待ち";
	const files = request.files.slice(0, 4);
	const progress = [
		phase,
		files.length ? `変更を観測したファイル ${files.join("、")}` : "",
	]
		.filter(Boolean)
		.join("。");
	const milestone =
		event && (event.kind === "waiting" || event.kind === "steered")
			? {
					version: `terminal:${event.seq}`,
					text:
						event.kind === "waiting"
							? `「${request.task}」は端末での応答を待っています。`
							: `「${request.task}」の追加指示が担当に届きました。変更への反映は確認中です。`,
				}
			: request.state === "started" && files.length
				? {
						version: `terminal:${request.id}:first-edits`,
						text: `「${request.task}」で ${files.join("、")} の変更を観測しました。作業は継続中です。`,
					}
				: undefined;
	return { progress, milestone };
}

function compactTerminalObservation(
	terminal: NonNullable<
		ReturnType<NonNullable<AgencyHostDeps["terminalObservationInTransaction"]>>
	>,
) {
	return {
		alive: terminal.alive,
		activity: terminal.activity,
		recentEvents: terminal.recentEvents.slice(-5).map((e) => ({
			seq: e.seq,
			kind: e.kind,
			source: e.source,
			...(e.reason ? { reason: e.reason } : {}),
			...(e.attemptId ? { attemptId: e.attemptId } : {}),
			...(e.summary ? { summary: e.summary.slice(0, 200) } : {}),
			...(e.files.length
				? { files: e.files.slice(0, 5), fileCount: e.files.length }
				: {}),
		})),
	};
}

export function workObservation(
	deps: AgencyHostDeps,
	db: Database,
	c: AgendaScope,
): WorkObservation | null {
	const versions: string[] = [];
	const current = assignmentViews(deps, db, c)
		.filter(({ ticket }) =>
			currentInput(deps, db, { sources: ticket.inputs, complete: true }),
		)
		.map(({ ticket, view }) => {
			versions.push(assignmentVersion(view));
			return {
				work: ticket.itemId,
				source: c.assignments.get(ticket.itemId)?.source.messageId,
				basisRefs: c.assignments.get(ticket.itemId)?.basisRefs,
				revision: view.revision,
				request: ticket.question.slice(0, 240),
				status: view.status,
				...(view.terminalAttempt
					? { terminalAttempt: view.terminalAttempt }
					: {}),
				reportReceived: view.result != null,
			};
		});
	const terminal = deps.terminalObservationInTransaction?.(db, c.id) ?? null;
	if (!current.length && !terminal) return null;

	const active = current.filter(({ reportReceived }) => !reportReceived);
	const terminalData = terminal ? compactTerminalObservation(terminal) : null;
	if (!terminalData) {
		return {
			text: active.length ? JSON.stringify(active) : "",
			digest: sha256Hex(JSON.stringify({ current, versions })),
			reportPending: active.length !== current.length,
		};
	}
	return {
		text: JSON.stringify({
			...(active.length ? { active } : {}),
			terminal: terminalData,
		}),
		digest: sha256Hex(
			JSON.stringify({ current, versions, terminal: terminalData }),
		),
		reportPending: active.length !== current.length,
	};
}
