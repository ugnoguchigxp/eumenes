import { getLogger } from "../../../infrastructure/logger";
import {
	editedPath,
	type HookPayload,
	LAST_MESSAGE_CHARS,
	waitsForPerson,
} from "./hooks";
import type { Ledger } from "./ledger";
import { addFile, projectRelative, sameTurn } from "./requests";
import {
	checkTranscriptInterrupt,
	initialTranscriptOffset,
	resolveAllowedTranscriptRoot,
	validateTranscriptPath,
} from "./transcript-interrupt";
import type { Inflight, Runtime, Session } from "./types";

const log = getLogger("terminals");

/**
 * What one Claude Code hook of a run means. Requests are tied to turns by `prompt_id` (the
 * `UserPromptSubmit`, tool uses, notifications and `Stop` of one turn share it), never to
 * "whatever is current", so a late or repeated hook of an earlier turn changes nothing.
 * Throws when a final state could not be saved; the hook is then answered with 503.
 */
function captureSessionTranscriptPath(
	session: Session,
	payload: HookPayload,
	allowedRoot: string,
) {
	if (!payload.transcript_path) return;
	const valid = validateTranscriptPath(payload.transcript_path, allowedRoot);
	if (!valid) return;
	if (session.transcriptPath !== valid) {
		session.transcriptPath = valid;
		session.transcriptOffset = initialTranscriptOffset(valid, allowedRoot);
	}
}

async function handleManualPrompt(
	rt: Runtime,
	ledger: Ledger,
	session: Session,
	payload: HookPayload,
	promptId: string,
	allowedRoot: string,
	supersededAttemptId?: string,
) {
	if (session.owner !== "direct") return;
	let nextSuperseded = supersededAttemptId ?? session.lastInterruptedAttemptId;

	const prevManual = session.manualFlight;
	if (prevManual?.promptId === promptId) return;
	if (prevManual) {
		let interrupted = false;
		if (session.transcriptPath && session.hookSessionId) {
			const res = checkTranscriptInterrupt(
				session,
				allowedRoot,
				prevManual.promptId,
			);
			session.transcriptOffset = res.nextOffset;
			interrupted = res.interrupted;
		}
		nextSuperseded ??= prevManual.supersededAttemptId;
		await ledger.recordEvent({
			id: `superseded:${session.id}:${session.run}:${prevManual.promptId}`,
			conversationId: session.conversationId ?? null,
			terminalSessionId: session.id,
			terminalRun: session.run,
			kind: "stopped",
			source: "manual",
			attemptId: prevManual.supersededAttemptId ?? null,
			promptId: prevManual.promptId,
			reason: interrupted ? "interrupted_by_person" : "superseded_by_manual",
			files: prevManual.files,
		});
	}

	const hadPriorActivity =
		nextSuperseded !== undefined || prevManual !== undefined;
	const summary = (payload.prompt ?? "").slice(0, LAST_MESSAGE_CHARS);
	const nextManual = {
		id: crypto.randomUUID(),
		promptId,
		prompt: summary,
		files: [],
		startedAt: rt.nowIso(),
		...(nextSuperseded ? { supersededAttemptId: nextSuperseded } : {}),
	};
	const kind = hadPriorActivity ? "steered" : "started";
	await ledger.recordEvent({
		id: `hook:${session.id}:${session.run}:${promptId}:${kind}`,
		conversationId: session.conversationId ?? null,
		terminalSessionId: session.id,
		terminalRun: session.run,
		kind,
		source: "manual",
		attemptId: nextSuperseded ?? null,
		promptId,
		...(hadPriorActivity ? { reason: "manual_correction" } : {}),
		summary,
	});
	session.manualFlight = nextManual;
	session.lastInterruptedAttemptId = undefined;
}

