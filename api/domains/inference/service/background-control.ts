import type { Database } from "bun:sqlite";
import type { Purpose, Settings } from "../../settings";
import { billingPath } from "../../settings/contracts";
import { getLogger } from "../../../infrastructure/logger";
import type { BackgroundControl } from "../contracts";
import { curationLarmSettings } from "./configured-larm";
import type { InferenceMemoryLedger } from "./memory-ledger";

const log = getLogger("inference");

/**
 * Host-issued background control request, idempotent per task and decision. By default it is LARM only;
 * `route: "conversation"` keeps the saved conversation route (LARM preferred or cloud, as the settings allow);
 * `route: { resourceId }` uses that saved cloud LLM resource only, while it is registered, its connection
 * enabled and the conversation route allows the cloud (otherwise the conversation route).
 * `structuredOutput` makes the output schema a strict provider schema (see `controlJsonOptions`).
 */
/** A background control request's deadline cap. */
const BACKGROUND_MS = 30_000;
/**
 * The cap of a structured request on the conversation route (the steward): long enough for LARM to write its whole
 * output with the room for thinking (1,200 + 10,000 tokens at about 45 tokens/s, 2026-10-31: 90 s cut the thinking
 * of World curation). The cloud fallback reserves its own time out of the deadline.
 */
const STRUCTURED_BACKGROUND_MS = 300_000;

/**
 * Sends a request to a dedicated saved cloud LLM resource (World curation, task sub-agents) while it is registered,
 * its connection enabled and the conversation route allows the cloud. Otherwise the conversation route stays, but
 * only when it can not reach another cloud billing path than the dedicated resource's: an automatic route change
 * never moves a call between two billing paths, so a different path ends on LARM only.
 */
export function routeToResource(
	snapshot: Settings,
	resourceId: string,
	taskId: string,
	strictError?:
		"background_resource_unavailable" | "user_control_resource_unavailable",
) {
	const llm = snapshot.routes.llm;
	const connectionOf = (id: string | null | undefined) => {
		const resource = snapshot.resources.find(
			(r) => r.id === id && r.purpose === "llm",
		);
		return snapshot.connections.find((c) => c.id === resource?.connectionId);
	};
	const dedicated = connectionOf(resourceId);
	if (dedicated?.enabled && llm.cloudAllowed) {
		llm.mode = "cloud-only";
		llm.fallbackId = resourceId;
		return;
	}
	if (strictError) throw new Error(strictError);
	log.warn("inference.background_resource_unusable", { taskId });
	const conversation =
		llm.mode !== "larm-only" && llm.cloudAllowed
			? connectionOf(llm.fallbackId)
			: undefined;
	if (!conversation) return;
	const conversationPath = billingPath(conversation);
	// An unresolved dedicated resource has no path to compare, so the conversation route's cloud path can not be proven the same.
	const dedicatedPath = dedicated ? billingPath(dedicated) : undefined;
	if (dedicated && conversationPath === dedicatedPath) return;
	llm.mode = "larm-only";
	llm.cloudAllowed = false;
	log.warn("inference.route_billing_mismatch", {
		taskId,
		purpose: "llm",
		reason: dedicated ? "route_billing_mismatch" : "dedicated_unresolved",
		// The dedicated resource that was wanted, and the path of the conversation route it could not fall back to.
		connectionId: dedicated?.id,
		billingPath: dedicatedPath,
		source: conversationPath,
	});
}

export function captureBackgroundControl(
	db: Database,
	input: BackgroundControl,
	deps: {
		ledger: InferenceMemoryLedger;
		snapshot(): Settings;
		capture(
			db: Database,
			subject: string,
			purpose: Purpose,
			deadline: number,
			snapshot: Settings,
		): string;
	},
): string {
	if (
		![input.taskId, input.decisionId].every((v) =>
			/^[a-zA-Z0-9_.:-]{1,160}$/.test(v),
		) ||
		![
			input.authorityEpoch,
			input.executionGeneration,
			input.maxOutputTokens,
		].every((v) => Number.isSafeInteger(v) && v > 0) ||
		!Number.isSafeInteger(input.deadline) ||
		!Number.isSafeInteger(input.taskDeadline) ||
		input.deadline <= Date.now() ||
		input.deadline > input.taskDeadline ||
		input.deadline >
			Date.now() +
				(input.structuredOutput ? STRUCTURED_BACKGROUND_MS : BACKGROUND_MS) ||
		// Structured F updates encode both the goal and candidate; unstructured callers keep their existing ceiling.
		input.maxOutputTokens > (input.structuredOutput ? 2400 : 1500)
	)
		throw new Error("invalid_background_control");
	const binding = JSON.stringify([
		input.taskId,
		input.decisionId,
		input.authorityEpoch,
		input.executionGeneration,
		input.deadline,
		input.taskDeadline,
		input.maxOutputTokens,
		input.route ?? "larm-only",
		!!input.structuredOutput,
	]);
	const subject = `background:${input.taskId}:${input.decisionId}`;
	const old = deps.ledger.findRequest(db, subject, "llm");
	if (old) {
		if (old.backgroundBinding !== binding)
			throw new Error("background_control_conflict");
		return old.id;
	}
	const snapshot = deps.snapshot();
	const selectedRoute = input.route;
	if (selectedRoute === undefined || selectedRoute === "curation") {
		snapshot.routes.llm.mode = "larm-only";
		snapshot.routes.llm.cloudAllowed = false;
		if (selectedRoute === "curation") {
			const larm = curationLarmSettings(snapshot);
			if (!larm) throw new Error("larm_profile_missing");
			snapshot.larm = larm;
			snapshot.routes.llm.fallbackId = null;
		}
	} else if (selectedRoute !== "conversation")
		routeToResource(
			snapshot,
			selectedRoute.resourceId,
			input.taskId,
			selectedRoute.strict ? "background_resource_unavailable" : undefined,
		);
	const requestId = deps.capture(db, subject, "llm", input.deadline, snapshot);
	deps.ledger.updateRequest(db, requestId, {
		mode: "control",
		outputLimit: input.maxOutputTokens,
		contextPolicy: "exact",
		parents: [],
		structuredOutput: !!input.structuredOutput,
		backgroundBinding: binding,
		...(selectedRoute === "curation" ? { curationRoute: true } : {}),
	});
	return requestId;
}
