import { speechDetails, type TurnLog } from "./turn-log";
import { UTTERANCE_MAX_CHARS, type RunViewing } from "../../dialogue/contracts";
import { measureStage } from "../../../infrastructure/performance";
import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import {
	speechTransport,
	type AnswerAdoption,
	type AsrInference,
	type AsrStream,
	type VoiceTurnInference,
} from "../../inference";
import type { InputTiming, VoiceTurn } from "../contracts";
import { get, lastSequence, update } from "../repository";
import {
	previousInputId,
	readInput,
	saveInput,
	type PreparedInput,
} from "../repository/input";
import type { createVoiceResponder } from "./respond";
import { toErrorCode } from "../../../infrastructure/error-code";
import { getLogger, withLogContext } from "../../../infrastructure/logger";
const log = getLogger("voice-dialogue");

interface InputDeps {
	protectedInput?: () => boolean;
	summary: TurnLog;
	store: SqliteStore;
	asr: Omit<AsrInference, "transcribe">;
	turns: Pick<
		VoiceTurnInference,
		| "skipInTransaction"
		| "noteAnswerEndInTransaction"
		| "validInTransaction"
		| "snapshotFor"
	>;
	sessions: Map<string, number>;
	controllers: Map<string, AbortController>;
	respond: ReturnType<typeof createVoiceResponder>;
	assertOwner: (turn: VoiceTurn, screenId?: string) => void;
	confirmed: (turn: VoiceTurn, stream?: AbortSignal) => void;
	observeSpeechFailure?: (
		db: Database,
		failure: {
			runId: string;
			utteranceId: string;
			code: string;
			operation: "voice.speech";
		},
	) => void;
	clock: () => string;
}

async function transcribe(
	store: SqliteStore,
	asr: Omit<AsrInference, "transcribe">,
	turn: VoiceTurn,
	audio: Uint8Array | AsrStream,
	signal: AbortSignal,
) {
	const asrId = store.read((db) => asr.requestFor?.(db, turn.utteranceId));
	if (!asrId) throw new Error("permission_revoked");
	return withLogContext(
		{
			utteranceId: turn.utteranceId,
			debugComponents: [...speechDetails, "voice-dialogue"],
		},
		() =>
			measureStage(
				"voice-dialogue",
				"asr",
				() => {
					const receipt =
						audio instanceof Uint8Array
							? asr.executeRequest?.(asrId, audio, signal)
							: asr.executeAsrStream?.(asrId, audio, signal);
					if (!receipt) throw new Error("permission_revoked");
					return receipt;
				},
				{ utteranceId: turn.utteranceId },
			),
	);
}

/**
 * Makes this turn the session's pending input: the previous uncommitted input (if any)
 * followed by what was heard. Without either, the turn ends as empty.
 */
function stage(
	{
		turns,
		clock,
		protectedInput,
		readText,
	}: Pick<InputDeps, "turns" | "clock" | "protectedInput"> & {
		readText: (turn: VoiceTurn) => string | null;
	},
	db: Database,
	turn: VoiceTurn,
	current: VoiceTurn,
	heard: { text: string; requestId: string; asrAdoption?: AnswerAdoption },
) {
	const previousId = previousInputId(
		db,
		turn.sessionId,
		turn.generation,
		turn.sequence,
	);
	const previous = previousId ? get(db, previousId) : null;
	const previousPrepared = previousId ? readInput(db, previousId) : null;
	const addition = heard.text.trim();
	if (!addition && !previous) {
		if (
			!update(db, turn.utteranceId, current.revision, "completed", clock(), {
				text: "",
				asrAdoption: heard.asrAdoption,
			})
		)
			throw new Error("voice_input_stale");
		turns.skipInTransaction?.(db, turn.utteranceId, "llm");
		turns.skipInTransaction?.(db, turn.utteranceId, "tts");
		return { status: "completed" as const };
	}
	// An empty transcript after a pause carries the pending input forward instead of stranding it
	// behind a later sequence. (A failed segment cannot: its own ASR was never accepted.)
	const prepared: PreparedInput = {
		utteranceId: turn.utteranceId,
		sources: [...(previousPrepared?.sources ?? []), turn.utteranceId],
		asrRequests: [...(previousPrepared?.asrRequests ?? []), heard.requestId],
	};
	const before = previous && readText(previous);
	if (previous && !before) throw new Error("voice_input_stale");
	const text = [before, addition].filter(Boolean).join("\n");
	// A merged input is still an utterance the dialogue accepts.
	if (prepared.sources.length > 32 || text.length > UTTERANCE_MAX_CHARS)
		throw new Error("voice_input_capacity");
	if (previous) {
		if (!update(db, previous.utteranceId, previous.revision, "merged", clock()))
			throw new Error("voice_input_stale");
		turns.skipInTransaction?.(db, previous.utteranceId, "llm");
		turns.skipInTransaction?.(db, previous.utteranceId, "tts");
	}
	saveInput(db, prepared);
	const protect = protectedInput?.() || previous?.text === null;
	if (
		!update(db, turn.utteranceId, current.revision, "input_ready", clock(), {
			...(protect ? {} : { text }),
			asrAdoption: heard.asrAdoption,
		})
	)
		throw new Error("voice_input_stale");
	return {
		status: previous ? "merged" : "input_ready",
		previousId: previous?.utteranceId,
		protectedText: protect ? text : undefined,
	};
}