async function handleStopHook(
	rt: Runtime,
	ledger: Ledger,
	session: Session,
	payload: HookPayload,
	waitForMatch: (session: Session, flight: Inflight) => void,
) {
	const flight = session.inflight;
	const manual = session.manualFlight;
	const currentPrompt =
		flight?.phase === "started" ? flight.promptId : manual?.promptId;
	if (currentPrompt && payload.prompt_id !== currentPrompt) return;
	session.activity = "idle";
	session.lastUsedAtMs = rt.now();
	rt.changed();
	try {
		if (
			flight?.phase === "started" &&
			payload.prompt_id !== undefined &&
			payload.prompt_id === flight.promptId
		) {
			await ledger.finalize(
				flight.id,
				{
					state: "completed",
					report: payload.last_assistant_message ?? "",
				},
				session,
			);
		} else if (
			session.owner === "direct" &&
			manual &&
			payload.prompt_id !== undefined &&
			payload.prompt_id === manual.promptId
		) {
			await ledger.recordEvent({
				id: `hook:${session.id}:${session.run}:${manual.promptId}:completed`,
				conversationId: session.conversationId ?? null,
				terminalSessionId: session.id,
				terminalRun: session.run,
				kind: "completed",
				source: "manual",
				attemptId: manual.supersededAttemptId ?? null,
				promptId: manual.promptId,
				files: manual.files,
				summary: payload.last_assistant_message ?? "",
			});
			if (session.manualFlight === manual) {
				session.manualFlight = undefined;
			}
		}
	} finally {
		if (flight && flight.phase !== "started" && session.inflight === flight)
			waitForMatch(session, flight);
		rt.kick();
	}
}

