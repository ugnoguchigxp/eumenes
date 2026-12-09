import { inputEvents } from "./input-events";
import { linkVoiceRun, pauseLegacy } from "./exclusive";
import { createSpeechSynthesis } from "./synthesis";
import { createVoiceIntake } from "./intake";
import { createVoiceResponder } from "./respond";
import { createInputCollector } from "./input";
import type { Speech } from "./speech-state";
import { getLogger } from "../../../infrastructure/logger";
import { toErrorCode } from "../../../infrastructure/error-code";
const log = getLogger("voice-dialogue");
import { cancelHeard } from "./playback";
import { createReplaySpeech, replaySentences } from "./replay-playback";
import { createSpeechClaims } from "./speech-claims";
import { connectAnnouncementDelivery } from "./announcement-delivery";
import { createRunSpeech } from "./run-speech";

import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { DialogueService } from "../../dialogue";
import type { InferencePort, SpeechOverride } from "../../inference";
import type { VoiceTurn } from "../contracts";
import { activeIds, activeRunIds, get, interrupt, update } from "../repository";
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
	store: SqliteStore,
	larm: InferencePort,
	clock: () => string,
) {
	return async (
		id: string,
		status: VoiceTurn["status"],
		patch: { error?: string } = {},
	) => {
		const result = await store.write((db) => {
			const current = get(db, id);
			if (
				status !== "failed" &&
				status !== "cancelled" &&
				larm.validInTransaction
			) {
				const parents = [
					larm.requestFor?.(db, id, "asr"),
					current?.runId ? larm.requestFor?.(db, current.runId, "llm") : null,
				];
				if (parents.some((ref) => ref && !larm.validInTransaction?.(db, ref)))
					throw new Error("permission_revoked");
			}
			const moved = current
				? update(db, id, current.revision, status, clock(), patch)
				: false;
			if (moved && ["cancelled", "failed", "interrupted"].includes(status))
				larm.noteAnswerEndInTransaction?.(db, id, "asr");
			return moved;
		});
		if (result) log.debug("voice.transition", { utteranceId: id, status });
		else log.debug("voice.transition_skipped", { utteranceId: id, status });
		return result;
	};
}

