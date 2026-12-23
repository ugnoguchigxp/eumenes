import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import {
	useCallback,
	useEffect,
	useEffectEvent,
	useMemo,
	useRef,
	useState,
} from "react";
import type { Settings } from "../../../../../api/domains/settings/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import type { VoiceIssue } from "./index";
import { queryRoots } from "../../../queryKeys";
import { type AudioController } from "../../audio";
import type { AvatarCue } from "../../avatar";
import { clearChunkQueue, queueChunks, type ChunkQueue } from "./chunk-player";
import { createVoiceMachine, isCurrent } from "./machine";
import { useVoiceTurn } from "./turn";
import { useVoiceResponse, type AcceptedVoiceResponse } from "./response";
import { createVoicePrefetch } from "./response-audio";
import type { VoiceTurn } from "../../../../../api/domains/voice-dialogue/contracts";
type Setter<T> = Dispatch<SetStateAction<T>>;
type Ref<T> = MutableRefObject<T>;
type Replacement = { id: string; previous: string | null } | null;

function retainPendingCapture(replacement: Ref<Replacement>, id: string) {
	const pending = replacement.current;
	if (pending)
		replacement.current =
			pending.id === id ? null : { id: pending.id, previous: id };
}

function linked(turn: VoiceTurn) {
	// Private consultations omit the transcript. Only the run link confirms adoption.
	return (
		!!turn.runId &&
		["responding", "synthesizing", "ready", "played"].includes(turn.status)
	);
}

type PlaybackInputs = Omit<
	Parameters<typeof followVoicePlayback>[0],
	"queue" | "cancelPlayback" | "setSubtitle" | "setAvatarCue" | "response"
> & { screenId?: string };

export function useVoicePlayback(input: PlaybackInputs) {
	const {
		client,
		cache,
		machine,
		controller,
		screenId,
		setError,
		replacement,
	} = input;
	const queue = useRef<ChunkQueue | null>(null);
	const [avatarCue, setAvatarCue] = useState<AvatarCue | null>(null);
	const [subtitle, setSubtitle] = useState<{
		key: string;
		text: string;
	} | null>(null);
	const [response, setResponse] = useState<AcceptedVoiceResponse | null>(null);
	const current = useRef<AcceptedVoiceResponse | null>(null);
	const lastAccepted = useRef<{ token: number; sequence: number } | null>(null);
	// A newer recording can own the input query before the earlier receipt arrives.
	// Follow the response's cache independently. SSE is still its only fetcher.
	const playingId =
		response && response.id !== input.turnId ? response.id : null;
	const { data: playing } = useQuery<VoiceTurn>({
		queryKey: [queryRoots.voiceDialogue, client.identity, playingId],
		queryFn: ({ signal }) => client.voiceTurn(playingId!, signal),
		enabled: false,
	});
	const cancelPlayback = useCallback(() => {
		clearChunkQueue(queue);
		machine.dispatch({ type: "playback_cancelled" });
		setSubtitle(null);
		setAvatarCue(null);
	}, [machine]);
	const playbackEpoch = useRef(0);
	const retireResponse = useCallback(() => {
		current.current?.prefetch.retire();
		current.current = null;
		setResponse(null);
	}, []);
	const releaseResponse = useCallback(() => {
		// Mute and explicit interruption revoke receipts still in flight.
		playbackEpoch.current++;
		retireResponse();
	}, [retireResponse]);
	const screen = useMemo(() => {
		if (!screenId) return;
		const committed = (turn: VoiceTurn) => {
			const id = turn.utteranceId;
			const session = machine.get().session;
			if (
				!linked(turn) ||
				!session ||
				session.inactive ||
				turn.sessionId !== session.id ||
				turn.generation !== session.generation ||
				(machine.get().current !== id && !machine.ownsSpeech(id))
			)
				return;
			if (
				lastAccepted.current?.token === session.token &&
				turn.sequence <= lastAccepted.current.sequence
			) {
				if (turn.sequence < lastAccepted.current.sequence)
					void client.voiceCancel(id, "interrupted").catch(() => {});
				return;
			}
			lastAccepted.current = {
				token: session.token,
				sequence: turn.sequence,
			};
			const previous = machine.get().current;
			retainPendingCapture(replacement, id);
			if (previous !== id) {
				machine.dispatch({ type: "turn_selected", utteranceId: id });
				if (previous && input.options.current?.bargeIn !== false) {
					controller.current?.stopPlayback();
					cancelPlayback();
					void client.voiceCancel(previous, "interrupted").catch(() => {});
				}
			}
			current.current?.prefetch.retire();
			const owner = {
				screenId,
				sessionId: turn.sessionId,
				generation: turn.generation,
			};
			const next = {
				id,
				owner,
				prefetch: createVoicePrefetch(client, id, owner),
			};
			current.current = next;
			setResponse(next);
		};
		return {
			id: screenId,
			reserve() {
				if (input.options.current?.autoSpeak === false) return;
				const epoch = playbackEpoch.current;
				return (turn: VoiceTurn) => {
					if (
						epoch === playbackEpoch.current &&
						input.options.current?.autoSpeak !== false
					)
						committed(turn);
				};
			},
		};
	}, [
		client,
		screenId,
		machine,
		replacement,
		controller,
		input.options,
		cancelPlayback,
	]);
	useVoiceResponse(
		client,
		cache,
		response,
		(id) => {
			if (current.current?.id !== id) return;
			retireResponse();
			if (machine.get().current !== id) return;
			const session = machine.get().session;
			const position = queue.current?.lastCompletedClause ?? null;
			controller.current?.stopPlayback();
			cancelPlayback();
			machine.dispatch({ type: "turn_released" });
			void client
				.voiceTurn(id)
				.then((turn) => {
					if (
						machine.get().session?.token === session?.token &&
						!current.current &&
						turn.status === "interrupted" &&
						turn.error === "backend_restarted"
					)
						setError({ cause: turn.error, turn, playbackPosition: position });
				})
				.catch(() => {});
		},
		({ utteranceId, audioGeneration, preceding }) => {
			const accepted = current.current;
			if (!accepted || accepted.id !== utteranceId) return;
			const value =
				cache.getQueryData<VoiceTurn>([
					queryRoots.voiceDialogue,
					client.identity,
					utteranceId,
				]) ?? input.value;
			if (
				!value ||
				value.utteranceId !== utteranceId ||
				(value.audioGeneration ?? 0) > audioGeneration
			)
				return;
			// Start from the SSE packet. Waiting for the next turn GET adds a round trip.
			followVoicePlayback({
				...input,
				queue,
				cancelPlayback,
				setSubtitle,
				setAvatarCue,
				response: () => current.current,
				value: { ...value, audioGeneration, audioChunks: preceding ?? [] },
			});
		},
		(id, generation, terminal) => {
			if (queue.current?.id !== id) return;
			if (terminal) {
				controller.current?.stopPlayback();
				return;
			}
			if (
				generation === undefined ||
				queue.current.audioGeneration === generation
			)
				return;
			controller.current?.stopPlayback();
			cancelPlayback();
		},
	);
	const follow = useEffectEvent((value: VoiceTurn | undefined) =>
		followVoicePlayback({
			...input,
			value,
			queue,
			cancelPlayback,
			setSubtitle,
			setAvatarCue,
			response: screenId ? () => current.current : undefined,
		}),
	);
	useEffect(() => {
		follow(input.value);
		if (playing && playing.utteranceId !== input.turnId) follow(playing);
	}, [input.value, input.turnId, client, response, playing, input.noticeQuiet]);
	return {
		avatarCue,
		subtitle,
		cancelPlayback,
		screen,
		releaseResponse,
		ownsResponse: () => !!current.current,
	};
}