export function createHookEvents(
	rt: Runtime,
	ledger: Ledger,
	trackingLost: (session: Session) => void,
) {
	const allowedRoot = resolveAllowedTranscriptRoot(rt.options);
	const matchTimers = new WeakMap<Inflight, ReturnType<typeof setTimeout>>();
	function waitForMatch(session: Session, flight: Inflight) {
		if (matchTimers.has(flight)) return;
		const timer = setTimeout(() => {
			matchTimers.delete(flight);
			if (
				rt.closing ||
				session.inflight !== flight ||
				flight.phase === "started"
			)
				return;
			if (session.manualFlight && session.activity !== "idle") return;
			void ledger
				.finalize(
					flight.id,
					{ state: "unknown", reason: "tracking_lost" },
					session,
				)
				.catch(() =>
					log.warn("terminals.finish_save_failed", { attemptId: flight.id }),
				);
		}, rt.options.trackingMs ?? 10_000);
		timer.unref();
		matchTimers.set(flight, timer);
	}

	/** The request this hook belongs to: by prompt_id, or the started one when the hook has none. */
	function boundTo(
		session: Session,
		payload: HookPayload,
	): Inflight | undefined {
		const flight = session.inflight;
		if (!flight || flight.phase !== "started") return undefined;
		return payload.prompt_id === undefined ||
			payload.prompt_id === flight.promptId
			? flight
			: undefined;
	}

	async function onPrompt(session: Session, payload: HookPayload) {
		session.activity = "working";
		rt.changed();
		captureSessionTranscriptPath(session, payload, allowedRoot);
		const flight = session.inflight;
		const promptId = payload.prompt_id;
		if (!promptId) {
			if (flight) trackingLost(session);
			return;
		}
		session.promptChecked = true;

		if (
			flight &&
			flight.phase !== "started" &&
			payload.prompt !== undefined &&
			sameTurn(payload.prompt, flight.prompt)
		) {
			clearTimeout(matchTimers.get(flight));
			matchTimers.delete(flight);
			flight.phase = "started";
			flight.promptId = promptId;
			session.manualFlight = undefined;
			session.lastInterruptedAttemptId = undefined;
			try {
				await ledger.markStarted(flight.id, promptId);
			} catch {
				// The final state is written from any open state, so this one is not needed.
				log.warn("terminals.start_save_failed", { attemptId: flight.id });
			}
			return;
		}

		let supersededAttemptId: string | undefined;
		if (flight?.phase === "started") {
			if (flight.promptId === promptId) return;
			let interrupted = false;
			if (
				session.owner === "direct" &&
				session.transcriptPath &&
				session.hookSessionId
			) {
				const res = checkTranscriptInterrupt(
					session,
					allowedRoot,
					flight.promptId,
				);
				session.transcriptOffset = res.nextOffset;
				interrupted = res.interrupted;
			}
			supersededAttemptId = flight.id;
			await ledger.finalize(
				flight.id,
				{
					state: "interrupted",
					reason: interrupted
						? "interrupted_by_person"
						: "superseded_by_manual",
				},
				session,
			);
		}

		await handleManualPrompt(
			rt,
			ledger,
			session,
			payload,
			promptId,
			allowedRoot,
			supersededAttemptId,
		);
	}

	/**
	 * `/clear` (or any new conversation in the same PTY) changes Claude's session id. The request
	 * that was handed over belonged to the old conversation and will get no Stop: it is
	 * interrupted. The new id is followed for activity only; requests keep their claudeSessionId.
	 */
	async function onNewConversation(session: Session, payload: HookPayload) {
		const flight = session.inflight;
		const prevManual = session.manualFlight;
		session.manualFlight = undefined;
		session.lastInterruptedAttemptId = undefined;
		log.info("terminals.conversation_changed", {
			sessionId: session.id,
			source: payload.source ?? "unknown",
		});
		if (payload.session_id) session.hookSessionId = payload.session_id;
		session.transcriptPath = undefined;
		session.transcriptOffset = undefined;
		captureSessionTranscriptPath(session, payload, allowedRoot);
		session.sessionStarted = true;
		session.activity = "idle";
		clearTimeout(session.trackingTimer);
		rt.changed();
		try {
			if (flight)
				await ledger.finalize(flight.id, { state: "interrupted" }, session);
			else if (prevManual && session.owner === "direct") {
				await ledger.recordEvent({
					id: `clear-manual:${session.id}:${session.run}:${prevManual.promptId}`,
					conversationId: session.conversationId ?? null,
					terminalSessionId: session.id,
					terminalRun: session.run,
					kind: "stopped",
					source: "manual",
					attemptId: prevManual.supersededAttemptId ?? null,
					promptId: prevManual.promptId,
					reason: "session_ended",
					files: prevManual.files,
				});
			}
		} finally {
			rt.kick();
		}
	}

	return async function apply(session: Session, payload: HookPayload) {
		await ledger.retryUnsaved();
		// Only after the run reported once: before that, a foreign id is a stale file or a copy.
		if (
			payload.hook_event_name === "SessionStart" &&
			session.sessionStarted &&
			payload.session_id !== undefined &&
			(payload.source === "clear" ||
				payload.session_id !== session.hookSessionId)
		) {
			session.lastHookAtMs = rt.now();
			return onNewConversation(session, payload);
		}
		// A hook of another conversation (a stale file, a copy) does not belong to this run.
		if (payload.session_id !== session.hookSessionId) return;
		session.lastHookAtMs = rt.now();
		switch (payload.hook_event_name) {
			case "SessionStart":
				captureSessionTranscriptPath(session, payload, allowedRoot);
				session.sessionStarted = true;
				clearTimeout(session.trackingTimer);
				rt.changed();
				rt.kick();
				return;
			case "UserPromptSubmit":
				return onPrompt(session, payload);
			case "PostToolUse": {
				// Work goes on after the person answered a permission question.
				if (session.activity === "waiting") {
					session.activity = "working";
					rt.changed();
				}
				const flight = boundTo(session, payload);
				const path = editedPath(payload);
				const relative =
					path && session.cwd ? projectRelative(session.cwd, path) : undefined;
				if (flight && relative) {
					addFile(flight.files, relative);
				} else if (
					!flight &&
					session.manualFlight &&
					relative &&
					(payload.prompt_id === undefined ||
						payload.prompt_id === session.manualFlight.promptId)
				) {
					addFile(session.manualFlight.files, relative);
				}
				return;
			}
			case "Notification": {
				if (!waitsForPerson(payload)) return;
				session.activity = "waiting";
				rt.changed();
				const flight = boundTo(session, payload);
				if (flight && !flight.waitNotified) {
					flight.waitNotified = true;
					try {
						await ledger.notifyWaiting(flight);
					} catch {
						flight.waitNotified = false;
						log.warn("terminals.waiting_save_failed", { attemptId: flight.id });
					}
				} else if (
					!flight &&
					session.owner === "direct" &&
					session.manualFlight &&
					(payload.prompt_id === undefined ||
						payload.prompt_id === session.manualFlight.promptId)
				) {
					await ledger.recordEvent({
						id: `hook:${session.id}:${session.run}:${session.manualFlight.promptId}:waiting`,
						conversationId: session.conversationId ?? null,
						terminalSessionId: session.id,
						terminalRun: session.run,
						kind: "waiting",
						source: "manual",
						attemptId: session.manualFlight.supersededAttemptId ?? null,
						promptId: session.manualFlight.promptId,
					});
				}
				return;
			}
			case "Stop":
				return handleStopHook(rt, ledger, session, payload, waitForMatch);
		}
	};
}

