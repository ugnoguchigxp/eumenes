import { z } from "zod";
import { toErrorCode } from "../../../infrastructure/error-code";
import type { ExecutionResult } from "../../tool-runtime";
import { getLogger } from "../../../infrastructure/logger";
import type {
	WebNoteAttempt,
	WebNoteBriefing,
	WebNoteDepth,
	WebNoteTurn,
} from "../contracts";
import { active, rowOf, save, stateOf } from "../repository";
import { WEB_NOTE_RESOURCE, type Context } from "./context";
import { current, end, finish, forget } from "./lifecycle";
import {
	briefingText,
	splitVerdict,
	turnInstructions,
	type Section,
} from "./depth";
import { noteResult, parseNote, today, type Note } from "./note";
import policy from "./policy.json";

/** The queue kind of a run. */
export const WEB_NOTE_JOB = "web-note.run";
const payload = z.strictObject({ id: z.uuid() });
type Payload = z.infer<typeof payload>;
type Prepared = {
	id: string;
	jobId: string;
	instructions: string;
	request: string;
	inspection?: { commit?: string };
	briefing?: WebNoteBriefing;
	/** The run's own deadline (the queue ends the turn there): a second turn ends before it. */
	deadline: number;
	discoveryCost?: number;
	retainSourceEvidence: boolean;
};
type Done =
	{ note: Note; depth: WebNoteDepth } | { inspection: ExecutionResult };

const log = getLogger("web-note");
/**
 * How long before the run's own deadline a turn of ours ends: a second turn that ran into the queue's deadline would
 * end the whole run (and lose the first note), and the settlement after it must still be inside the deadline.
 */
const DEADLINE_MARGIN_MS = 10_000;
/** The Codex turn's own output, checked before it is read as a note. */
type TurnText = Awaited<ReturnType<WebNoteTurn>>;

async function inspect(ctx: Context, input: Prepared, signal: AbortSignal) {
	const source = ctx.inspectSource;
	if (!source) throw new Error("inspect_source_unavailable");
	const started = ctx.now();
	const record = (
		status: WebNoteAttempt["status"],
		reason: string | null,
		usage: WebNoteAttempt["usage"],
	) =>
		ctx
			.record?.({
				subject: `inspect-source:${input.id}`,
				model: null,
				started,
				ended: ctx.now(),
				status,
				reason,
				usage,
			})
			.catch(() => {});
	try {
		const candidate =
			input.inspection?.commit ?? (await source.resolveCommit(signal));
		const commit = await ctx.store.write((db) => {
			signal.throwIfAborted();
			const row = current(ctx, db, input.id);
			const state = stateOf(row);
			if (row.job_id !== input.jobId || !state.inspection)
				throw new Error("inspect_source_stale");
			if (state.inspection.commit) return state.inspection.commit;
			state.inspection.commit = candidate;
			save(db, row, state, ctx.now());
			return candidate;
		});
		const { result, usage } = await source.inspect({
			commit,
			prompt: `${input.instructions}\n\n依頼:\n${input.request}`,
			signal,
		});
		await record(
			result.status === "failed" ? "failed" : "succeeded",
			result.code ?? null,
			usage,
		);
		if (input.retainSourceEvidence) return { inspection: result };
		const { report: _sourceEvidence, ...conversationResult } = result;
		return { inspection: conversationResult };
	} catch (error) {
		const candidate = toErrorCode(error, "");
		const code = candidate.startsWith("inspect_source_")
			? candidate
			: "inspect_source_turn_failed";
		await record("failed", code, null);
		throw new Error(code);
	}
}

/** A turn failure as a stable code; provider and process text never reaches a record. */
function turnCode(error: unknown): string {
	const coded = toErrorCode(error, "");
	if (coded.startsWith("web_note_")) return coded;
	if (
		error instanceof Error &&
		"code" in error &&
		(error.code === "ENOENT" || error.code === "EACCES")
	)
		return "web_note_codex_unavailable";
	const message = error instanceof Error ? error.message : "";
	if (/^Codex Exec exited with (code|signal)/.test(message))
		return /\b(401|403)\b|log ?in|unauthor|not signed in|sign in/i.test(message)
			? "web_note_codex_not_logged_in"
			: "web_note_codex_exit";
	return "web_note_turn_failed";
}

/** The code a turn that did not end ends with: the queue's own reason when it aborted (deadline, cancel, shutdown). */
function abortCode(error: unknown, signal: AbortSignal): string {
	if (!signal.aborted) return turnCode(error);
	const reason = signal.reason instanceof Error ? signal.reason.message : "";
	return reason === "deadline_exceeded"
		? "web_note_deadline_exceeded"
		: reason === "cancelled" || reason === ""
			? "web_note_cancelled"
			: `web_note_${reason}`;
}

