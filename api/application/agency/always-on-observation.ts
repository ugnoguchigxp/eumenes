import type { AgendaTicket, StepOutcome } from "eumenes-agency/agenda";
import type { AgencyRejection } from "../../domains/dialogue/contracts/agency-status";
import { getLogger } from "../../infrastructure/logger";
import type { AgendaScope } from "./always-on-scope";
import { findingWorkRefs, spokenMessageId } from "./always-on-flow";
import { workRoot } from "./work-observation";

const log = getLogger("agency");

const logCalls = (c: AgendaScope, out: StepOutcome) => {
	for (const call of [
		out.plan?.call,
		out.check?.call,
		out.compose?.call,
	].filter((x) => x !== undefined))
		log.debug("agency.llm_call", {
			subjectId: c.id,
			purpose: "think",
			phase: call.purpose,
			...(call.purpose === "plan" ? { source: out.plan?.trigger } : {}),
			outcome: call.code,
			durationMs: call.latencyMs,
			promptTokens: call.inputTokens,
			completionTokens: call.outputTokens,
		});
};

export function rejection(
	c: AgendaScope,
	at: number,
	stage: AgencyRejection["stage"],
	reason: AgencyRejection["reason"],
) {
	c.lastRejection = { at, stage, reason };
	log.info("agency.proposal_rejected", {
		subjectId: c.id,
		phase: stage,
		reason,
	});
}

export function observeStep(c: AgendaScope, out: StepOutcome) {
	logCalls(c, out);
	for (const item of out.plan?.added ?? [])
		log.info("agency.proposal_added", {
			subjectId: c.id,
			stepId: item.id,
			kind: item.kind,
			source: out.plan?.trigger,
		});
	if (out.plan?.rejected.length)
		rejection(
			c,
			out.at,
			"plan",
			out.plan.rejected.includes("research:same_theme")
				? "same_theme"
				: "rule_rejected",
		);
	else if (out.plan?.dropped.length) rejection(c, out.at, "plan", "dropped");
	if (out.check)
		log.info("agency.research_checked", {
			subjectId: c.id,
			stepId: out.check.itemId,
			outcome: out.check.verdict,
		});
	if (out.check?.verdict === "covered" || out.check?.verdict === "failed")
		rejection(c, out.at, "check", out.check.verdict);
	if (out.repeats.length) rejection(c, out.at, "compose", "question_repeat");
	if (out.compose?.declined !== null && out.compose?.declined !== undefined)
		rejection(c, out.at, "compose", "declined");
}

export function observeSpeech(
	c: AgendaScope,
	ticket: Extract<AgendaTicket, { kind: "speak" }>,
	outcome: "appended" | "routed",
) {
	const workRefs = findingWorkRefs(c, ticket.refs);
	for (const workRef of workRefs.length ? workRefs : [undefined])
		log.info("agency.speech_dispatch", {
			subjectId: c.id,
			stepId: ticket.itemId,
			operationId: workRef ? workRoot(c, workRef) : undefined,
			utteranceId: spokenMessageId(c, ticket),
			outcome,
		});
}