/** Polls newly appended JSONL transcript chunks of live direct sessions for Esc interrupts. */
export function createTranscriptInterruptPoller(rt: Runtime, ledger: Ledger) {
	const allowedRoot = resolveAllowedTranscriptRoot(rt.options);
	const inProgress = new WeakSet<Session>();

	return async function pollTranscriptInterrupt(
		session: Session,
	): Promise<boolean> {
		if (
			session.owner !== "direct" ||
			session.status !== "running" ||
			!session.transcriptPath ||
			!session.hookSessionId
		)
			return false;
		const hasActiveTurn =
			session.activity === "working" ||
			session.inflight?.phase === "started" ||
			session.manualFlight !== undefined;
		if (!hasActiveTurn) return false;
		if (inProgress.has(session)) return false;
		inProgress.add(session);
		try {
			const expectedPromptId =
				session.inflight?.phase === "started"
					? session.inflight.promptId
					: session.manualFlight?.promptId;
			const res = checkTranscriptInterrupt(
				session,
				allowedRoot,
				expectedPromptId,
			);
			session.transcriptOffset = res.nextOffset;
			if (!res.interrupted) return false;
			session.activity = "idle";
			session.lastUsedAtMs = rt.now();
			const flight = session.inflight;
			if (flight && flight.phase === "started") {
				session.lastInterruptedAttemptId = flight.id;
				await ledger.finalize(
					flight.id,
					{ state: "interrupted", reason: "interrupted_by_person" },
					session,
				);
			} else if (session.manualFlight) {
				const mf = session.manualFlight;
				await ledger.recordEvent({
					id: `interrupt:${session.id}:${session.run}:${mf.promptId}`,
					conversationId: session.conversationId ?? null,
					terminalSessionId: session.id,
					terminalRun: session.run,
					kind: "stopped",
					source: "manual",
					attemptId: mf.supersededAttemptId ?? null,
					promptId: mf.promptId,
					reason: "interrupted_by_person",
					files: mf.files,
				});
				if (session.manualFlight === mf) {
					session.manualFlight = undefined;
				}
				if (mf.supersededAttemptId) {
					session.lastInterruptedAttemptId = mf.supersededAttemptId;
				}
			} else if (rt.options.store) {
				await ledger.recordEvent({
					id: `interrupt:${session.id}:${session.run}:${res.nextOffset}`,
					conversationId: session.conversationId ?? null,
					terminalSessionId: session.id,
					terminalRun: session.run,
					kind: "stopped",
					source: "manual",
					attemptId: session.lastInterruptedAttemptId ?? null,
					reason: "interrupted_by_person",
				});
			}
			rt.changed();
			rt.kick();
			return true;
		} catch (error) {
			log.warn("terminals.transcript_poll_failed", {
				sessionId: session.id,
				reason: error instanceof Error ? error.message : "error",
			});
			return false;
		} finally {
			inProgress.delete(session);
		}
	};
}
