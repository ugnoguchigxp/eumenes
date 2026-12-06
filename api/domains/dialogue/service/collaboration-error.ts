import type { z } from "zod";

type HostInputErrorCode =
	| "turn_context_invalid"
	| "json_resource_limit"
	| "state_schema_unsupported_or_invalid"
	| "forget_request_invalid"
	| "session_changed"
	| "state_revision_conflict"
	| "source_revision_conflict"
	| "candidate_state_invalid";

/** Where an input broke and the kind of break, with the input value omitted. */
export type Issue = { readonly path: string; readonly code: string };

export class CollaborationError extends Error {
	override readonly name = "CollaborationError";
	readonly code: HostInputErrorCode;
	readonly issues: readonly Issue[];
	constructor(code: HostInputErrorCode, issues: readonly Issue[] = []) {
		super(code);
		this.code = code;
		this.issues = issues;
	}
}

const MAX_ISSUES = 16;
/** A Zod failure as issues: the path and the code, with the received value dropped. */
export function issuesOf(error: z.ZodError): Issue[] {
	return error.issues.slice(0, MAX_ISSUES).map((issue) => ({
		path: issue.path.map(String).join("."),
		code: issue.code,
	}));
}
