import { autonomousActionSource } from "../../domains/dialogue";
import { hash } from "../../domains/capabilities";
import {
	isStandardExecutionSource,
	type ToolchainExecutionPort,
} from "../../domains/tool-runtime";
import type { TaskChildContext } from "./task-execution-catalog";
import type { TaskExecutionHost } from "./task-execution-port";
import { reference } from "./task-execution-values";
export function taskExecutionSources(
	host: TaskExecutionHost,
	context: TaskChildContext,
): Pick<
	ToolchainExecutionPort,
	| "validSourceInTransaction"
	| "controlSourceInTransaction"
	| "validReferenceInTransaction"
	| "readReferenceInTransaction"
> {
	const { agents, dialogue, conversation, memory, resources } = host;
	const { resolve, bound } = context;
	const checkingReferences = new Set<string>();
	const port: ReturnType<typeof taskExecutionSources> = {
		validSourceInTransaction(db, source) {
			if (!isStandardExecutionSource(source)) return false;
			if (source.origin === "workflow")
				return (
					!!host.workflowSteps &&
					!!host.workflowAuthority?.planInTransaction(db, source)
				);
			if (
				source.origin === "autonomous" &&
				(!source.agency ||
					!host.routing.cardInTransaction(
						db,
						source.agency.capabilityRevisionId,
					))
			)
				return false;
			if (
				source.origin === "autonomous" &&
				host.settings?.inTransaction(db).agency.actions?.enabled === false
			)
				return false;
			const current =
				source.origin === "autonomous"
					? autonomousActionSource(db, source.runId, Date.now())
					: source.specialistSessionId !== undefined
						? dialogue.specialistExecutionSourceInTransaction(
								db,
								source.runId,
								source.specialistSessionId,
								source.specialistEpoch,
							)
						: dialogue.executionSourceInTransaction(db, source.runId);
			const { amendments, responses, ...original } = source;
			return (
				!!current &&
				hash(current) === hash(original) &&
				![...(amendments ?? []), ...(responses ?? [])].some((update) => {
					const sessionId = update.specialistSessionId;
					const control =
						sessionId && !source.specialistSessionId && !source.origin
							? dialogue.specialistExecutionResponseInTransaction(
									db,
									source.conversationId,
									update.messageId,
									sessionId,
								)
							: port.controlSourceInTransaction(
									db,
									source.conversationId,
									update.messageId,
									source,
								);
					return !control || hash(control) !== hash(update);
				})
			);
		},
		controlSourceInTransaction(db, conversationId, messageId, forSource) {
			if (forSource && !isStandardExecutionSource(forSource)) return null;
			const message = conversation.messageInTransaction(db, messageId)?.message;
			if (
				!message?.runId ||
				message.role !== "user" ||
				message.conversationId !== conversationId
			)
				return null;
			const source =
				forSource?.specialistSessionId !== undefined
					? dialogue.specialistExecutionSourceInTransaction(
							db,
							message.runId,
							forSource.specialistSessionId,
							forSource.specialistEpoch,
						)
					: dialogue.executionSourceInTransaction(db, message.runId);
			return source?.messageId === messageId
				? {
						messageId: source.messageId,
						request: source.request,
						digest: source.digest,
					}
				: null;
		},
		validReferenceInTransaction(db, source, ref) {
			if (!isStandardExecutionSource(source)) return false;
			if (source.origin === "workflow" && ref.owner !== "agent-runtime")
				return false;
			if (checkingReferences.has(ref.ref) || checkingReferences.size >= 32)
				return false;
			checkingReferences.add(ref.ref);
			try {
				// A resource still resolves, and its preview is the one the conversation handed over.
				if (ref.kind === "resource")
					return (
						!!resources?.resolveInTransaction(db, ref.ref).ok &&
						hash(ref.preview) === ref.digest
					);
				if (ref.owner === "conversation") {
					const message = conversation.messageInTransaction(
						db,
						ref.id,
					)?.message;
					return (
						!!message &&
						message.conversationId === source.conversationId &&
						hash(message.text) === ref.digest &&
						!memory
							?.blockedMessageIdsOfConversationInTransaction(
								db,
								source.conversationId,
							)
							.includes(ref.id)
					);
				}
				if (
					ref.owner === "dialogue" &&
					ref.kind === "result" &&
					source.conversationId
				) {
					const actual = dialogue.repairDiagnosticReferenceInTransaction?.(
						db,
						source.conversationId,
						ref.ref,
					);
					return (
						!!actual &&
						actual.id === ref.id &&
						actual.revision === ref.revision &&
						actual.digest === ref.digest &&
						actual.preview === ref.preview
					);
				}
				if (ref.owner === "memory")
					return (
						memory?.executionReferenceInTransaction(db, ref) !== null &&
						!!memory
					);
				if (ref.owner !== "agent-runtime") return false;
				const stored = agents.executions.resultReferenceInTransaction(
					db,
					source.conversationId,
					ref,
				);
				if (!stored) return false;
				if (
					source.origin === "workflow" &&
					stored.child.source.runId !== source.runId
				)
					return false;
				if (
					!port.validSourceInTransaction(db, stored.child.source) ||
					stored.child.refs.some(
						(ancestor) =>
							!port.validReferenceInTransaction(
								db,
								stored.child.source,
								ancestor,
							),
					)
				)
					return false;
				try {
					if (stored.child.source.origin === "workflow")
						return (
							source.origin === "workflow" &&
							stored.result.state === "completed" &&
							!!host.workflowSteps?.verify(db, stored.child, stored.result)
						);
					resolve(db, stored.child);
					const r = reference.parse(stored.result.ref);
					if (r.kind === "research" && r.reportDigest)
						return agents.validateExecutionReportInTransaction(
							db,
							r.dispatchId!,
							r.reportDigest,
						);
					if (r.kind === "bound")
						return bound(db, stored.child, r).state === stored.result.state;
					return (
						stored.result.state === "completed" ||
						stored.result.state === "failed"
					);
				} catch {
					return false;
				}
			} finally {
				checkingReferences.delete(ref.ref);
			}
		},
		readReferenceInTransaction(db, source, ref, start, limit) {
			if (!port.validReferenceInTransaction(db, source, ref))
				throw new Error("execution_reference_invalid");
			const body =
				ref.kind === "resource"
					? ref.preview
					: ref.owner === "conversation"
						? conversation.messageInTransaction(db, ref.id)!.message.text
						: ref.owner === "memory"
							? memory!.executionReferenceInTransaction(db, ref)!
							: JSON.stringify(
									agents.executions.resultReferenceInTransaction(
										db,
										source.conversationId,
										ref,
									)!.result,
								);
			return [...body].slice(start, start + Math.min(limit, 2000)).join("");
		},
	};
	return port;
}
