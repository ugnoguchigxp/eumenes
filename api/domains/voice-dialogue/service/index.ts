import { createTurnPcm } from "./turn-pcm";
import { linkVoiceRun, pauseLegacy } from "./exclusive";
import { createSpeechSynthesis } from "./synthesis";
import { createVoiceIntake } from "./intake";
import { createVoiceResponder } from "./respond";
import { createInputCollector } from "./input";
import type { Speech } from "./speech-state";
import { createTurnLog, speechDetails, type TurnLog } from "./turn-log";
import { getLogger, withLogContext } from "../../../infrastructure/logger";
import { toErrorCode } from "../../../infrastructure/error-code";
const log = getLogger("voice-dialogue");
import { cancelHeard } from "./playback";
import { createReplaySpeech, replaySentences } from "./replay-playback";
import { createSpeechClaims } from "./speech-claims";
import { connectAnnouncementDelivery } from "./announcement-delivery";
import { createRunSpeech } from "./run-speech";

import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { DialogueService } from "../../dialogue";
import type {
	AsrInference,
	TtsInference,
	VoiceTurnInference,
	SpeechOverride,
} from "../../inference";
import type { VoiceTurn } from "../contracts";
import {
	activeIds,
	activeRunIds,
	get,
	interrupt,
	update,
	foregroundInTransaction,
} from "../repository";
import { createVoiceTurnOutput } from "./turn-output";

function audibleRun(run: ReturnType<DialogueService["get"]>) {
	return (
		!!run &&
		(["running", "completed"].includes(run.status) ||
			(run.status === "queued" && !!run.announcement))
	);
}

/** Advances the turn under its current revision and the inference authority it still needs. */
function advanceVoiceTurn(
	summary: TurnLog,
	store: SqliteStore,
	turns: Pick<
		VoiceTurnInference,
		"requestFor" | "validInTransaction" | "noteAnswerEndInTransaction"
	>,
	clock: () => string,
) {
	return async (
		id: string,
		status: VoiceTurn["status"],
		patch: { error?: string } = {},
		reason?: string,
	) => {
		const result = await store.write((db) => {
			const current = get(db, id);
			if (
				status !== "failed" &&
				status !== "cancelled" &&
				turns.validInTransaction
			) {
				const parents = [
					turns.requestFor?.(db, id, "asr"),
					current?.runId ? turns.requestFor?.(db, current.runId, "llm") : null,
				];
				if (parents.some((ref) => ref && !turns.validInTransaction?.(db, ref)))
					throw new Error("permission_revoked");
			}
			const moved = current
				? update(db, id, current.revision, status, clock(), patch)
				: false;
			if (moved && ["cancelled", "failed", "interrupted"].includes(status))
				turns.noteAnswerEndInTransaction?.(db, id, "asr");
			return moved;
		});
		if (result) {
			log.debug("voice.transition", { utteranceId: id, status });
			summary.finish(id, status, reason ?? patch.error);
		} else log.debug("voice.transition_skipped", { utteranceId: id, status });
		return result;
	};
}

const LIVE_STATUSES = ["responding", "synthesizing", "ready"];
const AUDIO_STALE_MS = 600_000;
const PLAYBACK_IDLE_TIMEOUT_MS = 90_000;
const PLAYBACK_MAX_TIMEOUT_MS = 600_000;
const MAX_AUDIO = 8;