/** A turn's text that is no note: too long or empty (the code), else null. */
function unusable(turn: TurnText): string | null {
	if (Buffer.byteLength(turn.text) > policy.outputMaxBytes)
		return "web_note_output_limit";
	if (!turn.text.trim()) return "web_note_empty_output";
	return null;
}

/**
 * One research: the first turn (`low`) looks it up and ends with the researcher's verdict; on "要" a second turn
 * (`high`) looks at what was left within the normal limit, and on "詳しく" — only when the user's words came with the
 * request — a thorough one within the longer limit. A second turn that does not end in time or fails leaves the first
 * turn's note as the result; only the queue's own abort (deadline, cancel, shutdown) ends the run.
 */
async function research(
	ctx: Context,
	input: Prepared,
	signal: AbortSignal,
): Promise<Done> {
	const maxCost = input.discoveryCost;
	const turnOf: WebNoteTurn | undefined =
		maxCost === undefined
			? ctx.turn
			: async (call) => {
					call.signal.throwIfAborted();
					if (!ctx.publicResearch) throw Error("web_note_discovery_denied");
					ctx.store.readSnapshot((db) => current(ctx, db, input.id));
					return ctx.publicResearch.turn({
						...call,
						maxCost,
						deadline: input.deadline,
						idempotencyKey: input.id,
					});
				};
	if (!turnOf) throw new Error("web_note_codex_unavailable");
	// The research model is fixed, whatever LLM the conversation is set to (user, 2026-11-11).
	const model = policy.model;
	const began = ctx.now();
	const instructions = (section: Section) =>
		turnInstructions(input.instructions, section)?.replaceAll(
			"{{today}}",
			today(began),
		) ?? null;
	const material = briefingText(input.briefing);
	const turn = async (
		subject: string,
		reasoning: "low" | "high",
		prompt: string,
		limitMs: number,
	): Promise<TurnText> => {
		const started = ctx.now();
		const attempt = (
			status: WebNoteAttempt["status"],
			reason: string | null,
			usage: WebNoteAttempt["usage"],
		) =>
			ctx
				.record?.({
					subject,
					model,
					started,
					ended: ctx.now(),
					status,
					reason,
					usage,
				})
				.catch(() => {});
		// The turn's own limit: the queue's deadline still ends it first when that comes sooner.
		const limit = new AbortController();
		const timer = setTimeout(
			() => limit.abort(new Error("deadline_exceeded")),
			Math.max(0, limitMs),
		);
		const turnSignal = AbortSignal.any([signal, limit.signal]);
		let out: TurnText;
		try {
			out = await turnOf({
				model,
				reasoning,
				webSearch: policy.webSearch as "live",
				prompt,
				signal: turnSignal,
			});
			turnSignal.throwIfAborted();
		} catch (error) {
			const code = abortCode(error, turnSignal);
			await attempt("failed", code, null);
			throw new Error(code);
		} finally {
			clearTimeout(timer);
		}
		const bad = unusable(out);
		await attempt(bad ? "failed" : "succeeded", bad, out.usage);
		if (bad) throw new Error(bad);
		return out;
	};
	const first = await turn(
		`web-note:${input.id}`,
		policy.reasoning.first as "low",
		`${instructions("first") ?? input.instructions.replaceAll("{{today}}", today(began))}\n\n依頼:\n${input.request}${material}`,
		policy.limitMs.normal,
	);
	const firstEnded = ctx.now();
	const { note: firstNote, verdict } = splitVerdict(first.text);
	const done = (text: string, depth: WebNoteDepth): Done => {
		if (depth.depth !== "not_needed")
			log.info("web_note.deepen", {
				runId: input.id,
				kind: depth.depth,
				outcome: depth.outcome ?? "none",
				durationMs: firstEnded - began,
				totalMs: ctx.now() - began,
			});
		return { note: parseNote(text), depth };
	};
	// "詳しく" is the user's to ask for: without their words it is one more turn within the normal limit.
	const depth =
		verdict.depth === "thorough" && !input.briefing?.userWords
			? "deepen"
			: verdict.depth;
	if (input.discoveryCost !== undefined)
		return done(firstNote, { depth: "not_needed" });
	if (depth === "not_needed") return done(firstNote, { depth });
	const reason = verdict.reason ? { reason: verdict.reason } : {};
	const section = depth === "thorough" ? "thorough" : "deepen";
	const text = instructions(section);
	if (!text) return done(firstNote, { depth: "not_needed" });
	const remaining = Math.min(
		began +
			(depth === "thorough" ? policy.limitMs.thorough : policy.limitMs.normal) -
			firstEnded,
		input.deadline - DEADLINE_MARGIN_MS - firstEnded,
	);
	if (remaining < policy.deepenMinRemainingMs)
		return done(firstNote, { depth, outcome: "no_time", ...reason });
	try {
		const second = await turn(
			`web-note:${input.id}:deepen`,
			policy.reasoning.deepen as "high",
			[
				`${text}\n\n依頼:\n${input.request}${material}`,
				...(verdict.reason ? [`調べる論点:\n${verdict.reason}`] : []),
				`前のメモ:\n${firstNote}`,
			].join("\n\n"),
			remaining,
		);
		return done(splitVerdict(second.text).note, {
			depth,
			outcome: "done",
			...reason,
		});
	} catch (error) {
		// Cancelled, lost or shut down: the run ends as the queue says, not with the first note.
		if (signal.aborted) throw error;
		const code = error instanceof Error ? error.message : "";
		return done(firstNote, {
			depth,
			outcome: code === "web_note_deadline_exceeded" ? "timed_out" : "failed",
			...reason,
		});
	}
}