/** Follows the same voice machine and refs as capture; it owns no second session state. */
function followVoicePlayback(deps: {
	value: ReturnType<typeof useVoiceTurn>["data"];
	client: VoiceDialogueClient;
	cache: QueryClient;
	turnId: string | null;
	machine: ReturnType<typeof createVoiceMachine>;
	controller: Ref<AudioController | null>;
	options: Ref<Settings["voice"] | undefined>;
	replacement: Ref<Replacement>;
	queue: Ref<ChunkQueue | null>;
	cancelPlayback: () => void;
	setError: Setter<VoiceIssue | null>;
	setTurnId: Setter<string | null>;
	setRecognitionId: Setter<string | null>;
	setSubtitle: Setter<{ key: string; text: string } | null>;
	setAvatarCue: Setter<AvatarCue | null>;
	noticeQuiet?: () => Promise<void>;
	response?: () => AcceptedVoiceResponse | null;
}) {
	const {
		value,
		client,
		cache,
		turnId,
		machine,
		controller,
		options,
		replacement,
		queue,
		cancelPlayback,
		setError,
		setTurnId,
		setRecognitionId,
		setSubtitle,
		setAvatarCue,
		noticeQuiet,
		response,
	} = deps;

	if (!value) return;
	if (value.status === "failed")
		// Keep the failure visible when restoring a previous accepted turn.
		setError({ cause: value.error ?? "voice_failed", turn: value });
	const pending = replacement.current;
	if (pending?.id === value.utteranceId) {
		if (linked(value) && (!response || response()?.id === value.utteranceId)) {
			replacement.current = null;
			machine.dispatch({
				type: "turn_selected",
				utteranceId: value.utteranceId,
			});
			if (
				pending.previous &&
				pending.previous !== value.utteranceId &&
				options.current?.bargeIn !== false
			) {
				controller.current?.stopPlayback();
				cancelPlayback();
				void client
					.voiceCancel(pending.previous, "interrupted")
					.catch(() => {});
			}
		} else if (
			["completed", "failed", "cancelled", "interrupted"].includes(value.status)
		) {
			replacement.current = null;
			setTurnId(pending.previous);
			setRecognitionId(pending.previous);
			return;
		}
	}
	const active = machine.get().session;
	const accepted = response?.();
	const ownsResponse = () => !response || response()?.id === value.utteranceId;
	const valid = () =>
		!!active &&
		ownsResponse() &&
		isCurrent(machine.get(), active.token, value.utteranceId);
	if (
		value.audioChunks !== undefined &&
		active &&
		value.sessionId === active.id &&
		value.generation === active.generation &&
		valid()
	) {
		if (["failed", "cancelled", "interrupted"].includes(value.status)) {
			if (
				value.status === "interrupted" &&
				value.error === "backend_restarted"
			) {
				const previous = queue.current;
				setError({
					cause: value.error,
					turn: value,
					playbackPosition:
						previous?.id === value.utteranceId
							? (previous.lastCompletedClause ?? null)
							: null,
				});
				machine.dispatch({ type: "turn_released" });
			}
			controller.current?.stopPlayback();
			cancelPlayback();
			return;
		}
		if (options.current?.autoSpeak === false) return;
		let playback = queue.current;
		const audioGeneration = value.audioGeneration ?? 0;
		const currentGeneration = () =>
			accepted?.prefetch.permits(audioGeneration) ?? true;
		if (!currentGeneration()) return;
		if (
			playback?.id === value.utteranceId &&
			playback.audioGeneration !== audioGeneration
		) {
			controller.current?.stopPlayback();
			cancelPlayback();
			playback = null;
		}
		if (playback?.id !== value.utteranceId) {
			clearChunkQueue(queue);
			const installed = machine.dispatch({
				type: "player_installed",
				id: value.utteranceId,
			});
			playback = {
				id: value.utteranceId,
				epoch: installed.player!.epoch,
				abort: new AbortController(),
				audioGeneration,
				tail: Promise.resolve(),
			};
			queue.current = playback;
		}
		const pendingPcm = accepted?.prefetch.chunks() ?? [];
		queueChunks(
			pendingPcm.length
				? {
						...value,
						audioChunks: [...value.audioChunks, ...pendingPcm].sort(
							(a, b) => a.index - b.index,
						),
					}
				: value,
			playback,
			{
				client,
				owner:
					accepted && accepted.id === value.utteranceId
						? { ...accepted.owner, audioGeneration }
						: undefined,
				pcm: accepted?.prefetch.pcm,
				releasePcm: accepted?.prefetch.release,
				prefetched: (index) =>
					accepted?.prefetch.request(audioGeneration, index),
				waitForPlayback: accepted?.prefetch.waitForPlayback,
				cache,
				controller: () => controller.current,
				volume: () => options.current?.outputVolume,
				delivered: (key) => machine.get().delivered.has(key),
				markDelivered: (key) =>
					machine.dispatch({ type: "delivered_marked", key }),
				queued: () => machine.get().player?.epoch === playback.epoch,
				valid: () => valid() && currentGeneration(),
				setSubtitle,
				setAvatarCue,
				noticeQuiet,
				fail: (e) => {
					if (!valid()) return;
					setError({
						cause: e,
						turn: value,
						playbackPosition: playback.lastCompletedClause ?? null,
					});
					controller.current?.stopPlayback();
					cancelPlayback();
					machine.dispatch({ type: "turn_released" });
					void client
						.voiceCancel(value.utteranceId, "playback_failed")
						.catch(() => {});
				},
			},
		);
		return;
	}

	if (
		value.status === "ready" &&
		ownsResponse() &&
		active &&
		value.sessionId === active.id &&
		value.generation === active.generation &&
		machine.get().current === value.utteranceId &&
		!machine.get().delivered.has(value.utteranceId)
	) {
		machine.dispatch({ type: "delivered_marked", key: value.utteranceId });
		void client
			.voiceAudio(value.utteranceId)
			.then((bytes) => {
				if (!valid()) return;
				return controller.current?.play(
					bytes,
					() => {
						void client
							.voicePlayed(value.utteranceId)
							.then(() =>
								cache.invalidateQueries({
									queryKey: [queryRoots.voiceDialogue, client.identity, turnId],
								}),
							)
							.catch((e) => {
								if (valid()) setError({ cause: e, turn: value });
							});
					},
					{
						waitForPrevious: options.current?.bargeIn === false,
						volume: options.current?.outputVolume,
						shouldPlay: valid,
					},
				);
			})
			.catch((e) => {
				if (valid()) setError({ cause: e, turn: value });
			});
	}
}
