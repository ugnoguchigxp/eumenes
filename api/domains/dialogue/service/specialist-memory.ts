import type { Database } from "bun:sqlite";
import { z } from "zod";
import { JSON_LIMITS } from "../../../infrastructure/json-limits";
import { systemContext } from "../../../infrastructure/system-context";
import { promptTime } from "../../inference";
import type { RejectedDraft, Run } from "../contracts";
import {
	sessionEvents,
	sessionRunsBefore,
	type SessionEvent,
	type SessionRecord,
} from "../repository";
import type { ChatMessage, DialogueDeps } from "./context";
import { withheldIn } from "./memory-refs";
import type { AgentPolicy } from "./specialist-agent";
import { CollaborationError, issuesOf } from "./collaboration-error";

const REFERENCE = systemContext(
	"dialogue.contexts.specialist-turn.reference",
	{},
);

/** Earlier turns read for the session's course; older ones are not listed. */
const COURSE_TURNS = 200;
/** A turn cancelled at most this long before the next utterance was accepted was cut off by it. */
const SUPERSEDED_MS = 5000;
/** An older turn keeps this much of its utterance in the course. */
const COURSE_CHARS = 80;

const count = z.custom<number>((value) => typeof value === "number");
const courseEntry = z.object({
	utterance: z.string(),
	handedOver: z.string().optional(),
	steps: z
		.array(
			z.object({
				tool: z.string(),
				ok: z.boolean(),
				error: z.string().optional(),
				revision: count.optional(),
				size: z.record(z.string(), count).optional(),
			}),
		)
		.optional(),
	outcome: z.enum(["completed", "failed", "cancelled", "interrupted"]),
	error: z.string().optional(),
	reply: z.string().optional(),
});
type CourseEntry = z.infer<typeof courseEntry>;

const turnContextSchema = z.object({
	system: z.object({
		role: z.enum(["system", "user", "assistant"]),
		content: z.string(),
	}),
	utterance: z.string(),
	course: z.object({
		course: z.array(courseEntry),
		interrupted: z.string().nullish(),
		handedOver: z.string().nullish(),
	}),
	work: z.object({
		label: z.string(),
		dirty: z.boolean(),
		current: z.unknown().optional(),
		context: z.unknown().optional(),
		savedRef: z.string().nullish(),
	}),
	viewing: z
		.object({ toolchainId: z.string(), ref: z.string(), label: z.string() })
		.nullish(),
	time: z.object({ now: z.string(), timeZone: z.string() }),
	callsLeft: count,
	document: z
		.object({
			path: z.string(),
			revision: count,
			title: z.string(),
			outlined: z.boolean(),
			body: z.string(),
			rejected: z
				.object({
					title: z.string(),
					text: z.string(),
					issues: z.array(z.object({ path: z.string(), rule: z.string() })),
					fixes: z.array(z.string()),
					createdAt: z.string(),
				})
				.nullish(),
			inlineBytes: count,
		})
		.optional(),
});

/** What a forgotten message shows in the course: that it existed, not what it said. */
const FORGOTTEN = "（忘れた発言）";
const clip = (text: string, chars: number) =>
	text.length > chars ? `${text.slice(0, chars)}…` : text;

/**
 * The session's course (spec subagent-task-and-session-agents §8.2): every earlier turn of this session, failed
 * and cancelled ones too, with the operations it ran from the session record. The newest turns keep their
 * utterance and reply in full within a budget; older ones a short line. The run being answered is not in it.
 * `interrupted` is the utterance of the turn right before this one when this utterance cancelled it (within
 * `SUPERSEDED_MS`): it belongs to the current request.
 */