/** Recognitions in one session are collected in order, even while earlier runs are answering. */
export function createInputCollector({
	protectedInput,
	summary,
	store,
	asr,
	turns,
	sessions,
	controllers,
	respond,
	assertOwner,
	confirmed,
	observeSpeechFailure,
	clock,
}: InputDeps) {
	const transcripts = new Map<
		string,
		{ text: string; timer: ReturnType<typeof setTimeout> }
	>();
	const readText = (turn: VoiceTurn) =>
		turn.text ?? transcripts.get(turn.utteranceId)?.text ?? null;
	function drop(id: string) {
		const entry = transcripts.get(id);
		if (entry) clearTimeout(entry.timer);
		transcripts.delete(id);
	}
	const tails = new Map<string, Promise<void>>();
	const pendingReceipts = new Map<string, Promise<VoiceTurn>>();
	const valid = (turn: VoiceTurn, signal: AbortSignal) => {
		signal.throwIfAborted();
		if (sessions.get(turn.sessionId) !== turn.generation)
			throw new Error("voice_input_stale");
	};
	async function collect(
		turn: VoiceTurn,
		audio: Uint8Array | AsrStream,
		controller: AbortController,
	) {
		try {
			valid(turn, controller.signal);
			const receipt = await transcribe(
				store,
				asr,
				turn,
				audio,
				controller.signal,
			);
			valid(turn, controller.signal);
			const { status, previousId } = await store
				.write((db) => {
					valid(turn, controller.signal);
					const current = get(db, turn.utteranceId);
					if (current?.status !== "recognizing")
						throw new Error("permission_revoked");
					const owned =
						asr.bindAnswerAuthorityInTransaction &&
						asr.prepareAnswerAdoptionInTransaction;
					const asrAdoption = owned?.(db, receipt.requestId, receipt);
					if (owned ? !asrAdoption : !asr.acceptInTransaction?.(db, receipt))
						throw new Error("permission_revoked");
					const staged = stage(
						{ turns, clock, protectedInput, readText },
						db,
						turn,
						current,
						{
							text: receipt.value as string,
							requestId: receipt.requestId,
							asrAdoption: asrAdoption ?? undefined,
						},
					);
					// The input event is emitted by the store's synchronous commit listeners.
					if (staged.protectedText !== undefined) {
						const timer = setTimeout(() => drop(turn.utteranceId), 30 * 60_000);
						timer.unref?.();
						transcripts.set(turn.utteranceId, {
							text: staged.protectedText,
							timer,
						});
					}
					return staged;
				})
				.catch((error) => {
					drop(turn.utteranceId);
					throw error;
				});
			if (previousId) drop(previousId);
			summary.prepared(turn.utteranceId, previousId);
			if (status === "completed") {
				summary.finish(turn.utteranceId, status, "empty_transcript");
				log.debug("voice.input_ignored", {
					utteranceId: turn.utteranceId,
					reason: "empty_transcript",
				});
			} else
				log.debug("voice.input_prepared", {
					utteranceId: turn.utteranceId,
					sessionId: turn.sessionId,
					generation: turn.generation,
					status,
				});
		} catch (error) {
			if (!controller.signal.aborted) {
				const reason = toErrorCode(error, "voice_failed");
				log.error("voice.input_preparation_failed", {
					utteranceId: turn.utteranceId,
					reason,
				});
				await store
					.write((db) => {
						const current = get(db, turn.utteranceId);
						if (current?.status !== "recognizing") return;
						const changed = update(
							db,
							turn.utteranceId,
							current.revision,
							"failed",
							clock(),
							{
								error: reason,
							},
						);
						turns.noteAnswerEndInTransaction?.(db, turn.utteranceId, "asr");
						return changed;
					})
					.then((changed) => {
						if (changed) summary.finish(turn.utteranceId, "failed", reason);
					})
					.catch(() => {});
			}
		} finally {
			if (controllers.get(turn.utteranceId) === controller)
				controllers.delete(turn.utteranceId);
			controller.abort();
		}
	}
	async function recordResponseFailure(
		id: string,
		controller: AbortController,
		error: unknown,
	) {
		if (controller.signal.aborted) return;
		const reason = toErrorCode(error, "voice_failed");
		const runId = store.read((db) => get(db, id)?.runId);
		log.error("voice.input_response_failed", {
			utteranceId: id,
			runId: runId ?? undefined,
			reason,
		});
		const changed = await store.write((db) => {
			const current = get(db, id);
			if (
				!current ||
				!update(db, id, current.revision, "failed", clock(), { error: reason })
			)
				return false;
			if (current.runId)
				observeSpeechFailure?.(db, {
					runId: current.runId,
					utteranceId: id,
					code: reason,
					operation: "voice.speech",
				});
			return true;
		});
		if (changed) summary.finish(id, "failed", reason);
	}
	return {
		accept(
			turn: VoiceTurn,
			audio: Uint8Array | AsrStream,
			controller: AbortController,
		) {
			const key = `${turn.sessionId}:${turn.generation}`;
			const tail = (tails.get(key) ?? Promise.resolve()).then(() =>
				collect(turn, audio, controller),
			);
			tails.set(key, tail);
			void tail.finally(() => {
				if (tails.get(key) === tail) tails.delete(key);
			});
		},
		drop,
		readText,
		clear() {
			for (const id of transcripts.keys()) drop(id);
		},
		async commit(
			id: string,
			revision: number,
			viewing?: RunViewing,
			screenId?: string,
			pcm = false,
			timing?: InputTiming,
			attachmentIds?: string[],
		) {
			const controller = new AbortController();
			const { turn, prepared, stream } = await store.write((db) => {
				const turn = get(db, id),
					prepared = readInput(db, id);
				if (!turn || !prepared) throw new Error("voice_input_not_ready");
				valid(turn, controller.signal);
				assertOwner(turn, screenId);
				// An exact duplicate commit is harmless, even if answering is already underway.
				if (turn.runId || turn.status === "responding")
					return { turn, prepared: null };
				if (
					turn.sequence !== lastSequence(db, turn.sessionId, turn.generation) ||
					turn.revision !== revision
				)
					throw new Error("voice_input_stale");
				const text = readText(turn);
				if (turn.status !== "input_ready" || !text)
					throw new Error("voice_input_not_ready");
				for (const requestId of prepared.asrRequests)
					if (!turns.validInTransaction?.(db, requestId))
						throw new Error("permission_revoked");
				if (!update(db, id, revision, "responding", clock()))
					throw new Error("voice_input_stale");
				// A WAV stays fetchable after adoption. Only live PCM needs its reader before synthesis.
				let stream = false;
				if (pcm && screenId) {
					const snapshot = turns.snapshotFor?.(db, id);
					stream = !snapshot || speechTransport(snapshot) !== "wav";
				}
				return {
					turn: {
						...get(db, id)!,
						text,
					},
					prepared,
					stream,
				};
			});
			if (!prepared) return pendingReceipts.get(id) ?? turn;
			drop(id);
			summary.committed(id, timing);
			confirmed(turn, stream ? controller.signal : undefined);
			controllers.set(id, controller);
			const release = () => {
				controller.abort();
				if (controllers.get(id) === controller) controllers.delete(id);
			};
			const receipt = withLogContext(
				{
					debugComponents: [...speechDetails, "dialogue"],
					utteranceId: id,
					sessionId: turn.sessionId,
					generation: turn.generation,
				},
				async () => {
					let response: Awaited<ReturnType<typeof respond>> = undefined;
					try {
						response = await respond(
							turn,
							turn.text,
							prepared.asrRequests,
							controller,
							viewing,
							attachmentIds,
						);
					} catch (error) {
						await recordResponseFailure(id, controller, error);
					} finally {
						if (!response) release();
					}
					void response?.completion
						.catch((error) => recordResponseFailure(id, controller, error))
						.finally(release)
						.catch(() => {});
					return store.read((db) => get(db, id)) ?? turn;
				},
			);
			pendingReceipts.set(id, receipt);
			try {
				return await receipt;
			} finally {
				pendingReceipts.delete(id);
			}
		},
	};
}