function createPlaybackWatchdog(
	onTimeout: (id: string) => void,
	options?: { idleMs?: number; maxMs?: number },
) {
	const idleMs = options?.idleMs ?? PLAYBACK_IDLE_TIMEOUT_MS;
	const maxMs = options?.maxMs ?? PLAYBACK_MAX_TIMEOUT_MS;
	const timers = new Map<
		string,
		{ idle: ReturnType<typeof setTimeout>; max: ReturnType<typeof setTimeout> }
	>();
	const clear = (id: string) => {
		const entry = timers.get(id);
		if (!entry) return;
		clearTimeout(entry.idle);
		clearTimeout(entry.max);
		timers.delete(id);
	};
	const fire = (id: string) => {
		clear(id);
		onTimeout(id);
	};
	return {
		arm(id: string) {
			clear(id);
			const idle = setTimeout(() => fire(id), idleMs);
			const max = setTimeout(() => fire(id), maxMs);
			idle.unref?.();
			max.unref?.();
			timers.set(id, { idle, max });
		},
		touch(id: string) {
			const entry = timers.get(id);
			if (!entry) return;
			clearTimeout(entry.idle);
			entry.idle = setTimeout(() => fire(id), idleMs);
			entry.idle.unref?.();
		},
		clear,
		clearAll() {
			for (const id of timers.keys()) clear(id);
		},
	};
}
/** Frees one audio slot: a finished entry first, then a stale waiting one; else refuses. */
function makeRoomForSpeech(
	store: SqliteStore,
	dialogue: DialogueService,
	clock: () => string,
	audio: Map<string, Speech>,
	controllers: Map<string, AbortController>,
	summary: TurnLog,
	onEvict?: (id: string) => void,
) {
	if (audio.size < MAX_AUDIO) return;
	const nowMs = Date.parse(clock());
	let finished: string | undefined;
	let stale: string | undefined;
	for (const [key, entry] of audio) {
		const turn = store.read((db) => get(db, key));
		if (!turn || !LIVE_STATUSES.includes(turn.status)) {
			finished = key;
			break;
		}
		if (!stale && nowMs - entry.createdAtMs >= AUDIO_STALE_MS) stale = key;
	}
	if (finished) {
		audio.delete(finished);
		return;
	}
	if (!stale) throw new Error("voice_audio_capacity");
	const victim = stale;
	onEvict?.(victim);
	audio.delete(victim);
	void store
		.write((db) => {
			const turn = get(db, victim);
			if (turn)
				return update(db, victim, turn.revision, "failed", clock(), {
					error: "audio_evicted",
				});
		})
		.then((changed) => {
			if (changed) {
				log.error("voice.audio_evicted", {
					utteranceId: victim,
					reason: "audio_evicted",
				});
				summary.finish(victim, "failed", "audio_evicted");
			}
			const runId = store.read((db) => get(db, victim))?.runId;
			if (runId) return dialogue.stopReply(runId);
		})
		.catch((error) =>
			log.warn(
				"voice.evict_failed",
				{ reason: toErrorCode(error, "evict_failed") },
				error,
			),
		);
	controllers.get(victim)?.abort();
}

