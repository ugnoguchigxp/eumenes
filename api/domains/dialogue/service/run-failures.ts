import type { Database } from "bun:sqlite";
import { z } from "zod";
import { getLogger } from "../../../infrastructure/logger";
import { hash } from "../../capabilities";
import type { ConversationEvent } from "../../continuity";
import type { Run } from "../contracts";
import { diagnosticRef } from "../contracts/diagnostics";
import { byId, latestUserRunForSession, sessionById } from "../repository";
import type { DialogueDeps } from "./context";

const log = getLogger("dialogue");
const MEMORY_FAILURE_LIMIT = 32;
const SYNTHETIC_REF_START = 900_000_000;

type MemoryCapabilitiesFailure = {
	ref: string;
	conversationId: string;
	inputMessageId: string;
	sourceDigest: string;
	failure: RunFailure;
	at: string;
	runStatus: Run["status"];
	recoveredAt?: string;
	dedupeKey: string;
};

type MemoryCapabilitiesStore = {
	seq: number;
	items: MemoryCapabilitiesFailure[];
};

const memoryCapabilities = new WeakMap<DialogueDeps, MemoryCapabilitiesStore>();
function capabilitiesStore(deps: DialogueDeps): MemoryCapabilitiesStore {
	let entry = memoryCapabilities.get(deps);
	if (!entry) {
		entry = { seq: SYNTHETIC_REF_START, items: [] };
		memoryCapabilities.set(deps, entry);
	}
	return entry;
}

const code = z.string().regex(/^[a-z][a-z0-9_]{1,119}$/u);
const failure = z.strictObject({
	runId: z.uuid(),
	operation: z.enum([
		"markdown.capabilities",
		"markdown.archive",
		"doc.write",
		"doc.edit",
		"voice.speech",
	]),
	code,
	status: z.number().int().min(400).max(599).optional(),
	requestId: z.uuid().optional(),
	utteranceId: z.uuid().optional(),
});
export type RunFailure = z.infer<typeof failure>;
type Scope = { specialistSessionId: string; epoch: number };
const saved = z.object({
	action: z.literal("run_failure"),
	failure,
	sourceDigest: z.string().length(64),
	runStatus: z.enum([
		"queued",
		"running",
		"completed",
		"failed",
		"cancelled",
		"interrupted",
	]),
});
export type ObservedRunFailure = RunFailure & {
	ref: string;
	at: string;
	runStatus: Run["status"];
	recoveredAt?: string;
};

function currentMarkdownScope(
	deps: DialogueDeps,
	db: Database,
	run: Run,
	scope?: Scope,
) {
	if (!scope || run.specialistSessionId !== scope.specialistSessionId)
		return false;
	const session = sessionById(db, scope.specialistSessionId);
	return (
		session?.epoch === scope.epoch &&
		session.conversationId === run.conversationId &&
		session.state === "active" &&
		session.expiresAt > deps.clock() &&
		latestUserRunForSession(db, run.conversationId, session.id) === run.id
	);
}

function origin(deps: DialogueDeps, db: Database, run: Run) {
	if (deps.memory?.isSourceRevokedInTransaction(db, run.inputMessageId))
		return null;
	const message = deps.conversation.messageInTransaction(
		db,
		run.inputMessageId,
	)?.message;
	return message?.conversationId === run.conversationId &&
		message.role === "user" &&
		message.runId === run.id
		? message
		: null;
}

/** The last user turn of the specialist session that owns an archived draft. */
export function specialistRunForSave(
	deps: DialogueDeps,
	db: Database,
	sessionId: string,
) {
	const session = sessionById(db, sessionId);
	if (
		!session ||
		!["active", "suspended"].includes(session.state) ||
		session.expiresAt <= deps.clock()
	)
		return null;
	return latestUserRunForSession(db, session.conversationId, session.id);
}

/** Only a committed owner observation can issue a reference in this conversation. */
export function recordRunFailure(
	deps: DialogueDeps,
	db: Database,
	input: RunFailure,
	scope?: Scope,
) {
	const parsed = failure.safeParse(input);
	if (!parsed.success) return;
	const run = byId(db, input.runId);
	if (!run || (input.utteranceId && input.utteranceId !== run.utteranceId))
		return;
	if (
		input.operation === "markdown.capabilities" &&
		!currentMarkdownScope(deps, db, run, scope)
	)
		return;
	const source = origin(deps, db, run);
	if (!source) return;
	if (input.operation === "markdown.capabilities") {
		const mem = capabilitiesStore(deps);
		const lastRecovered = mem.items.findLast(
			(item) => item.failure.runId === run.id && item.recoveredAt,
		);
		const cycle = lastRecovered?.ref ?? "";
		const dedupeKey = `run-failure:${run.id}:${input.operation}:${input.code}:${input.status ?? ""}:${cycle}`;
		if (mem.items.some((item) => item.dedupeKey === dedupeKey)) return;
		mem.seq++;
		const ref = `e${mem.seq}`;
		mem.items.push({
			ref,
			conversationId: run.conversationId,
			inputMessageId: source.id,
			sourceDigest: hash(source.text),
			failure: parsed.data,
			at: deps.clock(),
			runStatus: run.status,
			dedupeKey,
		});
		if (mem.items.length > MEMORY_FAILURE_LIMIT)
			mem.items.splice(0, mem.items.length - MEMORY_FAILURE_LIMIT);
		log.warn("dialogue.markdown_capabilities_failed", {
			runId: run.id,
			reason: parsed.data.code,
			...(parsed.data.status ? { status: parsed.data.status } : {}),
		});
		return;
	}
	deps.continuity.events.appendInTransaction(db, {
		conversationId: run.conversationId,
		at: deps.clock(),
		type: "notice",
		by: "host",
		fields: {
			action: "run_failure",
			failure: parsed.data,
			sourceDigest: hash(source.text),
			runStatus: run.status,
		},
		messageIds: [source.id],
		dedupeKey: `run-failure:${run.id}:${input.operation}:${input.code}:${input.status ?? ""}:`,
	});
}

