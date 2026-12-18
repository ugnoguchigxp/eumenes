import { useState } from "react";
import { createRoot } from "react-dom/client";
import { voiceDialogueClient } from "../../client/voice-dialogue";
import { createTransport } from "../../client/transport";
import { useReplay } from "../../web/src/domains/voice-dialogue/hooks/replay";
import GlbAvatarBackground from "../../web/src/components/domains/conversation/GlbAvatarBackground";
import { observeAvatar } from "./avatar-motion-observer";
import { MessageList } from "../../web/src/components/domains/conversation/MessageList";
import { useAnswerAvatarCue } from "../../web/src/workspace/useAnswerAvatarCue";
import type { Message } from "../../api/domains/conversation/contracts";

declare global {
	interface Window {
		avatarReplayStats: ReturnType<typeof observeAvatar>;
	}
}
const client = voiceDialogueClient(createTransport(location.origin));
function answer(id: string): Message {
	return {
		id,
		role: "assistant",
		conversationId: "main",
		createdAt: "2026-11-12T00:00:00Z",
		text: "確認用の発話です。",
		runId: null,
		delivery: {
			id: crypto.randomUUID(),
			version: 2,
			motion: "joyful",
			tone: "bright",
			emotion: "joy",
			emotionConfidence: 1,
			confidence: 1,
			source: "host",
			latencyMs: 0,
		},
	};
}
function Shell() {
	const replay = useReplay(client);
	const [phase, setPhase] = useState<"thinking" | "neutral">("thinking");
	const [messages, setMessages] = useState(() => [answer("history")]);
	const textCue = useAnswerAvatarCue(messages, replay.playingId !== null);
	const cue = replay.avatarCue ?? textCue;
	return (
		<main>
			<button
				onClick={() =>
					void replay.play("fixture-message", "確認用の発話です。")
				}
			>
				読み上げる
			</button>
			<button onClick={replay.stop}>読み上げを止める</button>
			<button onClick={() => setPhase("neutral")}>待機する</button>
			<button
				onClick={() =>
					setMessages((history) => [...history, answer(crypto.randomUUID())])
				}
			>
				新しい発言を受け取る
			</button>
			<output aria-label="発話の状態">
				{replay.avatarCue?.motion ?? "idle"}
			</output>
			<output aria-label="会話の表情">{cue?.emotion ?? "idle"}</output>
			<div style={{ position: "relative", isolation: "isolate", height: 600 }}>
				<GlbAvatarBackground kind="glb-maid" active cue={cue} phase={phase} />
			</div>
			<MessageList
				conversation={{ id: "main", revision: messages.length, messages }}
			/>
		</main>
	);
}
window.avatarReplayStats = observeAvatar();
createRoot(document.getElementById("root")!).render(<Shell />);
