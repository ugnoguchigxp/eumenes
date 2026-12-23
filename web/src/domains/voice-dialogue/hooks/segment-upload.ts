import type { VoiceTurn } from "../../../../../api/domains/voice-dialogue/contracts";
import type { QueryClient } from "@tanstack/react-query";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { ApiError } from "../../../../../client/transport";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import type { VoiceIssue } from "./index";
import { queryRoots } from "../../../queryKeys";
import { type CreateAudio } from "../../audio";
import { createInputLedger } from "./input-timing";
import { createVoiceMachine } from "./machine";
import { createStreamCapture } from "./stream-capture";
import {
	sameVoiceInput,
	type InputSession,
	type RecognitionCandidate,
} from "./input-session";
type Setter<T> = Dispatch<SetStateAction<T>>;
type Ref<T> = MutableRefObject<T>;
type Replacement = { id: string; previous: string | null } | null;
/** Serial uploads preserve the accepting session's token, retry and cancellation rules. */
export function createSegmentUploader(deps: {
	client: VoiceDialogueClient;
	screenId?: string;
	inputSession: InputSession;
	onInputDisconnect: () => void;
	setPreview: Setter<VoiceTurn | undefined>;
	cache: QueryClient;
	machine: ReturnType<typeof createVoiceMachine>;
	candidate: Ref<RecognitionCandidate | null>;
	upload: Ref<{ token: number; tail: Promise<void> } | null>;
	inputs: Ref<ReturnType<typeof createInputLedger>>;
	replacement: Ref<Replacement>;
	setInputVersion: Setter<number>;
	setRecognitionId: Setter<string | null>;
	submitted: (id: string) => void;
	setTurnId: Setter<string | null>;
	setError: Setter<VoiceIssue | null>;
	closeInactiveSession: () => Promise<void>;
	suspendInput: () => void;
	cancelPlayback: () => void;
	live: () => boolean;
	inputLive: () => boolean;
	sessionToken: number;
}) {
	const {
		client,
		cache,
		machine,
		candidate,
		upload,
		inputs,
		replacement,
		setInputVersion,
		setRecognitionId,
		submitted,
		setTurnId,
		setError,
		closeInactiveSession,
		suspendInput,
		cancelPlayback,
		live,
		inputLive,
		sessionToken,
	} = deps;
	// Admission is ordered even if a gated recording consumed a sequence before it was discarded.
	let admitted = 0;
	function begin() {
		const id = crypto.randomUUID();
		const uploads = upload.current!;
		const previous = uploads.tail;
		const active = machine.get().session!;
		const stream =
			typeof client.voiceOpenCapture === "function"
				? createStreamCapture(
						client,
						async () => {
							await previous;
							if (!live() || machine.get().session?.failed) return null;
							return {
								sessionId: active.id,
								generation: active.generation,
								screenId: deps.screenId,
								utteranceId: id,
								sequence: admitted + 1,
							};
						},
						(value) => {
							if (live() && candidate.current?.id === id)
								deps.setPreview(value);
						},
						() => {
							if (live()) deps.onInputDisconnect();
						},
					)
				: undefined;
		if (stream)
			uploads.tail = stream.admitted().then((reserved) => {
				if (reserved) admitted++;
			});
		candidate.current = { id, stream };
		deps.setPreview(undefined);
		deps.inputSession.begin(id);
		setError(null);
		setInputVersion((v) => v + 1);
		setRecognitionId(id);
	}
	function discard() {
		const pending = candidate.current;
		if (!pending) return;
		const uploads = upload.current;
		if (pending.stream && uploads) {
			const cancelled = pending.stream.discard();
			uploads.tail = Promise.all([uploads.tail, cancelled]).then(() => {});
		}
		candidate.current = null;
		deps.setPreview(undefined);
		setRecognitionId(deps.inputSession.discardCapture());
		setInputVersion((v) => v + 1);
	}
	const submit: Parameters<CreateAudio>[2] = (wav, timing) => {
		const active = machine.get().session;
		if (!inputLive() || !active || active.failed) return;
		if (candidate.current?.stream && deps.inputSession.reason() === "edited")
			return discard();
		const pauseAfterUpload = active.pending >= 2;
		const pending = candidate.current;
		candidate.current = null;
		setInputVersion((v) => v + 1);
		const id = pending?.id ?? crypto.randomUUID();
		setRecognitionId(id);
		submitted(id);
		machine.dispatch({
			type: "segment_accepted",
			utteranceId: id,
			preserveCurrent: true,
		});
		const uploads = upload.current;
		if (!uploads) return;
		uploads.tail = uploads.tail
			.then(async () => {
				if (!live() || machine.get().session?.failed) return;
				let accepted = await pending?.stream?.finish(wav.length);
				if (!accepted) {
					const sequence = ++admitted;
					try {
						accepted = await client.voiceSend(
							active.id,
							active.generation,
							sequence,
							id,
							wav,
						);
					} catch (error) {
						if (!(error instanceof TypeError) || !live()) throw error;
						await new Promise((resolve) => setTimeout(resolve, 250));
						if (!live()) return;
						accepted = await client.voiceSend(
							active.id,
							active.generation,
							sequence,
							id,
							wav,
						);
					}
				}
				if (!live()) return;
				if (
					!sameVoiceInput(accepted, {
						sessionId: active.id,
						generation: active.generation,
						sequence: admitted,
						utteranceId: id,
					})
				)
					throw new Error("voice_input_stale");
				inputs.current.uploaded(id, timing);
				replacement.current = { id, previous: machine.get().current };
				cache.setQueryData(
					[queryRoots.voiceDialogue, client.identity, id],
					accepted,
				);
				setTurnId(id);
			})
			.catch(async (e) => {
				if (!live()) return;
				setError({
					cause: e,
					turn: { utteranceId: id, sessionId: active.id, runId: null },
				});
				if (e instanceof ApiError && e.message === "voice_session_inactive") {
					await closeInactiveSession();
					return;
				}
				// The failed upload also drops any unsent segments behind it.
				discard();
				const old = machine.get().current;
				machine.dispatch({
					type: "upload_failed",
					sessionToken,
					previous: old,
				});
				suspendInput();
				setRecognitionId(old);
				cancelPlayback();
				if (old)
					void cache.invalidateQueries({
						queryKey: [queryRoots.voiceDialogue, client.identity, old],
					});
			})
			.finally(() => {
				machine.dispatch({ type: "upload_settled", sessionToken });
				if (live()) setInputVersion((v) => v + 1);
			});
		if (pauseAfterUpload) {
			// Retain this final segment, then prevent more recording from piling up.
			suspendInput();
			setError({
				notice:
					"録音を送信待ちに追加しました。送信が進んだらマイクを再開してください。",
			});
		}
	};
	return {
		begin,
		submit,
		discard,
		push: (bytes: Uint8Array) => {
			if (inputLive()) candidate.current?.stream?.push(bytes);
		},
	};
}
