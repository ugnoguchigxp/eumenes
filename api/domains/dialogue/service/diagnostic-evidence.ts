import type { Database } from "bun:sqlite";
import {
	hash,
	scheduleReadTarget,
	type ScheduleReadTarget,
} from "../../capabilities";
import type { ConversationEvent } from "../../continuity";
import { z } from "zod";
import { diagnosticRef } from "../contracts/diagnostics";
import { runViewingSchema } from "../contracts/specialist";
import { byId, runViewing } from "../repository";
import type { DialogueDeps } from "./context";
import type { ExecutionReference } from "../../tool-runtime";
import {
	failureLabel,
	observedRunFailure,
	recentMemoryCapabilitiesFailures,
	runFailureRef,
} from "./run-failures";

export const REPAIR_TOOLCHAIN = "claude-code.repair";
const savedEvidence = z.object({
	action: z.literal("read"),
	tool: z.literal("read_runs"),
	diagnostic: z.strictObject({
		runId: z.uuid(),
		target: scheduleReadTarget,
		digest: z.string().length(64),
		messageDigests: z.array(z.string().length(64)),
	}),
});

function blockedOf(deps: DialogueDeps, db: Database, conversationId: string) {
	return new Set(
		deps.memory?.blockedMessageIdsOfConversationInTransaction(
			db,
			conversationId,
		) ?? [],
	);
}

export function messageDigests(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	ids: readonly string[],
) {
	const blocked = blockedOf(deps, db, conversationId);
	const messages = ids.map((id) =>
		blocked.has(id)
			? null
			: deps.conversation.messageInTransaction(db, id)?.message,
	);
	return messages.every((message) => message?.conversationId === conversationId)
		? messages.map((message) => hash(message!.text))
		: null;
}

/** The same bounded projection is used for the answer, the evidence digest and the approved handover. */
export function readDiagnostic(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	runId: string,
	target: ScheduleReadTarget,
) {
	if (!deps.diagnostics) return null;
	const blocked = blockedOf(deps, db, conversationId);
	const projection = deps.diagnostics.readInTransaction(
		db,
		{
			conversationId,
			viewing: runViewingSchema.safeParse(runViewing(db, runId)).data ?? null,
			registrationVisible(requestId) {
				const origin = byId(db, requestId);
				return (
					!origin ||
					(origin.conversationId === conversationId &&
						!blocked.has(origin.inputMessageId) &&
						!!deps.conversation.messageInTransaction(db, origin.inputMessageId))
				);
			},
			run(id) {
				const run = byId(db, id);
				return run?.conversationId === conversationId &&
					!blocked.has(run.inputMessageId)
					? run
					: null;
			},
			answerSaved(run) {
				return (
					!!run.answerMessageId &&
					!blocked.has(run.answerMessageId) &&
					!!deps.conversation.messageInTransaction(db, run.answerMessageId)
				);
			},
		},
		target,
	);
	const bounded = { ...projection, items: [] as typeof projection.items };
	for (const item of projection.items) {
		bounded.items.push(item);
		if (JSON.stringify(bounded).length <= 2700) continue;
		bounded.items.pop();
		bounded.coverage = "partial";
		bounded.scope = { ...bounded.scope, output: "limited" };
		break;
	}
	return bounded;
}

function fromEvent(event: ConversationEvent | null) {
	if (
		!event ||
		event.forgotten ||
		event.by !== "agent" ||
		event.type !== "acted" ||
		!event.text
	)
		return null;
	const parsed = savedEvidence.safeParse(JSON.parse(event.text));
	return parsed.success ? parsed.data.diagnostic : null;
}

