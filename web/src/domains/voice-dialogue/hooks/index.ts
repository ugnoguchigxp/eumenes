import { useQueryClient } from "@tanstack/react-query";
import {
	useCallback,
	useEffect,
	useEffectEvent,
	useMemo,
	useRef,
	useState,
} from "react";
import type { Settings } from "../../../../../api/domains/settings/contracts";
import type { VoiceTurn } from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import { describeError } from "../../../errorMessages";
import {
	createAudioController,
	type AudioController,
	type UpdateAudio,
	type CreateAudio,
	voiceDetectorErrorCode,
} from "../../audio";
import { commitIdleInput, type VoiceDraft } from "./input-commit";
import { createInputLedger } from "./input-timing";
import { createVoiceMachine, isCurrent } from "./machine";
import { useVoicePlayback } from "./playback";
import {
	AUTOMATIC_INPUT_MS,
	createInputSession,
	type RecognitionCandidate,
} from "./input-session";
import { createSegmentUploader } from "./segment-upload";
import {
	useVoiceSessionConnection,
	type VoiceConnectionClient,
} from "./session-connection";
import { useTranscription } from "./transcription";
import { useVoiceTurn } from "./turn";

export type VoiceIssue =
	| { notice: string }
	| {
			cause: unknown;
			turn?: Pick<VoiceTurn, "utteranceId" | "sessionId" | "runId">;
			/** Present on playback failures. Null means this screen did not confirm a completed clause. */
			playbackPosition?: string | null;
	  };
function deriveVoiceStatus(
	active: boolean,
	capturing: boolean,
	recognizing: boolean,
	currentInput: VoiceTurn | undefined,
	sending: boolean,
) {
	if (active && capturing) return "capturing" as const;
	if (recognizing) return "recognizing" as const;
	if (currentInput?.runId) return "sent" as const;
	if (sending || currentInput?.status === "responding")
		return "sending" as const;
	if (currentInput?.status === "input_ready") return "ready" as const;
	return "idle" as const;
}

function formatVoiceError(
	notice: string | null,
	failure: { cause: unknown; summary?: string } | null,
): string | null {
	if (notice) return notice;
	if (!failure) return null;
	return "summary" in failure && failure.summary
		? failure.summary
		: describeError(failure.cause);
}

function deriveVoiceFailure(
	issue: VoiceIssue | null,
	queryFailed: boolean,
	error: unknown,
	turn: VoiceTurn | undefined,
) {
	if (issue) return "cause" in issue ? issue : null;
	if (!queryFailed) return null;
	return {
		cause: error,
		turn,
		summary: "音声処理の結果を取得できません。接続を再確認してください。",
	};
}

function useStableVoiceActions(deps: {
	client: VoiceDialogueClient;
	machine: ReturnType<typeof createVoiceMachine>;
	controller: { current: AudioController | null };
	cancelPlayback: () => void;
	releaseResponse: () => void;
	inputSession: ReturnType<typeof createInputSession>;
	upload: { current: { token: number; tail: Promise<void> } | null };
	setRecognitionId: (id: string | null) => void;
	setInputVersion: (update: (v: number) => number) => void;
	setError: (issue: VoiceIssue | null) => void;
	start: () => Promise<void>;
	stop: () => Promise<void>;
	pause: () => void | Promise<void>;
	active: boolean;
	recognitionId: string | null;
}) {
	const {
		client,
		machine,
		controller,
		cancelPlayback,
		releaseResponse,
		inputSession,
		upload,
		setRecognitionId,
		setInputVersion,
		setError,
		start,
		stop,
		pause,
		active,
		recognitionId,
	} = deps;
	const draftCleanup = useRef<Promise<void> | null>(null);
	const actionsRef = useRef({ start, stop, pause, active, recognitionId });
	useEffect(() => {
		actionsRef.current = { start, stop, pause, active, recognitionId };
	});
	const startStable = useCallback(() => actionsRef.current.start(), []);
	const stopStable = useCallback(() => actionsRef.current.stop(), []);
	const pauseStable = useCallback(() => actionsRef.current.pause(), []);
	const audioStable = useCallback(() => controller.current, [controller]);
	const interruptStable = useCallback(() => {
		controller.current?.stopPlayback();
		releaseResponse();
		cancelPlayback();
		const id = machine.get().current;
		if (!id) return;
		machine.dispatch({ type: "turn_released" });
		void client.voiceCancel(id, "interrupted").catch(() => {});
	}, [cancelPlayback, releaseResponse, machine, client, controller]);
	const takeInputOwnershipStable = useCallback(() => {
		const { active: isActive, recognitionId: recId } = actionsRef.current;
		if (!isActive && !recId) return;
		inputSession.hold("edited");
		actionsRef.current.pause();
		const id = inputSession.submittedId();
		setRecognitionId(null);
		setInputVersion((v) => v + 1);
		const cleanup = (upload.current?.tail ?? Promise.resolve())
			.then(async () => {
				if (!id) return;
				const value = await client.voiceTurn(id);
				if (!value.runId) await client.voiceCancel(id);
			})
			.catch((cause) => setError({ cause }))
			.finally(() => {
				if (draftCleanup.current === cleanup) draftCleanup.current = null;
			});
		draftCleanup.current = cleanup;
	}, [
		client,
		inputSession,
		upload,
		setRecognitionId,
		setInputVersion,
		setError,
	]);
	return useMemo(
		() => ({
			start: startStable,
			stop: stopStable,
			pause: pauseStable,
			audio: audioStable,
			interrupt: interruptStable,
			takeInputOwnership: takeInputOwnershipStable,
			waitForDraftCleanup: () => draftCleanup.current,
		}),
		[
			startStable,
			stopStable,
			pauseStable,
			audioStable,
			interruptStable,
			takeInputOwnershipStable,
		],
	);
}

