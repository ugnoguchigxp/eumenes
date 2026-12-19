/**
 * Stage 1 classifier for interrupted work after a backend restart (EUM014,
 * spec/restart-work-continuation-design-2026-12-19.md).
 *
 * Core invariant: an external operation with unknown outcome is NEVER
 * auto-resent across a restart.
 */
export type RestartDisposition =
	| "auto_resumable"
	| "external_reverify"
	| "human_confirm"
	| "interrupted_terminal";

export type RestartWorkKind =
	| "queued_job"
	| "timer"
	| "schedule"
	| "readonly_research"
	| "external_runner"
	| "external_mutation"
	| "foreground_dialogue"
	| "voice_turn";

export type RestartWorkInput = {
	kind: RestartWorkKind;
	started: boolean;
	executionId?: string | null;
	intentRecorded?: boolean;
	cancelled?: boolean;
	forgotten?: boolean;
	expired?: boolean;
	authorityRevoked?: boolean;
	stopConfirmed?: boolean;
};

export type RestartClassification = {
	disposition: RestartDisposition;
	reason: string;
	allowAutoResend: boolean;
	requiresWorkspaceGuard: boolean;
};

/** Classifies a persisted job or work item into its safe post-restart action. */
export function classifyInterruptedWork(
	input: RestartWorkInput,
): RestartClassification {
	if (input.cancelled) {
		return {
			disposition: "interrupted_terminal",
			reason: "cancelled",
			allowAutoResend: false,
			requiresWorkspaceGuard: false,
		};
	}
	if (input.forgotten) {
		return {
			disposition: "interrupted_terminal",
			reason: "forgotten",
			allowAutoResend: false,
			requiresWorkspaceGuard: false,
		};
	}
	if (input.expired) {
		return {
			disposition: "interrupted_terminal",
			reason: "expired",
			allowAutoResend: false,
			requiresWorkspaceGuard: false,
		};
	}
	if (input.authorityRevoked) {
		return {
			disposition: "interrupted_terminal",
			reason: "authority_revoked",
			allowAutoResend: false,
			requiresWorkspaceGuard: false,
		};
	}
	if (input.kind === "foreground_dialogue" || input.kind === "voice_turn") {
		return {
			disposition: "interrupted_terminal",
			reason: "foreground_turn_interrupted",
			allowAutoResend: false,
			requiresWorkspaceGuard: false,
		};
	}
	if (input.kind === "external_mutation") {
		if ((input.started || input.intentRecorded) && !input.stopConfirmed) {
			return {
				disposition: "human_confirm",
				reason: "external_mutation_outcome_unknown",
				allowAutoResend: false,
				requiresWorkspaceGuard: true,
			};
		}
		if (input.stopConfirmed) {
			return {
				disposition: "interrupted_terminal",
				reason: "stop_confirmed",
				allowAutoResend: false,
				requiresWorkspaceGuard: false,
			};
		}
		return {
			disposition: "auto_resumable",
			reason: "not_dispatched",
			allowAutoResend: true,
			requiresWorkspaceGuard: false,
		};
	}
	if (input.kind === "external_runner") {
		if (input.executionId) {
			return {
				disposition: "external_reverify",
				reason: "runner_execution_saved",
				allowAutoResend: false,
				requiresWorkspaceGuard: true,
			};
		}
		if (input.started || input.intentRecorded) {
			return {
				disposition: "human_confirm",
				reason: "runner_launch_outcome_unknown",
				allowAutoResend: false,
				requiresWorkspaceGuard: true,
			};
		}
		return {
			disposition: "auto_resumable",
			reason: "not_dispatched",
			allowAutoResend: true,
			requiresWorkspaceGuard: false,
		};
	}
	if (input.kind === "readonly_research") {
		if (input.started && input.executionId) {
			return {
				disposition: "external_reverify",
				reason: "research_execution_saved",
				allowAutoResend: false,
				requiresWorkspaceGuard: false,
			};
		}
		return {
			disposition: "auto_resumable",
			reason: input.started ? "idempotent_readonly" : "not_dispatched",
			allowAutoResend: true,
			requiresWorkspaceGuard: false,
		};
	}
	// queued_job, timer, schedule
	return {
		disposition: "auto_resumable",
		reason: "durable_queue_item",
		allowAutoResend: true,
		requiresWorkspaceGuard: false,
	};
}