/** Resolves only host-issued evidence in this conversation and rejects changed sources or results. */
export function verifiedDiagnostic(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	ref: string,
	currentRunId?: string,
	refresh = false,
) {
	if (!diagnosticRef.safeParse(ref).success) return null;
	try {
		const event = deps.continuity.events.eventInTransaction(
			db,
			conversationId,
			Number(ref.slice(1)),
		);
		const evidence = fromEvent(event);
		if (!evidence || !event) return null;
		const run = byId(db, evidence.runId);
		if (
			!run ||
			run.conversationId !== conversationId ||
			(run.status !== "completed" && run.id !== currentRunId)
		)
			return null;
		const digests = messageDigests(deps, db, conversationId, event.messageIds);
		if (!digests || hash(digests) !== hash(evidence.messageDigests))
			return null;
		const result = readDiagnostic(
			deps,
			db,
			conversationId,
			run.id,
			evidence.target,
		);
		return result && (refresh || hash(result) === evidence.digest)
			? {
					ref,
					observedAt: refresh ? deps.clock() : event.at,
					sourceRunId: run.id,
					target: evidence.target,
					...result,
				}
			: null;
	} catch {
		return null;
	}
}

function recentReads(deps: DialogueDeps, db: Database, conversationId: string) {
	if (!deps.diagnostics) return [];
	const events = deps.continuity.events;
	return events
		.loggedAfterInTransaction(
			db,
			conversationId,
			Math.max(0, events.latestSeqInTransaction(db, conversationId) - 40),
		)
		.filter((event) => fromEvent(event) !== null)
		.slice(-3);
}

export function recentDiagnostics(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
) {
	const events = deps.continuity.events;
	const recent = events.loggedAfterInTransaction(
		db,
		conversationId,
		Math.max(0, events.latestSeqInTransaction(db, conversationId) - 40),
	);
	const fromEvents = recent.flatMap((event) => {
		const failed = observedRunFailure(deps, db, event);
		if (failed)
			return [
				{
					at: failed.at,
					ref: event.id,
					line: `- ${failureLabel[failed.operation]}の失敗 ${event.id}（${failed.at}、${failed.status ?? failed.code}）`,
				},
			];
		const evidence = verifiedDiagnostic(deps, db, conversationId, event.id);
		return evidence
			? [
					{
						at: event.at,
						ref: event.id,
						line: `- 予約の診断 ${event.id}（${event.at}${evidence.target.id ? `、予約 ${evidence.target.id}` : ""}）`,
					},
				]
			: [];
	});
	const fromMemory = recentMemoryCapabilitiesFailures(
		deps,
		db,
		conversationId,
	).map((failed) => ({
		at: failed.at,
		ref: failed.ref,
		line: `- ${failureLabel[failed.operation]}の失敗 ${failed.ref}（${failed.at}、${failed.status ?? failed.code}）`,
	}));
	return [...fromEvents, ...fromMemory]
		.sort((a, b) => a.at.localeCompare(b.at) || a.ref.localeCompare(b.ref))
		.slice(-3)
		.map(({ ref, line }) => ({ ref, line }));
}

export function repairDiagnosticReference(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	ref: string,
	currentRunId?: string,
): ExecutionReference | null {
	const failed = runFailureRef(deps, db, conversationId, ref);
	const schedule = failed
		? null
		: verifiedDiagnostic(deps, db, conversationId, ref, currentRunId);
	const preview = failed
		? JSON.stringify(failed)
		: schedule
			? JSON.stringify({
					at: schedule.observedAt,
					runId: schedule.sourceRunId,
					scope: schedule.scope,
					coverage: schedule.coverage,
					items: schedule.items.filter(
						(_item, i) =>
							JSON.stringify(schedule.items.slice(0, i + 1)).length <= 1200,
					),
				})
			: null;
	if (!preview || preview.length > 2000) return null;
	return {
		ref,
		owner: "dialogue",
		kind: "result",
		id: failed?.runId ?? schedule!.sourceRunId,
		revision: ref,
		label: failed ? failureLabel[failed.operation] : "予約の診断",
		digest: hash(preview),
		preview,
	};
}

export function backgroundDiagnostic(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
) {
	const event = recentReads(deps, db, conversationId).at(-1);
	const result = event
		? verifiedDiagnostic(deps, db, conversationId, event.id, undefined, true)
		: null;
	if (!result) return null;
	const { observedAt, ...facts } = result;
	return {
		text: JSON.stringify({ observedAt, ...facts }),
		digest: hash(facts),
	};
}