/** The queue handler of a run: one or two Codex turns, answered with a note, settled into the task. */
export function registerJobs(ctx: Context) {
	ctx.queue.registerHandler<Payload, Prepared, Done>({
		kind: WEB_NOTE_JOB,
		payloadVersions: [1],
		schema: payload,
		recovery: "replay_safe",
		resourceKey: WEB_NOTE_RESOURCE,
		prepareInTransaction(db, claim) {
			const row = rowOf(db, claim.payload.id);
			if (!row?.data_json || !active(row) || row.job_id !== claim.jobId)
				return { status: "stale", reason: "web_note_run_stale" };
			if (row.deadline <= ctx.now()) {
				row.job_id = null;
				end(ctx, db, row, "failed", "web_note_deadline_exceeded");
				return { status: "stale", reason: "web_note_deadline_exceeded" };
			}
			try {
				current(ctx, db, row.id);
			} catch {
				forget(ctx, db, row.id);
				return { status: "stale", reason: "web_note_source_invalid" };
			}
			const state = stateOf(row);
			// A worker lost after dispatch is ambiguous. A queue replay is
			// never permission for a second external search.
			if (state.source.origin === "discovery" && row.state === "deciding") {
				row.job_id = null;
				end(ctx, db, row, "interrupted", "web_note_dispatch_unknown");
				return { status: "stale", reason: "web_note_dispatch_unknown" };
			}
			row.state = "deciding";
			save(db, row, state, ctx.now());
			return {
				status: "ready",
				input: {
					id: row.id,
					jobId: claim.jobId,
					instructions: state.instructions,
					request: state.request,
					...(state.source.origin === "discovery"
						? { discoveryCost: state.source.maxCost }
						: {}),
					inspection: state.inspection,
					...(state.briefing ? { briefing: state.briefing } : {}),
					deadline: row.deadline,
					retainSourceEvidence: state.source.origin === "supervised",
				},
			};
		},
		async execute(input, { signal }) {
			if (input.inspection) return inspect(ctx, input, signal);
			return research(ctx, input, signal);
		},
		classify: () => "fail",
		settleInTransaction(db, claim, _input, outcome) {
			const row = rowOf(db, claim.payload.id);
			if (!row?.data_json || !active(row) || row.job_id !== claim.jobId)
				return "stale";
			row.job_id = null;
			try {
				current(ctx, db, row.id);
			} catch (error) {
				if (
					error instanceof Error &&
					error.message === "web_note_deadline_exceeded"
				) {
					end(ctx, db, row, "failed", error.message);
					return "applied";
				}
				forget(ctx, db, row.id);
				return "stale";
			}
			if (outcome.type === "success") {
				if ("note" in outcome.result)
					row.data_json = JSON.stringify({
						...stateOf(row),
						depth: outcome.result.depth,
					});
				const result =
					"inspection" in outcome.result
						? outcome.result.inspection
						: noteResult(outcome.result.note, ctx.now());
				finish(ctx, db, row, result.status, result);
			} else if (outcome.type === "interrupted")
				end(ctx, db, row, "interrupted", outcome.errorCode);
			else
				end(
					ctx,
					db,
					row,
					"failed",
					outcome.type === "failed" || outcome.type === "retry"
						? outcome.errorCode
						: "web_note_deadline_exceeded",
				);
			return "applied";
		},
		cancelInTransaction() {
			/* The owner changes authority before it requests the queue's cancellation. */
		},
	});
}
