import type { Database } from "bun:sqlite";
import type { Settings } from "../../settings/contracts";
import { routeToResource } from "./background-control";
import type { InferenceMemoryLedger } from "./memory-ledger";
import { routeConversation } from "./snapshot-port";

/** Control requests authorized by their host operation, independent of a dialogue parent. */
export function createIndependentControls(
	ledger: InferenceMemoryLedger,
	snapshotInTransaction: (db: Database) => Settings,
	capture: (
		db: Database,
		subject: string,
		purpose: "llm",
		deadline: number,
		snapshot: Settings,
	) => string,
) {
	return {
		/**
		 * Host-only control request that does not depend on a pending parent
		 * (e.g. after the source answer was accepted). Uses the *current* settings
		 * snapshot, LARM only, exact context, never inherits another deadline.
		 * `structuredOutput` makes the output schema a strict provider schema (see `controlJsonOptions`).
		 */
		captureMaintenanceControlInTransaction(
			db: Database,
			input: {
				subject: string;
				deadline: number;
				maxOutputTokens: number;
				structuredOutput?: boolean;
			},
		) {
			if (!input.subject || input.deadline <= Date.now())
				throw new Error("invalid_maintenance_control");
			const snapshot = structuredClone(snapshotInTransaction(db));
			snapshot.routes.llm.mode = "larm-only";
			snapshot.routes.llm.cloudAllowed = false;
			const requestId = capture(
				db,
				input.subject,
				"llm",
				input.deadline,
				snapshot,
			);
			ledger.updateRequest(
				db,
				requestId,
				{
					mode: "control",
					outputLimit: Math.min(2048, Math.max(1, input.maxOutputTokens)),
					contextPolicy: "exact",
					parents: [],
					...(input.structuredOutput ? { structuredOutput: true } : {}),
				},
				(r) => r.status === "pending",
			);
			return requestId;
		},
		captureUserControlInTransaction(
			db: Database,
			input: {
				subject: string;
				deadline: number;
				maxOutputTokens: number;
				attemptMs?: number;
				route?: "conversation" | "subagent";
				resourceId?: string;
				structuredOutput?: boolean;
			},
		) {
			if (
				!/^[a-z][a-z0-9_-]{1,39}:[a-zA-Z0-9-]{1,160}$/.test(input.subject) ||
				!Number.isSafeInteger(input.deadline) ||
				input.deadline <= Date.now() ||
				input.deadline > Date.now() + 120_000 ||
				!Number.isSafeInteger(input.maxOutputTokens) ||
				input.maxOutputTokens < 1 ||
				input.maxOutputTokens > 8192 ||
				(input.attemptMs !== undefined &&
					(!Number.isSafeInteger(input.attemptMs) ||
						input.attemptMs < 1000 ||
						input.attemptMs > 120_000))
			)
				throw new Error("invalid_user_control");
			const snapshot = structuredClone(snapshotInTransaction(db));
			if (input.resourceId !== undefined) {
				routeToResource(
					snapshot,
					input.resourceId,
					input.subject,
					"user_control_resource_unavailable",
				);
			} else if (input.route === "conversation") {
				routeConversation(snapshot);
			} else if (input.route !== "subagent") {
				snapshot.routes.llm.mode = "larm-only";
				snapshot.routes.llm.cloudAllowed = false;
			}
			const requestId = capture(
				db,
				input.subject,
				"llm",
				input.deadline,
				snapshot,
			);
			ledger.updateRequest(
				db,
				requestId,
				{
					mode: "control",
					outputLimit: input.maxOutputTokens,
					attemptMs: input.attemptMs ?? null,
					contextPolicy: "exact",
					parents: [],
					...(input.structuredOutput ? { structuredOutput: true } : {}),
				},
				(r) => r.status === "pending",
			);
			return requestId;
		},
	};
}
