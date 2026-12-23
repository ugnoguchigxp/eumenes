import { runRespond } from "eumenes-agency";
import { z } from "zod";
import { toErrorCode } from "../../infrastructure/error-code";
import { getLogger } from "../../infrastructure/logger";
import { sha256Hex } from "../../infrastructure/digest";
import {
	requireAssignmentUser,
	assignmentVersion,
} from "./assignment-references";
import {
	ASSIGNMENT_ACTIONS,
	saveDevelopmentCorrection,
	saveDevelopmentRecord,
	type AgendaResearchTicket,
} from "../../domains/dialogue";
import type { AgendaScope } from "./always-on-scope";
import { GOAL_ASSIGNEE, goalForItem } from "./goal-assignments";
import type { AgencyHostDeps } from "./host-types";
import { workRoot } from "./work-observation";

/** The conversation's `delegate`: an operation on work already handed over comes through it too. */
const DELEGATE = "delegate";

/** A pending question's user turn can be retried before it has produced words or used a tool. */
export async function respondWithAssignmentRetry(
	input: Parameters<typeof runRespond>[0],
	agent: AgendaScope["agent"],
	userRunId?: string,
) {
	const reply = await runRespond(input);
	// A successful call can leave no words after the emotion marker is removed.
	if (
		reply.deferred ||
		!userRunId ||
		reply.text ||
		reply.calls.length ||
		!agent
			.view()
			.items.some(
				({ delegatedTo, question, status }) =>
					delegatedTo && question && (status === "open" || status === "doing"),
			)
	)
		return reply;
	input.signal.throwIfAborted();
	getLogger("agency").info("agency.reply_retried", {
		runId: userRunId,
		kind: "assignment",
		reason: reply.emotion ? "emotion_only" : "no_output",
	});
	return runRespond(input);
}

const operation = z.object({
	assignment: z.strictObject({
		id: z.string().min(1),
		action: z.enum(ASSIGNMENT_ACTIONS),
	}),
	request: z.string().optional(),
});

/**
 * A `delegate` call that names work already handed over (`assignment`: its id and what to do to it; the user's
 * answer or the changed conditions are the call's `request`), as the arguments of `controlAssignment`; null for any
 * other call. A malformed one is still this host's: the control refuses it, and it never starts new work.
 */
export function assignmentCall(call: {
	name: string;
	arguments: string;
}): string | null {
	if (call.name !== DELEGATE) return null;
	let raw: unknown;
	try {
		raw = JSON.parse(call.arguments);
	} catch {
		return null;
	}
	if (
		!raw ||
		typeof raw !== "object" ||
		(raw as { assignment?: unknown }).assignment === undefined
	)
		return null;
	const parsed = operation.safeParse(raw);
	if (!parsed.success) return "{}";
	const text = parsed.data.request?.trim();
	return JSON.stringify({
		...parsed.data.assignment,
		...(text ? { text } : {}),
	});
}

const args = z.strictObject({
	id: z.string().min(1),
	action: z.enum(ASSIGNMENT_ACTIONS),
	text: z.string().trim().max(8000).optional(),
});

/**
 * Answers, amends or cancels an assignment as the user's words of `messageId`: through the toolchain's own control,
 * and the agent's item follows (a cancel drops it, an answer closes the question when the assignee moves on).
 */
