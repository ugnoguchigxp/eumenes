import type { Database } from "bun:sqlite";
import { hash } from "../../capabilities";
import type { ExecutionReference } from "../../tool-runtime";
import {
	byId,
	sessionById,
	sessionEvents,
	type SessionRecord,
} from "../repository";
import type { DialogueDeps } from "./context";
import { specialistReviewConditions } from "./collaboration-state";
import { withAttachmentNotes } from "./attachment-context";
import { z } from "zod";
import { REFERENCE_TEXT_CHARS } from "./delegate-refs";

/** Preserve the actual messages and confirmed conditions behind the switch, as reference data. */
export function specialistHandoffContext(
	deps: DialogueDeps,
	db: Database,
	session: SessionRecord,
	enabled: boolean,
	currentRunId: string,
) {
	const handoffs = sessionEvents(db, session.id).filter(
		(event) => event.kind === "handover",
	);
	const initial =
		handoffs.findLast((event) => !!event.previousSessionId) ?? handoffs[0];
	const run = initial && byId(db, initial.runId);
	if (!run || (!enabled && !initial.previousSessionId)) return null;
	const previous = initial.previousSessionId
		? sessionById(db, initial.previousSessionId)
		: null;
	const recent = priorMessages(
		deps,
		db,
		session.conversationId,
		run.inputMessageId,
	);
	let remaining = 16_000;
	const messages = [];
	for (const { id, role, text, attachments } of [...recent].reverse()) {
		const line = {
			id,
			role,
			text: withAttachmentNotes(text, attachments).slice(0, 2500),
		};
		remaining -= Buffer.byteLength(JSON.stringify(line));
		if (remaining < 0) break;
		messages.unshift(line);
	}
	return {
		...(run.id === currentRunId ? { arrivedThisTurn: true } : {}),
		activeSpecialist: { id: session.toolchainId, title: session.title },
		recent: messages,
		conditions:
			previous?.conversationId === session.conversationId
				? specialistReviewConditions(deps, db, previous.id)
				: { state: "none" as const },
	};
}

function priorMessages(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	messageId: string,
) {
	return deps.conversation
		.turnsBeforeInTransaction(db, conversationId, messageId, 16)
		.filter(
			(message) => !deps.memory?.isSourceRevokedInTransaction(db, message.id),
		);
}

export function specialistHandoffReferences(db: Database, sessionId: string) {
	return sessionEvents(db, sessionId)
		.flatMap((event) =>
			event.kind === "handover" ? (event.references ?? []) : [],
		)
		.slice(-32);
}

/** Issue message references alongside the handoff transcript, using the same source checks as execution. */
export function specialistHandoffMaterials(
	deps: DialogueDeps,
	db: Database,
	sessionId: string,
): ExecutionReference[] {
	const issued = specialistHandoffReferences(db, sessionId);
	const session = sessionById(db, sessionId);
	const initial = sessionEvents(db, sessionId).find(
		(event) => event.kind === "handover",
	);
	const run = initial && byId(db, initial.runId);
	if (!session || !run) return issued;
	return [
		...issued,
		...priorMessages(deps, db, session.conversationId, run.inputMessageId)
			.filter((message) => message.role === "user" && !!message.text)
			.map((message) => ({
				ref: `message:${message.id}`,
				owner: "conversation",
				id: message.id,
				revision: "",
				digest: hash(message.text),
				label: message.text.slice(0, 160),
				kind: "message" as const,
				preview: message.text.slice(0, 2000),
			})),
	].slice(0, 32);
}

const materialInput = z.strictObject({ ref: z.string().min(1).max(160) });
export const materialReadTool = {
	id: "material.read",
	description: "引き継ぎで提示された資料の参照から本文を読む。",
	inputSchema: z.toJSONSchema(materialInput),
};

export async function readSpecialistMaterial(
	deps: DialogueDeps,
	scope: { conversationId: string; materials?: ExecutionReference[] },
	raw: unknown,
	assertCurrent: (db: Database) => void,
	signal: AbortSignal,
) {
	const parsed = materialInput.safeParse(raw);
	const ref =
		parsed.success &&
		scope.materials?.find((item) => item.ref === parsed.data.ref);
	if (!ref) throw new Error("material_ref_invalid");
	const check = (db: Database) => {
		signal.throwIfAborted();
		assertCurrent(db);
	};
	if (ref.kind === "message") {
		return deps.store.read((db) => {
			check(db);
			const message = deps.conversation.messageInTransaction(
				db,
				ref.id,
			)?.message;
			if (
				message?.conversationId !== scope.conversationId ||
				hash(message.text) !== ref.digest ||
				deps.memory?.isSourceRevokedInTransaction(db, ref.id)
			)
				throw new Error("material_source_changed");
			return { label: ref.label, text: message.text.slice(0, 8000) };
		});
	}
	if (ref.kind !== "resource" || !deps.resources || !deps.resourceLedger)
		throw new Error("material_ref_invalid");
	const resource = (db: Database) => {
		assertResource(db);
		return deps.resources!.registry.read(db, ref.ref, signal);
	};
	const assertResource = (db: Database) => {
		check(db);
		if (
			!deps.resourceLedger!.byUriInTransaction(
				db,
				scope.conversationId,
				ref.ref,
			)
		)
			throw new Error("material_source_changed");
	};
	const result = await deps.store.read(resource);
	deps.store.read(assertResource);
	const text = result.ok
		? [...result.text].slice(0, REFERENCE_TEXT_CHARS).join("")
		: null;
	if (text === null || hash(text) !== ref.digest)
		throw new Error("material_source_changed");
	return { label: ref.label, text };
}
