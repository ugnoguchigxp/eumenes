import type { Database } from "bun:sqlite";
import type { AssignmentRequest } from "../../domains/dialogue/contracts";
import type {
	AgendaAssignment,
	AgendaResearchTicket,
} from "../../domains/dialogue";
import type { ExecutionView } from "../../domains/tool-runtime";
import { canonicalJson, sha256Hex } from "../../infrastructure/digest";
import type { AgendaScope } from "./always-on-scope";
import type { AgencyHostDeps } from "./host-types";

const digest = (value: unknown) =>
	sha256Hex(
		canonicalJson(value, { omitUndefined: true, keyOrder: "codeUnit" }),
	);

// The existing note owns this result. It can be recognised after a retry without a second work ledger.
function resultId(
	entry: AssignmentRequest | AgendaAssignment,
	request: string,
) {
	const { source, revisionId, references, basisRefs, basisInputs, details } =
		entry;
	return (
		"na" +
		digest([
			source.conversationId,
			source.messageId,
			source.digest,
			revisionId,
			request.trim(),
			basisRefs ?? [],
			references,
			details ?? null,
			...(basisInputs?.length ? [basisInputs] : []),
		])
	);
}

export function adoptedResult(c: AgendaScope, request: AssignmentRequest) {
	const id = resultId(request, request.request);
	return [...c.notes, ...c.retired].some((note) => note.id === id);
}

export function assignmentNoteId(c: AgendaScope, ticket: AgendaResearchTicket) {
	if (!ticket.assignment) return;
	const entry = c.assignments.get(ticket.itemId);
	const item = c.agent.view().items.find((i) => i.id === ticket.itemId);
	if (entry && item) return resultId(entry, item.text);
}

export function assignmentVersion(view: ExecutionView) {
	return digest([
		view.id,
		view.revision,
		view.status,
		view.question?.id ?? null,
		view.result && [
			view.result.status,
			view.result.refs,
			view.result.fulfilled,
			view.result.missing,
			view.result.links ?? [],
		],
	]);
}

export function requireAssignmentUser(
	deps: AgencyHostDeps,
	db: Database,
	conversationId: string,
	id: string,
) {
	const words = deps.conversation.sourceInTransaction(db, id);
	if (
		words.state !== "available" ||
		words.message.role !== "user" ||
		words.message.conversationId !== conversationId ||
		deps.memory.isBlockedInTransaction?.(db, id)
	)
		throw new Error("utterance_required");
}
