import { z } from "zod";
import type { Database } from "bun:sqlite";
import { getLogger } from "../../../infrastructure/logger";
import { stateProposalSchema } from "../contracts/collaboration-state";
import type { Receipt } from "../../inference";
import { sessionById } from "../repository";
import type { TurnInput } from "./specialist-turn";
import { statefulSpecialistContract } from "./specialist-action";
import { StaleTurn } from "./specialist-invoke";
import {
	type EditVerification,
	orderedRequirements,
	revisesWithoutSource,
} from "./specialist-verification";
import {
	collaborationSnapshot,
	collaborationReference,
	adoptCollaborationState,
	stateUpdateBase,
} from "./collaboration-state";
import { isSpecialistReadTool } from "./executor-read";
import { materialReadTool } from "./specialist-handoff-context";
import { specialistExecutionSource } from "./specialist-source";
import type { DialogueDeps } from "./context";
const log = getLogger("dialogue");
/** What a state update itself got wrong (not the session, the revision or the receipt): its operation still runs. */
const STATE_CONTENT_REJECTIONS: ReadonlySet<string> = new Set([
	"duplicate_fact",
	"fact_missing",
	"superseded_fact_missing",
	"supersession_cycle",
	"source_invalid",
	"confirmation_evidence_required",
	"candidate_state_invalid",
]);

/** State adoption shares the turn's live-run, cancellation and receipt boundary. */
const stateChanges = z.looseObject({
	stateUpdate: stateProposalSchema
		.pick({ upserts: true, removals: true })
		.nullish(),
});
const fullStateUpdate = z.looseObject({ stateUpdate: stateProposalSchema });

function proposalRefusal(error: z.ZodError) {
	return {
		ok: false as const,
		reason: "proposal_invalid",
		issues: error.issues.slice(0, 8).map((issue) => ({
			path: issue.path.join("."),
			code: issue.code,
			...("expected" in issue ? { expected: issue.expected } : {}),
		})),
	};
}

export function isSpecialistLookup(tool: string, input: TurnInput) {
	return (
		tool === input.guidanceToolId ||
		tool === materialReadTool.id ||
		isSpecialistReadTool(tool)
	);
}

export async function statefulAction(
	deps: DialogueDeps,
	input: TurnInput,
	signal: AbortSignal,
	stillMine: (tx: Database) => void,
	verification: EditVerification | undefined,
	output: {
		value: unknown;
		receipt: Receipt;
		call: number;
		baseline?: ReturnType<typeof stateUpdateBase>;
	},
) {
	let value = output.value;
	let invalid = false;
	if (output.baseline) {
		const proposal = stateChanges.safeParse(value);
		if (!proposal.success) {
			if (
				!verification ||
				typeof value !== "object" ||
				!value ||
				!("action" in value) ||
				value.action !== "invoke"
			)
				return proposalRefusal(proposal.error);
			invalid = true;
			value = { ...value, stateUpdate: output.baseline };
		} else
			value = {
				...proposal.data,
				stateUpdate: { ...output.baseline, ...proposal.data.stateUpdate },
			};
	}
	const checked = statefulSpecialistContract.check(value, !!verification);
	if (!checked.ok) {
		if (checked.reason === "proposal_invalid") {
			const proposal = fullStateUpdate.safeParse(value);
			if (!proposal.success) return proposalRefusal(proposal.error);
		}
		return checked;
	}
	const adopted = await deps.store.write((tx) => {
		stillMine(tx);
		signal.throwIfAborted();
		if (!deps.larm.validateReceiptInTransaction?.(tx, output.receipt))
			throw new StaleTurn("permission_revoked");
		const session = sessionById(tx, input.sessionId)!;
		const source = verification
			? specialistExecutionSource(
					deps,
					tx,
					input.runId,
					input.sessionId,
					input.epoch,
				)
			: null;
		const requestRef = source ? `${source.messageId}:${source.digest}` : "";
		if (verification) {
			if (!source) throw new StaleTurn("source_invalid");
			const before = collaborationSnapshot(deps, tx, session, input.runId);
			if (
				revisesWithoutSource(before.state.facts, checked.proposal, requestRef)
			)
				return { ok: false as const, reason: "correction_source_required" };
		}
		const adopted = adoptCollaborationState(
			deps,
			tx,
			{
				sessionId: input.sessionId,
				epoch: input.epoch,
				runId: input.runId,
				operationId: `${input.runId}:${input.sessionId}:${input.epoch}:${output.call}`,
			},
			checked.proposal,
			verification
				? (candidate, host) =>
						orderedRequirements(candidate.facts, host) !== null
				: undefined,
		);
		if (
			verification &&
			(adopted.ok || STATE_CONTENT_REJECTIONS.has(adopted.reason))
		) {
			const state = collaborationSnapshot(deps, tx, session, input.runId);
			if (
				verification.active ||
				checked.proposal.upserts.some(
					(f) => f.kind === "condition" && f.status === "confirmed",
				) ||
				(checked.action.kind === "invoke" &&
					checked.action.tool !== "doc.view" &&
					!isSpecialistLookup(checked.action.tool, input)) ||
				(checked.action.kind === "reply" && checked.action.completion)
			)
				verification.bind(
					tx,
					state.host,
					state.state,
					requestRef,
					invalid || !adopted.ok,
				);
		}
		return adopted;
	});
	if (adopted.ok) return { ok: true as const, action: checked.action };
	// A valid operation is not lost to a broken state update: the state stays as it was (spec
	// specialist-over-asking-improvement §6.3). A reply goes back to the repair as before.
	if (
		checked.action.kind === "invoke" &&
		STATE_CONTENT_REJECTIONS.has(adopted.reason)
	) {
		log.warn("dialogue.specialist_state_skipped", {
			reason: adopted.reason,
			toolchainId: input.set.toolchainId,
		});
		return { ok: true as const, action: checked.action };
	}
	return adopted;
}

export function stateReference(
	deps: DialogueDeps,
	tx: Database,
	input: TurnInput,
	reference: string,
) {
	if (!input.set.agent.collaborationState || input.observation)
		return { content: reference };
	const hostBound = input.set.agent.collaborationState === "host-bound";
	const snapshot = collaborationSnapshot(
		deps,
		tx,
		sessionById(tx, input.sessionId)!,
		input.runId,
	);
	return {
		content: reference + collaborationReference(snapshot, hostBound),
		baseline: hostBound ? stateUpdateBase(snapshot) : undefined,
	};
}
