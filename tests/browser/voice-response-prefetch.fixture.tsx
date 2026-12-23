import { speechPcmAccept } from "../../api/domains/voice-dialogue/contracts";
import {
	QueryClient,
	QueryClientProvider,
	useQuery,
} from "@tanstack/react-query";
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type {
	VoiceResponseEvent,
	VoiceTurn,
} from "../../api/domains/voice-dialogue/contracts";
import { voiceDialogueClient } from "../../client/voice-dialogue";
import { createAudioController } from "../../web/src/domains/audio";
import { timerToneWav } from "../../web/src/domains/audio/tone";
import type { VoiceIssue } from "../../web/src/domains/voice-dialogue/hooks";
import { createVoiceMachine } from "../../web/src/domains/voice-dialogue/hooks/machine";
import { useVoicePlayback } from "../../web/src/domains/voice-dialogue/hooks/playback";
import { queryRoots } from "../../web/src/queryKeys";

const screenId = crypto.randomUUID();
let turn: VoiceTurn = {
	utteranceId: crypto.randomUUID(),
	sessionId: crypto.randomUUID(),
	generation: 1,
	sequence: 2,
	status: "responding",
	text: "二つの断片を確定した質問",
	runId: "voice-run",
	error: null,
	revision: 1,
	audioGeneration: 0,
	audioChunks: [],
};
let pcmSink: ReadableStreamDefaultController<Uint8Array> | undefined;
function pcm(index: number, phase: "begin" | "data" | "end", offset: number) {
	note(phase, index);
	const frame = {
		index,
		requestId: "req-" + index,
		phase,
		offset,
		...(phase === "begin" ? { text: "先行再生。" } : {}),
		...(phase !== "end" ? { audio: btoa("\0".repeat(19200)) } : {}),
	};
	const value = {
		utteranceId: turn.utteranceId,
		generation: turn.generation,
		audioGeneration: turn.audioGeneration,
		frame,
	};
	pcmSink?.enqueue(
		new TextEncoder().encode(
			"event: pcm\ndata: " + JSON.stringify(value) + "\n\n",
		),
	);
}
const events: Array<{ type: string; index?: number; at: number }> = [];
function note(type: string, index?: number) {
	events.push({ type, index, at: performance.now() });
}
let send: ((event: VoiceResponseEvent) => void) | undefined;
let disconnect: (() => void) | undefined;
let revoked = false;
let holdConfirmation = false;
let snapshot: Extract<VoiceResponseEvent, { type: "snapshot" }>;
function publish() {
	snapshot = {
		type: "snapshot",
		utteranceId: turn.utteranceId,
		generation: turn.generation,
		revision: turn.revision,
		audioGeneration: turn.audioGeneration,
		indices: turn.audioChunks!.map(({ index }) => index),
		terminal: false,
	};
	if (!holdConfirmation) send?.(snapshot);
}
publish();
const client = voiceDialogueClient({
	identity: "voice-fixture",
	async call(path, init) {
		const url = new URL(path, location.origin);
		const { pathname, searchParams } = url;
		const target = `/api/voice/turns/${turn.utteranceId}`;
		if (!pathname.startsWith(target)) throw new Error("wrong_voice_turn");
		const ext = pathname.slice(target.length);
		if (!ext) {
			note("read");
			return Response.json(turn);
		}
		if (
			searchParams.get("screenId") !== screenId ||
			searchParams.get("sessionId") !== turn.sessionId ||
			Number(searchParams.get("generation")) !== turn.generation
		)
			throw new Error("wrong_voice_owner");
		if (ext === "/response-events") {
			return new Response(
				new ReadableStream<Uint8Array>({
					start(controller) {
						if (new Headers(init?.headers).get("Accept") === speechPcmAccept)
							pcmSink = controller;
						note("connected");
						const close = () => {
							send = undefined;
							disconnect = undefined;
							controller.close();
						};
						disconnect = close;
						send = (event) =>
							controller.enqueue(
								new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`),
							);
						init?.signal?.addEventListener(
							"abort",
							() => disconnect === close && close(),
							{ once: true },
						);
						if (!holdConfirmation) send(snapshot);
					},
					cancel() {
						send = undefined;
						disconnect = undefined;
					},
				}),
				{ headers: { "Content-Type": "text/event-stream" } },
			);
		}
		if (
			revoked ||
			Number(searchParams.get("audioGeneration")) !== turn.audioGeneration
		)
			throw new Error("stale_audio_requested");
		if (ext === "/audio") {
			note("fetch", Number(searchParams.get("index")));
			return new Response(timerToneWav(new Int16Array(18_000)).slice().buffer);
		}
		if (ext === "/played") {
			const index = Number(searchParams.get("index"));
			note("ack", index);
			turn = {
				...turn,
				revision: turn.revision + 1,
				audioChunks: turn.audioChunks!.filter((chunk) => chunk.index !== index),
			};
			publish();
			return Response.json(turn);
		}
		throw new Error("unknown_voice_request");
	},
});
const cache = new QueryClient();
function Fixture() {
	const [machine] = useState(createVoiceMachine);
	const [audio] = useState(() => {
		const player = createAudioController(
			() => {},
			() => {},
			() => {},
			{ keepAlive: false },
		);
		return {
			...player,
			play: ((bytes, ended, options) => {
				const index = options?.timing?.chunkIndex;
				return player.play(
					bytes,
					() => {
						note("ended", index);
						ended();
					},
					{
						...options,
						onStarted() {
							note("started", index);
							options?.onStarted?.();
						},
						onInterrupted() {
							note("interrupted", index);
							options?.onInterrupted?.();
						},
					},
				);
			}) satisfies typeof player.play,
		};
	});
	const [turnId, setTurnId] = useState<string | null>(null);
	const [, setRecognitionId] = useState<string | null>(null);
	const [issue, setError] = useState<VoiceIssue | null>(null);
	const { data } = useQuery<VoiceTurn>({
		queryKey: [queryRoots.voiceDialogue, client.identity, turnId],
		enabled: false,
	});
	const { screen, subtitle } = useVoicePlayback({
		value: data,
		client,
		cache,
		machine,
		turnId,
		setTurnId,
		setRecognitionId,
		controller: useRef(audio),
		replacement: useRef(null),
		options: useRef(undefined),
		screenId,
		setError,
	});
	return (
		<main>
			<button
				onClick={() => {
					void audio.startOutput();
					machine.dispatch({ type: "start_requested", token: 1 });
					machine.dispatch({
						type: "session_opened",
						token: 1,
						sessionToken: 1,
						id: turn.sessionId,
						generation: turn.generation,
					});
					machine.dispatch({ type: "start_settled", token: 1 });
					machine.dispatch({
						type: "turn_selected",
						utteranceId: turn.utteranceId,
					});
					setTurnId(turn.utteranceId);
					screen!.reserve()!(turn);
				}}
			>
				確定
			</button>
			<p data-testid="subtitle">{subtitle?.text ?? ""}</p>
			<p data-testid="error">
				{issue && ("notice" in issue ? issue.notice : String(issue.cause))}
			</p>
		</main>
	);
}
window.voiceResponseFixture = {
	events: () => events,
	pcm,
	clause(index: number, replacement = false) {
		const previous = snapshot;
		turn = {
			...turn,
			revision: turn.revision + 1,
			audioGeneration: turn.audioGeneration! + Number(replacement),
			audioChunks: [
				...(replacement ? [] : turn.audioChunks!),
				{ index, text: `句${index}。` },
			],
		};
		note("published", index);
		publish();
		send?.(snapshot);
		send?.(previous);
	},
	disconnect(hold = false) {
		holdConfirmation = hold;
		disconnect?.();
	},
	confirm() {
		holdConfirmation = false;
		send?.(snapshot);
	},
	revoke(restarted = false) {
		note("interrupt");
		revoked = true;
		if (restarted)
			turn = {
				...turn,
				status: "interrupted",
				error: "backend_restarted",
				audioChunks: [],
			};
		send?.({ type: "revoked" });
	},
};
declare global {
	interface Window {
		voiceResponseFixture: {
			events(): typeof events;
			pcm: typeof pcm;
			clause(index: number, replacement?: boolean): void;
			disconnect(hold?: boolean): void;
			confirm(): void;
			revoke(restarted?: boolean): void;
		};
	}
}
createRoot(document.getElementById("root")!).render(
	<QueryClientProvider client={cache}>
		<Fixture />
	</QueryClientProvider>,
);
