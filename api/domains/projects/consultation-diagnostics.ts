import type { ConsultationRoute } from "./consultation-contracts";

export type Rejection =
	| "screen_expired"
	| "publication_changed"
	| "invalid_shape"
	| "route_invalid"
	| "thread_missing"
	| "thread_unexpected"
	| "multiple_threads"
	| "thread_mismatch"
	| "duplicate_reference"
	| "duplicate_target"
	| "target_ambiguous"
	| "unknown_reference"
	| "target_changed"
	| "order_changed"
	| "basis_changed"
	| "presentation_changed"
	| "invalid_goal"
	| "invalid_recommendation"
	| "invalid_display"
	| "option_order"
	| "condition_changed"
	| "quote_mismatch"
	| "excerpt_mismatch"
	| "invalid_payload"
	| "operation_unavailable"
	| "extra_evidence"
	| "extra_delegation"
	| "extra_folder"
	| "invalid_folder"
	| "duplicate_option"
	| "option_expired"
	| "document_unavailable"
	| "input_mismatch"
	| "authority_expired"
	| "version_missing"
	| "version_changed"
	| "invalid_reply"
	| "wrong_request"
	| "wrong_contact"
	| "earlier_reply"
	| "already_decided"
	| "already_started"
	| "invalid_delegation"
	| "worker_unverified"
	| "cancelled"
	| "interrupted"
	| "timeout"
	| "request_conflict"
	| "inference_unavailable"
	| "unexpected"
	| "late_delivery"
	| "confirmation_changed"
	| "duplicate_confirmation"
	| "invalid_selection";

// Keep the public message unchanged. Neither parser errors nor supplied values
// are copied into the error or the structured diagnostic fields.
export class ConsultationRejection extends Error {
	constructor(
		readonly reason: Rejection,
		message = "project_revision_changed",
	) {
		super(message);
	}
}
export function rejectConsultation(reason: Rejection, message?: string): never {
	throw new ConsultationRejection(reason, message);
}

export function rejectionReason(error: unknown): Rejection {
	if (error instanceof ConsultationRejection) return error.reason;
	if (!(error instanceof Error)) return "unexpected";
	switch (error.message) {
		case "project_operation_unavailable":
			return "operation_unavailable";
		case "request_conflict":
			return "request_conflict";
		case "permission_revoked":
		case "project_authority_expired":
		case "project_changes_stopped":
			return "authority_expired";
		case "project_workspace_unavailable":
		case "project_folder_unavailable":
			return "invalid_folder";
		case "project_execution_unverified":
			return "worker_unverified";
		case "project_delegation_invalid":
			return "invalid_delegation";
		case "project_reply_invalid":
			return "invalid_reply";
		case "project_revision_changed":
			return "target_changed";
		case "deadline_exceeded":
			return "timeout";
	}
	if (error.name === "AbortError") return "cancelled";
	if (error.name === "TimeoutError") return "timeout";
	if (error.name === "ZodError" || error instanceof SyntaxError)
		return "invalid_shape";
	return "unexpected";
}

type Candidate = {
	ref: string;
	thread?: unknown;
	selected?: boolean;
	order?: string;
	requestId?: string;
	projectId?: string;
};
function counts(items: Candidate[]) {
	const total = [0, 0, 0, 0];
	for (const item of items) {
		const i = item.thread ? 0 : item.selected ? 1 : item.order ? 2 : 3;
		total[i] = total[i]! + 1;
	}
	return total.join("/");
}
export function repeatedRequest(items: Candidate[]) {
	const requests = items.filter((x) => !x.thread && x.requestId);
	return (
		new Set(requests.map((x) => JSON.stringify([x.projectId, x.requestId])))
			.size < requests.length
	);
}
export function routeShape(items: Candidate[], route?: ConsultationRoute) {
	const selected =
		route?.targetRefs.flatMap(
			(ref) => items.find((item) => item.ref === ref) ?? [],
		) ?? [];
	return {
		shape: counts(items),
		...(route
			? {
					kind: route.route,
					controlAction: route.progressOnly ? "progress" : route.consultation,
					actualType: counts(selected),
					issueCount: route.targetRefs.length - selected.length,
					expectedType: repeatedRequest(selected) ? "same_request" : "distinct",
				}
			: {}),
	};
}