export function sessionCourse(
	deps: DialogueDeps,
	tx: Database,
	session: SessionRecord,
	run: Run,
	/** How many of the newest turns keep their utterance and reply in full, within how many bytes. */
	recent: Pick<AgentPolicy, "recentTurns" | "recentBytes">,
): {
	course: CourseEntry[];
	interrupted: string | null;
	handedOver: string | null;
} {
	const events = sessionEvents(tx, session.id);
	const byRun = new Map<string, SessionEvent[]>();
	for (const event of events)
		byRun.set(event.runId, [...(byRun.get(event.runId) ?? []), event]);
	// A message the memory forgot (or excludes while its forget is on its way) shows only that it existed (§4.6).
	const forgotten = (id: string) =>
		!!deps.memory?.isSourceRevokedInTransaction(tx, id) ||
		withheldIn(deps, tx, [id]).has(id);
	const text = (id: string | null) =>
		id
			? forgotten(id)
				? FORGOTTEN
				: (deps.conversation.messageInTransaction(tx, id)?.message.text ?? "")
			: "";
	// The request's copy came from the run's utterance: it goes with it.
	const forgottenHandover = (
		event: SessionEvent | undefined,
		inputMessageId: string,
	): SessionEvent | undefined =>
		event?.kind === "handover" && forgotten(inputMessageId)
			? { ...event, request: FORGOTTEN }
			: event;
	const runs = sessionRunsBefore(tx, session.id, run.id, COURSE_TURNS).filter(
		(entry) =>
			entry.status === "completed" ||
			entry.status === "failed" ||
			entry.status === "cancelled" ||
			entry.status === "interrupted",
	);
	const last = runs.at(-1);
	// Cut off by this utterance: cancelled without an answer right before this run was accepted. A turn the
	// user stopped earlier (no signal tells the two apart) is only in the course.
	const interrupted =
		last?.status === "cancelled" &&
		!last.answerMessageId &&
		Date.parse(run.createdAt) - Date.parse(last.updatedAt) <= SUPERSEDED_MS
			? text(last.inputMessageId) || null
			: null;
	const course: CourseEntry[] = [];
	let bytes = 0;
	// Newest first, so the budget keeps the latest turns in full.
	for (const [index, entry] of [...runs].reverse().entries()) {
		if (interrupted && entry === last) continue;
		const own = byRun.get(entry.id) ?? [];
		const handover = forgottenHandover(
			own.find((e) => e.kind === "handover"),
			entry.inputMessageId,
		);
		const steps = own.flatMap((e) =>
			e.kind === "tool"
				? [
						{
							tool: e.tool,
							ok: e.ok,
							...(e.error ? { error: e.error } : {}),
							...(e.revision !== undefined ? { revision: e.revision } : {}),
							...(e.size ? { size: e.size } : {}),
						},
					]
				: [],
		);
		// A host observation refers to an existing input; it is not another utterance by the user.
		const utterance =
			entry.sourceKind === "notice" ? "" : text(entry.inputMessageId);
		const reply = text(entry.answerMessageId);
		const size = Buffer.byteLength(utterance) + Buffer.byteLength(reply);
		const full =
			index < recent.recentTurns && bytes + size <= recent.recentBytes;
		if (full) bytes += size;
		course.unshift({
			utterance: full ? utterance : clip(utterance, COURSE_CHARS),
			...(handover?.kind === "handover" && handover.request !== utterance
				? {
						handedOver: full
							? handover.request
							: clip(handover.request, COURSE_CHARS),
					}
				: {}),
			...(steps.length ? { steps } : {}),
			outcome: entry.status as CourseEntry["outcome"],
			// A completed turn with an error ended with the host's failure notice: its code shows too.
			...(entry.error ? { error: entry.error } : {}),
			...(full && reply ? { reply } : {}),
		});
	}
	const current = forgottenHandover(
		byRun.get(run.id)?.find((e) => e.kind === "handover"),
		run.inputMessageId,
	);
	return {
		course,
		interrupted,
		handedOver: current?.kind === "handover" ? current.request : null,
	};
}

/**
 * The turn's messages (spec §6.1): the fixed system layer; the reference data in one enclosed user message
 * (the course, the current work, the session state); then the current request alone, as the user said it.
 * A turn cancelled by this utterance joins it, in order, as the user's own words.
 */
