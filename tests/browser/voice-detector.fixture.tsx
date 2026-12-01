import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { useStore } from "zustand";
import { voiceDialogueClient } from "../../client/voice-dialogue";
import { createAudioStore } from "../../web/src/domains/audio";
import { useVoiceDialogue } from "../../web/src/domains/voice-dialogue";
import { ConversationFailures } from "../../web/src/workspace/ConversationFailures";
import type { WorkspaceState } from "../../web/src/workspace/useWorkspace";

const store = createAudioStore();
const client = voiceDialogueClient({
	identity: "voice-detector-fixture",
	call: async (path, init) => {
		switch (path) {
			case "/api/voice/sessions":
				return new Response(init?.body, { status: 201 });
			case "/api/voice/sessions/stop":
				return Response.json({ stopped: true });
			default:
				throw new Error("unexpected_voice_request");
		}
	},
});

function App() {
	const voice = useVoiceDialogue(client, store);
	const inputPhase = useStore(store, (state) => state.inputPhase);
	const audioError = useStore(store, (state) => state.error);
	const state = {
		conversation: {},
		runs: {},
		settings: {},
		submit: {},
		voice,
		audioError,
		followLatestIfPinned() {},
	} as WorkspaceState;
	return (
		<>
			<button
				onClick={() => void (voice.active ? voice.pause() : voice.start())}
			>
				{voice.active ? "マイクを停止" : "音声を開始"}
			</button>
			<output data-testid="input-phase">{inputPhase}</output>
			<ConversationFailures state={state} />
		</>
	);
}

createRoot(document.getElementById("root")!).render(
	<QueryClientProvider client={new QueryClient()}>
		<App />
	</QueryClientProvider>,
);