export function createVoiceDialogue(
	store: SqliteStore,
	dialogue: DialogueService,
	larm: InferencePort,
	clock: () => string = () => new Date().toISOString(),
	externalActive: () => boolean = () => false,
) {
	const sessions = new Map<string, number>();
	const owners = new Map<string, { screenId: string; committed?: string }>();
	const closing = new AbortController();
	const controllers = new Map<string, AbortController>();

	const audio = new Map<string, Speech>();
	const disconnectAnnouncementDelivery = connectAnnouncementDelivery(
		store,
		dialogue,
		larm,
		audio,
	);
	const warming = new Map<string, AbortController>();
	const sessionUsed = new Map<string, number>();
	const MAX_AUDIO = 8;
	const AUDIO_STALE_MS = 600_000;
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
			asr: larm.requestFor?.(db, id, "asr"),
			llm: larm.requestFor?.(db, runId, "llm"),
		}));
		return !!(
			(!refs.asr || larm.validRequest?.(refs.asr)) &&
			(!refs.llm ||
				(larm.liveRequest?.(refs.llm) ?? larm.validRequest?.(refs.llm)))
		);
	}
	const LIVE_STATUSES = ["responding", "synthesizing", "ready"];
	/** Frees one audio slot: a finished entry first, then a stale waiting one; else refuses. */
	function makeRoomForSpeech() {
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
		audio.delete(victim);
		void store
			.write((db) => {
				const turn = get(db, victim);
				if (turn)
					update(db, victim, turn.revision, "failed", clock(), {
						error: "audio_evicted",
					});
			})
			.then(() => {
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
	const createSpeech = createSpeechSynthesis({
		store,
		dialogue,
		larm,
		audio,
		clock,
		canSpeak,
		makeRoomForSpeech,
	});
	const advance = advanceVoiceTurn(store, larm, clock);
	const input = createInputCollector({
		store,
		larm,
		sessions,
		controllers,
		assertOwner(turn, screenId) {
			if (owners.get(turn.sessionId)?.screenId !== screenId)
				throw new Error("not_playback_screen");
		},
		confirmed(turn) {
			const owner = owners.get(turn.sessionId);
			if (owner && sessions.get(turn.sessionId) === turn.generation)
				owner.committed = turn.utteranceId;
		},
		observeSpeechFailure: dialogue.recordRunFailureInTransaction,
		respond: createVoiceResponder({
			store,
			dialogue,
			larm,
			advance,
			createSpeech,
			audio,
			linkRunInTransaction: (db, id, runId) =>
				linkVoiceRun(db, id, runId, sessions, clock()),
			clock,
		}),
		clock,
	});
	const speechClaims = createSpeechClaims({ store, dialogue, larm });
	const runSpeech = createRunSpeech({
		store,
		dialogue,
		larm,
		clock,
		externalActive,
		claim: speechClaims.claimStream,
	});
	const output = createVoiceTurnOutput({
		store,
		dialogue,
		larm,
		audio,
		clock,
		owners,
		sessions,
		externalActive,
		closing: closing.signal,
	});
	const speechStarts = new Set<() => void>();
	return {
		available: () => !externalActive(),
		onSpeechStart(listener: () => void) {
			speechStarts.add(listener);
			return () => {
				speechStarts.delete(listener);
			};
		},
		speechStarted(sessionId: string, generation: number, screenId?: string) {
			if (sessions.get(sessionId) !== generation)
				throw new Error("voice_session_inactive");
			if (owners.get(sessionId)?.screenId !== screenId)
				throw new Error("not_playback_screen");
			for (const listener of speechStarts) listener();
		},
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
			return larm.speak(text, signal);
		},
		replaySpeech: createReplaySpeech({ store, dialogue, larm, externalActive }),
		/** Synthesizes a fixed sample with unsaved voice settings. */
		async sampleAudio(override: SpeechOverride, signal: AbortSignal) {
			if (externalActive()) throw new Error("live_legacy_voice_disabled");
			return larm.speak(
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
			if (screenId) owners.set(sessionId, { screenId });
			sessions.set(sessionId, generation);
			touchSession(sessionId);
			log.info("voice.session_started", { sessionId, generation });
			warming.get(sessionId)?.abort();
			const warm = new AbortController();
			warming.set(sessionId, warm);
			void larm
				.prepareVoice?.(warm.signal)
				.catch(() => {})
				.finally(() => {
					if (warming.get(sessionId) === warm) warming.delete(sessionId);
				});
			return { sessionId, generation };
		},
		...createVoiceIntake({
			store,
			larm,
			sessions,
			touchSession,
			clock,
			dispatch: (turn, wav) => {
				const controller = new AbortController();
				controllers.set(turn.utteranceId, controller);
				input.accept(turn, wav, controller);
			},
		}),

		inputEvents: (id: string, signal: AbortSignal) =>
			inputEvents(store, id, signal),
		...output,
		async cancel(id: string) {
			const cancel = () =>
				advance(id, "cancelled", { error: "cancel_requested" });
			if (!(await cancelHeard(store, dialogue, audio, id, cancel))) return null;
			const latest = store.read((db) => get(db, id)); // After the cancel: an earlier queued run link shows.
			controllers.get(id)?.abort();
			audio.get(id)?.wake();
			await larm.cancelSubject?.(id);
			audio.delete(id);
			if (latest?.runId) await dialogue.stopReply(latest.runId);
			return this.get(id);
		},
		async stop(sessionId: string, generation: number) {
			if (sessions.get(sessionId) !== generation) return;
			log.info("voice.session_stopping", { sessionId, generation });
			sessions.delete(sessionId);
			sessionUsed.delete(sessionId);
			warming.get(sessionId)?.abort();
			const ids = store.read((db) => activeIds(db, sessionId, generation));
			await Promise.all(ids.map((id) => this.cancel(id)));
			if (!sessions.has(sessionId)) owners.delete(sessionId);
			log.info("voice.session_stopped", {
				sessionId,
				generation,
				count: ids.length,
			});
		},
		async close() {
			closing.abort();
			runSpeech.close();
			disconnectAnnouncementDelivery?.();
			for (const c of controllers.values()) c.abort();
			controllers.clear();
			for (const c of warming.values()) c.abort();
			warming.clear();
			for (const a of audio.values()) a.wake();
			sessions.clear();
			owners.clear();
			sessionUsed.clear();
			audio.clear();
		},
	};
}
export type VoiceDialogueService = ReturnType<typeof createVoiceDialogue>;