export async function controlAssignment(input: {
	deps: AgencyHostDeps;
	c: AgendaScope;
	arguments: string;
	/** The user's message the reply answers; the toolchain checks the words are the user's. */
	messageId: string | undefined;
	observed?: ReadonlyMap<string, string>;
	at: number;
	/** Saves the checkpoint of the host (what `startResearch` saves with). */
	save(): Promise<boolean>;
}): Promise<{ content: string }> {
	const { deps, c, at } = input;
	let parsed: z.infer<typeof args>;
	try {
		parsed = args.parse(JSON.parse(input.arguments));
	} catch {
		return { content: "refused: invalid_arguments" };
	}
	const item = c.agent
		.view()
		.items.find((i) => i.id === parsed.id && i.delegatedTo !== undefined);
	if (!item) return { content: "refused: assignment_not_found" };
	if (item.status !== "open" && item.status !== "doing")
		return { content: "refused: assignment_ended" };
	if (item.delegatedTo === GOAL_ASSIGNEE)
		return controlGoal({
			...input,
			parsed,
			item,
			ticket: c.tickets.find((t) => t.itemId === item.id && t.goal),
		});
	if (parsed.action === "approve" || parsed.action === "decline")
		return { content: "refused: goal_confirmation_required" };
	const ticket = c.tickets.find((t) => t.itemId === item.id && t.assignment);
	const state = deps.state;
	if (!state) return { content: "refused: agency_unavailable" };
	// Every operation is the user's: a reply to no words of theirs (a notice, its own speech) changes nothing.
	const messageId = input.messageId;
	if (!messageId) return { content: "refused: utterance_required" };
	if (parsed.action === "cancel") {
		const entry = c.assignments.get(item.id);
		if (ticket) {
			// The scope lets go of the work before the cancel is awaited: a result that comes meanwhile is the cancelled
			// work's, and finds no ticket to be adopted as a failure.
			c.tickets = c.tickets.filter((t) => t !== ticket);
			const observed = c.observed.get(ticket.id);
			c.observed.delete(ticket.id);
			c.assignments.delete(item.id);
			try {
				await deps.store.write((db) => {
					requireAssignmentUser(deps, db, c.id, messageId);
					const root = workRoot(c, ticket.id);
					const view = state.assignmentViewInTransaction(db, root);
					const terminal =
						view?.terminalAttempt &&
						deps.developmentTerminals?.requestInTransaction(
							db,
							view.terminalAttempt,
						);
					if (
						entry &&
						terminal &&
						terminal.conversationId === c.id &&
						!view?.result
					) {
						const id = "dev-stop-" + terminal.id;
						const observed = terminal.files.length
							? `。変更を観測したファイル ${terminal.files.slice(0, 8).join("、")}`
							: "";
						saveDevelopmentRecord(db, {
							id,
							conversationId: c.id,
							scope: c.scope,
							projectId: terminal.projectId,
							at,
							origin: entry,
							request: ticket.question,
							sources: [...ticket.inputs, ...ticket.refs, messageId],
							result: {
								requestId: ticket.itemId,
								resultRef: "terminal:" + terminal.id,
								resultRevision: terminal.updatedAt,
							},
							report: {
								version: 1,
								work: `利用者から中止の指示を受け付けました${observed}。`,
								targetRevision: null,
								checks: [
									{
										scope: "検証",
										status: "unknown",
										source: "unavailable",
										evidenceRefs: [],
									},
								],
								remaining: ["再開前に端末の停止と現在の差分を確認する"],
							},
						});
					}
					state.cancelInTransaction(db, root);
				});
			} catch (error) {
				// Not cancelled: the work goes on as it was.
				c.tickets.push(ticket);
				if (observed !== undefined) c.observed.set(ticket.id, observed);
				if (entry) c.assignments.set(item.id, entry);
				return { content: `refused: ${toErrorCode(error, "cancel_failed")}` };
			}
		} else {
			try {
				deps.store.read((db) =>
					requireAssignmentUser(deps, db, c.id, messageId),
				);
			} catch {
				return { content: "refused: utterance_required" };
			}
		}
		c.assignments.delete(item.id);
		c.agent.assignmentEnded({ itemId: item.id, at, status: "dropped" });
		c.revision++;
		// Saved at once: a checkpoint from before the cancel would bring the request back after a crash.
		let saved = false;
		for (let attempt = 0; attempt < 5 && !saved; attempt++)
			saved = await input.save();
		if (!saved)
			getLogger("agency").warn("agency.cancel_checkpoint_failed", {
				subjectId: c.id,
			});
		c.kick();
		return { content: `cancelled: ${item.delegatedTo}への依頼をやめた` };
	}
	if (!parsed.text) return { content: "refused: text_required" };
	if (!ticket)
		return { content: "refused: not_started（担当はまだ始めていない）" };
	const { action, text } = parsed;
	let terminalCorrection = false;
	try {
		await deps.store.write((db) => {
			requireAssignmentUser(deps, db, c.id, messageId);
			if (!c.tickets.includes(ticket)) throw new Error("assignment_ended");
			const root = workRoot(c, ticket.id);
			const view = state.assignmentViewInTransaction(db, root);
			if (!view || view.conversationId !== c.id || view.result)
				throw new Error("assignment_ended");
			if (
				action === "amend" &&
				view.terminalAttempt &&
				deps.developmentTerminals
			) {
				const terminal = deps.developmentTerminals;
				const target = terminal.requestInTransaction(db, view.terminalAttempt);
				if (
					!target ||
					target.conversationId !== c.id ||
					target.owner !== "direct" ||
					!target.claudeSessionId ||
					target.mode !== "work" ||
					target.state !== "started"
				)
					throw new Error("terminal_steer_target_changed");
				const id = sha256Hex(JSON.stringify([c.id, target.id, messageId]));
				const attemptId = [
					id.slice(0, 8),
					id.slice(8, 12),
					id.slice(12, 16),
					id.slice(16, 20),
					id.slice(20, 32),
				].join("-");
				terminal.enqueueInTransaction(db, {
					attemptId,
					owner: "direct",
					target: "conversation",
					claudeSessionId: target.claudeSessionId,
					mode: "work",
					projectId: target.projectId,
					conversationId: c.id,
					origin: "conversation",
					prompt: text,
					task: text.replace(/\s+/gu, " ").slice(0, 40),
				});
				terminal.reserveCorrectionInTransaction(db, attemptId, target.id, c.id);
				const originId = c.assignments.get(item.id)?.source.messageId;
				if (!originId) throw new Error("assignment_ended");
				saveDevelopmentCorrection(db, {
					attemptId,
					rootId: root,
					conversationId: c.id,
					scope: c.scope,
					originId,
					instructionId: messageId,
				});
				terminalCorrection = true;
				return;
			}
			if (action === "answer") {
				const shown = (input.observed ?? c.observed).get(ticket.id);
				if (
					!shown ||
					!view.question ||
					view.status !== "waiting_user" ||
					JSON.parse(shown)[2] !== assignmentVersion(view)
				)
					throw new Error("question_changed");
			}
			state.controlAssignmentInTransaction(
				db,
				root,
				{ action, text, question: item.question ?? null },
				messageId,
			);
		});
	} catch (error) {
		// An answer the question cannot take is told the shape it needs, so it can be answered again.
		const schema = (error as { inputSchema?: unknown }).inputSchema;
		return {
			content: `refused: ${toErrorCode(error, "control_failed")}${
				schema ? `（回答の形: ${JSON.stringify(schema)}）` : ""
			}`,
		};
	}
	// What the assignee shows next (its next question, its progress) is told to the agent again.
	c.observed.delete(ticket.id);
	c.kick();
	return {
		content: terminalCorrection
			? "queued: 変更指示を受け付けました。担当への引き渡しと反映は確認待ちです。"
			: action === "answer"
				? `answered: ${item.delegatedTo}に回答を渡した`
				: `amended: ${item.delegatedTo}に変更を渡した`,
	};
}