export function specialistTurnMessages(input: {
	system: ChatMessage;
	utterance: string;
	course: ReturnType<typeof sessionCourse>;
	work: {
		label: string;
		dirty: boolean;
		current: unknown;
		context?: unknown;
		savedRef: string | null;
	};
	viewing: { toolchainId: string; ref: string; label: string } | null;
	nowMs: number;
	/** Model calls this turn may make. */
	callsLeft: number;
	/**
	 * The work document, when the session has one: its canonical text (or outline) follows the reference data
	 * as its own block, so the agent copies exact text for `doc.edit` without a second JSON escaping.
	 */
	document?: {
		path: string;
		revision: number;
		title: string;
		outlined: boolean;
		body: string;
		rejected: RejectedDraft | null;
		inlineBytes: number;
	};
}): ChatMessage[] {
	const time = promptTime(input.nowMs);
	const checked = turnContextSchema.safeParse({ ...input, time });
	if (!checked.success)
		throw new CollaborationError(
			"turn_context_invalid",
			issuesOf(checked.error),
		);
	const { course, interrupted, handedOver } = input.course;
	const document = input.document;
	const rejected = document?.rejected;
	const reference = {
		...(handedOver && handedOver !== input.utterance
			? { handedOverRequest: handedOver }
			: {}),
		...(interrupted ? { joinsInterrupted: true } : {}),
		course,
		...(document
			? {
					document: {
						path: document.path,
						revision: document.revision,
						title: document.title,
						...(document.outlined ? { outlined: true } : {}),
						// The screen moved it since the last operation here (undo, redo, the user's own edit).
						...(document.revision !== lastRevision(course)
							? { changedOnScreen: true }
							: {}),
					},
				}
			: { currentWork: input.work.current }),
		// Beside the document: what the work's domain hands the specialist (the choices its document may name).
		...(document && input.work.context !== undefined
			? { workContext: input.work.context }
			: {}),
		// A whole draft that failed its check: what was wrong, and the draft itself when it is small.
		...(rejected
			? {
					rejectedDraft: {
						title: rejected.title,
						issues: rejected.issues,
						...(rejected.fixes.length ? { fixes: rejected.fixes } : {}),
						...(Buffer.byteLength(rejected.text) <= document.inlineBytes
							? { text: rejected.text }
							: {}),
						createdAt: rejected.createdAt,
					},
				}
			: {}),
		savedRef: input.work.savedRef,
		viewing: input.viewing,
		label: input.work.label,
		dirty: input.work.dirty,
		callsLeft: input.callsLeft,
		...time,
	};
	// Measured as sent: the host's values may hold `undefined`, which JSON drops, so the encoded text is the bound.
	const referenceJson = JSON.stringify(reference);
	if (Buffer.byteLength(referenceJson) > JSON_LIMITS.bytes)
		throw new CollaborationError("json_resource_limit");
	const block = document
		? `\nCURRENT_DOCUMENT path=${document.path} revision=${document.revision}${document.outlined ? " outline" : ""}\n<<<\n${fenced(document.body)}\n>>>`
		: "";
	return [
		input.system,
		{
			role: "user",
			content: `${REFERENCE}\nREFERENCE=${referenceJson}${block}`,
		},
		{
			role: "user",
			content: interrupted
				? `${interrupted}\n${input.utterance}`
				: input.utterance,
		},
	];
}

/** The work's revision after the last operation of the course that reported one (0 before any). */
function lastRevision(course: CourseEntry[]): number {
	for (const entry of [...course].reverse())
		for (const step of [...(entry.steps ?? [])].reverse())
			if (step.revision !== undefined) return step.revision;
	return 0;
}

/** A body line that is exactly the closing fence would end the block early: it gets a leading backslash. */
function fenced(body: string): string {
	return body.replace(/^(\\*)>>>$/gmu, "\\$1>>>");
}