export function createVoiceDialogue(
	store: SqliteStore,
	dialogue: DialogueService,
	{
		asr,
		tts,
		turns,
	}: {
		asr: Omit<AsrInference, "transcribe">;
		tts: TtsInference;
		turns: VoiceTurnInference;
	},
	clock: () => string = () => new Date().toISOString(),
	externalActive: () => boolean = () => false,
	protectedInput?: () => boolean,
	watchdogOptions?: { idleMs?: number; maxMs?: number },
) {
	const summary = createTurnLog();
	const watchdog = createPlaybackWatchdog(
		(id) => void cancel(id, "speech_timeout").catch(() => {}),
		watchdogOptions,
	);
	const sessions = new Map<string, number>();
	const owners = new Map<string, { screenId: string; committed?: string }>();
	const closing = new AbortController();
	const controllers = new Map<string, AbortController>();

	const audio = new Map<string, Speech>();
	const disconnectAnnouncementDelivery = connectAnnouncementDelivery(
		store,
		dialogue,
		turns,
		audio,
	);
	const warming = new Map<string, AbortController>();
	const sessionUsed = new Map<string, number>();
	const SESSION_IDLE_MS = 1_800_000;
	function canSpeak(id: string, runId: string, signal: AbortSignal) {
		if (signal.aborted) return false;
		const turn = store.read((db) => get(db, id));
		const run = dialogue.get(runId);
		if (
			!turn ||
			!["responding", "synthesizing", "ready"].includes(turn.status) ||
			!audibleRun(run)
		)
			return false;
		const refs = store.read((db) => ({
			asr: turns.requestFor?.(db, id, "asr"),
			llm: turns.requestFor?.(db, runId, "llm"),
		}));
		return !!(
			(!refs.asr || turns.validRequest?.(refs.asr)) &&
			(!refs.llm ||
				(turns.liveRequest?.(refs.llm) ?? turns.validRequest?.(refs.llm)))
		);
	}
	function touchSession(sessionId: string) {
		const now = Date.parse(clock());
		sessionUsed.set(sessionId, now);
		for (const [id, usedAt] of sessionUsed) {
			if (id === sessionId || now - usedAt < SESSION_IDLE_MS) continue;
			const generation = sessions.get(id);
			if (
				generation !== undefined &&
				store.read((db) => activeIds(db, id, generation)).length
			)
				continue;
			sessions.delete(id);
			owners.delete(id);
			sessionUsed.delete(id);
			warming.get(id)?.abort();
			warming.delete(id);
		}
	}
	const turnPcm = createTurnPcm(async (id) => {
		const turn = store.read((db) => get(db, id));
		if (!turn || !LIVE_STATUSES.includes(turn.status)) return;
		// Replacing the screen's subscription can close the previous PCM stream before its cancel POST.
		const next = owners.get(turn.sessionId)?.committed;
		await cancel(id, next && next !== id ? "interrupted" : "disconnected");
	});
	const createSpeech = createSpeechSynthesis({
		summary,
		stream: turnPcm.stream,
		store,
		dialogue,
		tts,
		audio,
		clock,
		canSpeak,
		makeRoomForSpeech: () =>
			makeRoomForSpeech(
				store,
				dialogue,
				clock,
				audio,
				controllers,
				summary,
				watchdog.clear,
			),
	});
	const advance = advanceVoiceTurn(summary, store, turns, clock);
	const input = createInputCollector({
		protectedInput,
		summary,
		store,
		asr,
		turns,
		sessions,
		controllers,
		assertOwner(turn, screenId) {
			if (owners.get(turn.sessionId)?.screenId !== screenId)
				throw new Error("not_playback_screen");
		},
		confirmed(turn, stream) {
			if (stream) turnPcm.expectReader(turn.utteranceId, stream);
			const owner = owners.get(turn.sessionId);
			if (owner && sessions.get(turn.sessionId) === turn.generation)
				owner.committed = turn.utteranceId;
		},
		observeSpeechFailure: dialogue.recordRunFailureInTransaction,
		respond: createVoiceResponder({
			summary,
			store,
			dialogue,
			turns,
			advance,
			createSpeech,
			audio,
			linkRunInTransaction: (db, id, runId, text) =>
				linkVoiceRun(db, id, runId, sessions, clock(), text),
			clock,
			onReady: watchdog.arm,
		}),
		clock,
	});
	const speechClaims = createSpeechClaims({ store, dialogue, turns });
	const runSpeech = createRunSpeech({
		store,
		tts,
		dialogue,
		turns,
		clock,
		externalActive,
		claim: speechClaims.claimStream,
	});
	const output = createVoiceTurnOutput({
		summary,
		turnPcm,
		store,
		dialogue,
		turns,
		audio,
		clock,
		owners,
		sessions,
		externalActive,
		closing: closing.signal,
		onPlayed: (id, done) => (done ? watchdog.clear(id) : watchdog.touch(id)),
	});
	function readTurn(id: string) {
		const turn = output.get(id);
		return turn?.status === "input_ready" && turn.text === null
			? { ...turn, text: input.readText(turn) }
			: turn;
	}
	async function cancel(
		id: string,
		reason?:
			"interrupted" | "playback_failed" | "disconnected" | "speech_timeout",
	) {
		watchdog.clear(id);
		const advanceCancelled = () =>
			advance(id, "cancelled", { error: "cancel_requested" }, reason);
		if (!(await cancelHeard(store, dialogue, audio, id, advanceCancelled)))
			return null;
		const latest = store.read((db) => get(db, id)); // After the cancel: an earlier queued run link shows.
		input.drop(id);
		controllers.get(id)?.abort();
		audio.get(id)?.wake();
		await turns.cancelSubject?.(id);
		audio.delete(id);
		if (latest?.runId) {
			const runId = latest.runId;
			await withLogContext({ debugComponents: ["dialogue"] }, () =>
				dialogue.stopReply(runId),
			);
		}
		return output.get(id);
	}
	return {
		available: () => !externalActive(),
		/** Claims an automatic speech or notice for this screen; throws the refusal code. */
		claimSpeech: speechClaims.claim,
		openRunSpeech: runSpeech.open,
		runSpeechPlayed: runSpeech.played,
		pauseAll() {
			runSpeech.close();
			return pauseLegacy(sessions, this.stop, controllers, warming, audio);
		},
		commit: input.commit,
		replaySentences,
		/** Synthesizes one clause on demand; it is not tied to any voice turn. */
		async replayAudio(text: string, signal: AbortSignal) {
			if (externalActive()) throw new Error("live_legacy_voice_disabled");
			if (!text.trim() || text.length > 400)
				throw new Error("replay_text_invalid");
			return tts.speak(text, signal);
		},
		replaySpeech: createReplaySpeech({ store, dialogue, tts, externalActive }),
		/** Synthesizes a fixed sample with unsaved voice settings. */
		async sampleAudio(override: SpeechOverride, signal: AbortSignal) {
			if (externalActive()) throw new Error("live_legacy_voice_disabled");
			return tts.speak(
				"こんにちは。これは音声のサンプルです。",
				signal,
				override,
			);
		},
		async recover() {
			// Stale turns are interrupted first, then their runs/jobs are cancelled so
			// a restarted backend never answers a voice turn nobody is listening to.
			const runIds = store.read((db) => activeRunIds(db));
			await store.write((db) => interrupt(db, clock()));
			for (const runId of runIds) await dialogue.stopReply(runId);
		},
		start(sessionId: string, generation: number, screenId?: string) {
			if (externalActive()) throw new Error("live_legacy_voice_disabled");
			const previous = sessions.get(sessionId) ?? 0;
			if (generation <= previous) throw new Error("stale_voice_generation");
			if (previous && owners.get(sessionId)?.screenId !== screenId)
				throw new Error("not_playback_screen");
			if (previous) {
				const obsolete = store.read((db) =>
					activeIds(db, sessionId, previous).filter(
						(id) => get(db, id)?.status === "recognizing",
					),
				);
				for (const id of obsolete) void cancel(id).catch(() => {});
			}
			if (screenId) owners.set(sessionId, { screenId });
			sessions.set(sessionId, generation);
			touchSession(sessionId);
			log.debug("voice.session_started", { sessionId, generation });
			warming.get(sessionId)?.abort();
			const warm = new AbortController();
			warming.set(sessionId, warm);
			void withLogContext({ debugComponents: speechDetails }, () =>
				turns.prepareVoice?.(warm.signal),
			)
				?.catch(() => {})
				.finally(() => {
					if (warming.get(sessionId) === warm) warming.delete(sessionId);
				});
			return { sessionId, generation };
		},
		...createVoiceIntake({
			summary,
			store,
			asr,
			turns,
			sessions,
			touchSession,
			clock,
			owners,
			controllers,
			externalActive,
			dispatch: input.accept,
			readTurn,
		}),
		foregroundInTransaction,
		...output,
		get: readTurn,
		cancel,
		async stop(sessionId: string, generation: number) {
			if (sessions.get(sessionId) !== generation) return;
			log.debug("voice.session_stopping", { sessionId, generation });
			sessions.delete(sessionId);
			sessionUsed.delete(sessionId);
			warming.get(sessionId)?.abort();
			const ids = store.read((db) => activeIds(db, sessionId, generation));
			await Promise.all(ids.map((id) => this.cancel(id)));
			if (!sessions.has(sessionId)) owners.delete(sessionId);
			log.debug("voice.session_stopped", {
				sessionId,
				generation,
				count: ids.length,
			});
		},
		async close() {
			input.clear();
			closing.abort();
			runSpeech.close();
			disconnectAnnouncementDelivery?.();
			watchdog.clearAll();
			for (const c of controllers.values()) c.abort();
			controllers.clear();
			for (const c of warming.values()) c.abort();
			warming.clear();
			for (const a of audio.values()) a.wake();
			sessions.clear();
			owners.clear();
			sessionUsed.clear();
			audio.clear();
			summary.close();
		},
	};
}
export type VoiceDialogueService = ReturnType<typeof createVoiceDialogue>;