/**
 * A registered goal reported as the agent's assignment: the user's answer, change or call-off goes to the goal (its
 * question answered, its words revised, the goal withdrawn), in the user's words of `messageId`.
 */
async function controlGoal(input: {
	deps: AgencyHostDeps;
	c: AgendaScope;
	parsed: z.infer<typeof args>;
	item: {
		id: string;
		text: string;
		refs: readonly string[];
		question?: string | null;
	};
	observed?: ReadonlyMap<string, string>;
	/** Absent while the agent has not issued the item yet (or after a restart, until it does). */
	ticket: AgendaResearchTicket | undefined;
	messageId: string | undefined;
	at: number;
	save(): Promise<boolean>;
}): Promise<{ content: string }> {
	const { deps, c, parsed, item, ticket } = input;
	const work = deps.goalWork;
	if (!work) return { content: "refused: agency_unavailable" };
	if (!input.messageId) return { content: "refused: utterance_required" };
	if (parsed.action !== "cancel" && !parsed.text)
		return { content: "refused: text_required" };
	const view = deps.store.read((db) =>
		goalForItem(work.viewsInTransaction(db), c.id, item, ticket?.goal),
	);
	if (!view) return { content: "refused: assignment_ended" };
	const shown = ticket && (input.observed ?? c.observed).get(ticket.id);
	if (
		(parsed.action === "answer" ||
			parsed.action === "approve" ||
			parsed.action === "decline") &&
		(!shown ||
			!view.question ||
			view.question.prompt !== item.question ||
			JSON.parse(shown)[2] !== view.question.ref)
	)
		return { content: "refused: goal_question_not_current" };
	let content: string;
	try {
		content = await work.control({
			conversationId: c.id,
			view,
			action: parsed.action,
			text: parsed.text ?? null,
			messageId: input.messageId,
			signal: c.closed.signal,
		});
	} catch (error) {
		return { content: `refused: ${toErrorCode(error, "control_failed")}` };
	}
	if (parsed.action === "cancel") {
		c.tickets = c.tickets.filter((t) => t !== ticket);
		if (ticket) c.observed.delete(ticket.id);
		c.agent.assignmentEnded({
			itemId: item.id,
			at: input.at,
			status: "dropped",
		});
		c.revision++;
		let saved = false;
		for (let attempt = 0; attempt < 5 && !saved; attempt++)
			saved = await input.save();
	} else if (ticket) c.observed.delete(ticket.id);
	c.kick();
	return { content };
}