/** `noticeQuiet` holds a reply chunk while a notice sounds on the screen (spec tts-single-lane §4.4). */
export function useVoiceDialogue(
	client: VoiceConnectionClient,
	updateAudio: UpdateAudio,
	createAudio: CreateAudio = createAudioController,
	settings?: Settings["voice"],
	noticeQuiet?: () => Promise<void>,
	screenId?: string,
	onBargeIn?: () => void,
	draft?: VoiceDraft,
) {
	const cache = useQueryClient();
	const options = useRef(settings);
	useEffect(() => {
		options.current = settings;
	});
	const controller = useRef<AudioController | null>(null);
	const inputEnabled = useRef(false);
	const waitCleanup = useRef<() => Promise<void> | null>(() => null);
	const replacement = useRef<{ id: string; previous: string | null } | null>(
		null,
	);
	// Bookkeeping lives in the machine; refs below are handles outside React.
	const [machine] = useState(createVoiceMachine);
	const tokens = useRef(0);
	const upload = useRef<{ token: number; tail: Promise<void> } | null>(null);
	const candidate = useRef<RecognitionCandidate | null>(null);
	const inputs = useRef(createInputLedger());
	const [inputSession] = useState(createInputSession);
	const inputDeadline = useRef<ReturnType<typeof setTimeout> | undefined>(
		undefined,
	);
	const [inputVersion, setInputVersion] = useState(0);
	const [recognitionId, setRecognitionId] = useState<string | null>(null);
	const [sendingId, setSendingId] = useState<string | null>(null);
	const [preview, setPreview] = useState<VoiceTurn>();
	const [turnId, setTurnId] = useState<string | null>(null);
	const [issue, setError] = useState<VoiceIssue | null>(null);
	const [active, setActive] = useState(false);
	// Pause capture while leaving the accepted reply and its playback state in place.
	function suspendInput() {
		if (!inputEnabled.current) return;
		inputEnabled.current = false;
		setActive(false);
		void candidate.current?.stream?.discard();
		controller.current?.pauseInput?.();
		candidate.current = null;
		if (inputSession.isCapturing())
			setRecognitionId(inputSession.discardCapture());
	}
	const connection = useVoiceSessionConnection(client, machine, suspendInput);
	const onInputDisconnect = useCallback(() => {
		inputSession.hold("disconnected");
		setInputVersion((v) => v + 1);
	}, [inputSession]);
	const turn = useVoiceTurn(client, turnId, onInputDisconnect);
	const player = useVoicePlayback({
		value: turn.data,
		client,
		cache,
		turnId,
		machine,
		controller,
		options,
		replacement,
		setError,
		setTurnId,
		setRecognitionId,
		noticeQuiet,
		screenId,
	});
	const { avatarCue, subtitle, cancelPlayback, screen, releaseResponse } =
		player;
	function submitted(id: string) {
		inputSession.end(id);
		clearTimeout(inputDeadline.current);
		inputDeadline.current = setTimeout(() => {
			inputSession.expire();
			setInputVersion((v) => v + 1);
		}, AUTOMATIC_INPUT_MS);
	}

	const commitReady = useEffectEvent((value: VoiceTurn) => {
		void commitIdleInput(
			value,
			client,
			cache,
			machine,
			() =>
				inputEnabled.current &&
				inputSession.canCommit(value.utteranceId) &&
				!candidate.current &&
				!controller.current?.isInputBusy?.(),
			suspendInput,
			inputs.current,
			setError,
			screen,
			draft,
			(id, pending) =>
				setSendingId((previous) =>
					pending ? id : previous === id ? null : previous,
				),
		);
	});
	const value = turn.data;
	const busy = draft?.busy;
	useEffect(() => {
		if (!value || value.status === "recognizing") return;
		inputSession.receive(value.utteranceId);
		if (
			!busy &&
			value.status === "input_ready" &&
			value.utteranceId === recognitionId
		)
			commitReady(value);
	}, [value, recognitionId, inputVersion, turnId, inputSession, busy]);
	async function start() {
		const pendingCleanup = waitCleanup.current();
		if (pendingCleanup) {
			const token = machine.get().session?.token;
			await pendingCleanup;
			if (machine.get().session?.token !== token) return;
		}
		const ready = connection.prepareStart(stop);
		if (ready !== true && !(await ready)) return;
		if (machine.get().phase !== "idle") {
			if ((machine.get().session?.pending ?? 0) >= 2) return;
			if (
				machine.get().phase === "active" &&
				!active &&
				controller.current?.pauseInput
			) {
				if (inputSession.reason() === "edited") inputSession.reset();
				inputEnabled.current = true;
				updateAudio({ inputPhase: "starting" });
				setActive(true);
				setInputVersion((v) => v + 1);
				setError(null);
				const sessionToken = machine.get().session!.token;
				try {
					await controller.current.start();
				} catch (error) {
					if (!isCurrent(machine.get(), sessionToken)) return;
					inputEnabled.current = false;
					setActive(false);
					updateAudio({ inputPhase: "idle" });
					setError({ cause: error });
				}
			}
			return;
		}
		inputEnabled.current = true;
		replacement.current = null;
		inputs.current.committing.clear();
		inputSession.reset();
		clearTimeout(inputDeadline.current);
		setError(null);
		setRecognitionId(null);
		setTurnId(null);
		const startToken = ++tokens.current;
		machine.dispatch({ type: "start_requested", token: startToken });
		updateAudio({ inputPhase: "starting" });
		const cancelled = () => machine.get().startToken !== startToken;
		setActive(true);
		const next = { id: crypto.randomUUID(), generation: 1 };
		const sessionToken = ++tokens.current;
		const live = () => isCurrent(machine.get(), sessionToken);
		const inputLive = () => live() && inputEnabled.current;
		try {
			await client.voiceStart(
				next.id,
				next.generation,
				...(screenId ? ([screenId] as const) : ([] as const)),
			);
			if (cancelled()) {
				await client.voiceStop(next.id, next.generation);
				return;
			}
			machine.dispatch({
				type: "session_opened",
				token: startToken,
				sessionToken,
				...next,
			});
			upload.current = { token: sessionToken, tail: Promise.resolve() };
			const uploader = createSegmentUploader({
				client,
				screenId,
				inputSession,
				setPreview,
				onInputDisconnect,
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
				closeInactiveSession: () => stop(false),
				suspendInput,
				cancelPlayback,
				live: () => live() && !machine.get().session?.inactive,
				inputLive,
				sessionToken,
			});
			const audio = createAudio(
				(state) => {
					if (live() && state.error !== voiceDetectorErrorCode)
						updateAudio(state);
				},
				() => {
					if (!inputLive() || machine.get().session?.failed) return;
					if (options.current?.bargeIn !== false) {
						onBargeIn?.();
						if (player.ownsResponse()) actions.interrupt();
					}
					void client
						.voiceSpeechStarted(next.id, next.generation, screenId)
						.catch(() => {});
					uploader.begin();
				},
				uploader.submit,
				{
					...options.current,
					onPcm: uploader.push,
					onDiscard: () => {
						if (inputLive()) uploader.discard();
					},
					// Without barge-in nothing may interrupt a reply, so it must not be heard either.
					halfDuplex: () => options.current?.bargeIn === false,
					onLost: (reason, error) => {
						if (reason === "audio_output_lost" ? !live() : !inputLive()) return;
						void pause();
						setError({ cause: error ?? reason });
					},
					onNotice: (reason) => {
						if (!live()) return;
						if (reason === "recording_limit") {
							suspendInput();
							setError({
								notice:
									"録音が60秒に達したため文字起こしを保存し、マイクを停止しました。続きはマイクを再開して話してください。",
							});
						} else setError({ cause: reason });
					},
				},
			);
			controller.current = audio;
			try {
				await audio.start();
			} catch (error) {
				if (cancelled()) return;
				await stop();
				setError({ cause: error });
			}
		} catch (error) {
			const report = !cancelled();
			if (report) updateAudio({ inputPhase: "idle" });
			if (live()) await stop();
			if (report) setError({ cause: error });
		} finally {
			if (machine.get().startToken === startToken) {
				setActive(
					!!machine.dispatch({ type: "start_settled", token: startToken })
						.session && inputEnabled.current,
				);
			}
		}
	}
	async function stop(notifyServer = true) {
		connection.clear();
		inputEnabled.current = false;
		replacement.current = null;
		setActive(false);
		setRecognitionId(null);
		inputSession.reset();
		setSendingId(null);
		clearTimeout(inputDeadline.current);
		void candidate.current?.stream?.discard();
		candidate.current = null;
		cancelPlayback();
		const active = machine.get().session;
		// Also cancels a start in flight: its token no longer matches.
		machine.dispatch({ type: "stopped" });
		upload.current = null;
		const audio = controller.current;
		controller.current = null;
		setTurnId(null);
		releaseResponse();
		updateAudio({ phase: "idle", inputPhase: "idle", level: 0 });
		await audio?.stop();
		if (active && notifyServer)
			await client.voiceStop(active.id, active.generation).catch((e) => {
				if (machine.get().phase === "idle") setError({ cause: e });
			});
	}
	function pause() {
		const audio = controller.current;
		if (!audio?.pauseInput) return stop();
		// The controller stages the last spoken segment before detaching the mic.
		audio.pauseInput();
		void candidate.current?.stream?.discard();
		inputEnabled.current = false;
		setActive(false);
		candidate.current = null;
	}
	useEffect(() => {
		// Muting takes effect now: drop what is playing and release the turn.
		if (settings?.autoSpeak !== false) return;
		controller.current?.stopPlayback();
		// eslint-disable-next-line react/set-state-in-effect
		cancelPlayback();
		releaseResponse();
		const id = machine.get().current;
		if (!id) return;
		machine.dispatch({ type: "turn_released" });
		void client.voiceCancel(id).catch(() => {});
	}, [settings?.autoSpeak, client, machine, cancelPlayback, releaseResponse]);
	useEffect(
		() => () => {
			clearTimeout(inputDeadline.current);
			void candidate.current?.stream?.discard();
			void controller.current?.stop();
			cancelPlayback();
			const active = machine.get().session;
			if (active)
				void client.voiceStop(active.id, active.generation).catch(() => {});
			machine.dispatch({ type: "stopped" });
			upload.current = null;
		},
		[client, machine, cancelPlayback],
	);
	const transcription = useTranscription(turn.data, recognitionId, preview);
	const currentInput =
		turn.data?.utteranceId === recognitionId ? turn.data : undefined;
	const recognizing =
		inputSession.isRecognizing() &&
		!!recognitionId &&
		(!currentInput || currentInput.status === "recognizing");
	const failure = useMemo(
		() => deriveVoiceFailure(issue, turn.isError, turn.error, turn.data),
		[issue, turn.isError, turn.error, turn.data],
	);
	const notice =
		connection.notice ?? (issue && "notice" in issue ? issue.notice : null);
	const checkingSession = connection.status === "checking";
	const actions = useStableVoiceActions({
		client,
		machine,
		controller,
		cancelPlayback,
		releaseResponse,
		inputSession,
		upload,
		setRecognitionId,
		setInputVersion,
		setError,
		start,
		stop,
		pause,
		active,
		recognitionId,
	});
	useEffect(() => {
		waitCleanup.current = actions.waitForDraftCleanup;
	}, [actions]);
	const inputHold = inputSession.reason();
	const inputStatus = deriveVoiceStatus(
		active,
		inputSession.isCapturing(),
		recognizing,
		currentInput,
		!!recognitionId && sendingId === recognitionId,
	);
	return useMemo(
		() => ({
			ownsSpeech: machine.ownsSpeech,
			...actions,
			subtitle: subtitle?.text ?? null,
			turn: turn.data,
			inputHold,
			inputStatus,
			recognitionId,
			transcription,
			failure,
			notice,
			checkingSession,
			error: formatVoiceError(notice, failure),
			active,
			avatarCue,
		}),
		[
			machine.ownsSpeech,
			actions,
			subtitle,
			turn.data,
			inputHold,
			inputStatus,
			recognitionId,
			transcription,
			failure,
			notice,
			checkingSession,
			active,
			avatarCue,
		],
	);
}