const recovery = z.object({
	action: z.literal("run_failure_recovered"),
	ref: diagnosticRef,
});
function recoveredRef(event: ConversationEvent) {
	if (
		event.forgotten ||
		event.by !== "host" ||
		event.type !== "notice" ||
		!event.text
	)
		return null;
	try {
		return recovery.safeParse(JSON.parse(event.text)).data?.ref ?? null;
	} catch {
		return null;
	}
}

export function recordMarkdownRecovery(
	deps: DialogueDeps,
	db: Database,
	id: string,
	scope: Scope,
) {
	const run = byId(db, id);
	if (
		!run ||
		!currentMarkdownScope(deps, db, run, scope) ||
		!origin(deps, db, run)
	)
		return;
	const mem = capabilitiesStore(deps);
	const item = mem.items.findLast(
		(entry) => entry.failure.runId === run.id && !entry.recoveredAt,
	);
	if (!item) return;
	item.recoveredAt = deps.clock();
	log.info("dialogue.markdown_capabilities_recovered", {
		runId: run.id,
	});
}

export function observedRunFailure(
	deps: DialogueDeps,
	db: Database,
	event: ConversationEvent | null,
): ObservedRunFailure | null {
	if (
		!event ||
		event.forgotten ||
		event.by !== "host" ||
		event.type !== "notice" ||
		!event.text
	)
		return null;
	try {
		const parsed = saved.safeParse(JSON.parse(event.text));
		if (!parsed.success) return null;
		const found = parsed.data.failure;
		const run = byId(db, found.runId);
		if (
			!run ||
			run.conversationId !== event.conversationId ||
			!event.messageIds.includes(run.inputMessageId)
		)
			return null;
		const source = origin(deps, db, run);
		return source && hash(source.text) === parsed.data.sourceDigest
			? {
					...found,
					ref: event.id,
					at: event.at,
					runStatus: parsed.data.runStatus,
				}
			: null;
	} catch {
		return null;
	}
}

function observedMemoryFailure(
	deps: DialogueDeps,
	db: Database,
	item: MemoryCapabilitiesFailure,
): ObservedRunFailure | null {
	const run = byId(db, item.failure.runId);
	if (
		!run ||
		run.conversationId !== item.conversationId ||
		run.inputMessageId !== item.inputMessageId
	)
		return null;
	const source = origin(deps, db, run);
	if (!source || hash(source.text) !== item.sourceDigest) return null;
	return {
		...item.failure,
		ref: item.ref,
		at: item.at,
		runStatus: item.runStatus,
	};
}

export function runFailureRef(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	ref: string,
) {
	if (!diagnosticRef.safeParse(ref).success) return null;
	const memItem = capabilitiesStore(deps).items.find(
		(item) => item.ref === ref && item.conversationId === conversationId,
	);
	if (memItem) return observedMemoryFailure(deps, db, memItem);
	return observedRunFailure(
		deps,
		db,
		deps.continuity.events.eventInTransaction(
			db,
			conversationId,
			Number(ref.slice(1)),
		),
	);
}

export function recentMemoryCapabilitiesFailures(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
): ObservedRunFailure[] {
	return capabilitiesStore(deps).items.flatMap((item) => {
		if (item.conversationId !== conversationId) return [];
		const observed = observedMemoryFailure(deps, db, item);
		return observed ? [observed] : [];
	});
}

export function runFailures(deps: DialogueDeps, db: Database, run: Run) {
	const events = deps.continuity.events.ofMessageInTransaction(
		db,
		run.inputMessageId,
	);
	const recovered = new Map(
		events.flatMap((event) => {
			const ref = recoveredRef(event);
			return ref ? [[ref, event.at] as const] : [];
		}),
	);
	const persisted = events.flatMap((event) => {
		const failure = observedRunFailure(deps, db, event);
		const recoveredAt = recovered.get(event.id);
		return failure?.runId === run.id
			? [{ ...failure, ...(recoveredAt ? { recoveredAt } : {}) }]
			: [];
	});
	const ephemeral = capabilitiesStore(deps).items.flatMap((item) => {
		if (item.failure.runId !== run.id) return [];
		const observed = observedMemoryFailure(deps, db, item);
		return observed
			? [
					{
						...observed,
						...(item.recoveredAt ? { recoveredAt: item.recoveredAt } : {}),
					},
				]
			: [];
	});
	return [...persisted, ...ephemeral]
		.sort((a, b) => a.at.localeCompare(b.at) || a.ref.localeCompare(b.ref))
		.slice(-6);
}

export const failureLabel: Record<RunFailure["operation"], string> = {
	"markdown.capabilities": "Markdown保存先の機能確認",
	"markdown.archive": "Markdown文書の保存",
	"doc.write": "共同編集の本文作成",
	"doc.edit": "共同編集の本文更新",
	"voice.speech": "音声の配信",
};
