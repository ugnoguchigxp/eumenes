import "./avatar-emotion.clock";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import GlbAvatarBackground from "../../web/src/components/domains/conversation/GlbAvatarBackground";
import type { AvatarCue } from "../../web/src/domains/avatar";
import "../../web/src/app.css";

type Scene = { cue: AvatarCue | null };

declare global {
	interface Window {
		/** Drives the cue the figure is told, as the conversation would. */
		emotionScene: (next: Scene) => void;
	}
}

const kind =
	new URLSearchParams(location.search).get("model") === "midnight"
		? "glb-midnight"
		: "glb-maid";

function Shell() {
	const [scene, setScene] = useState<Scene>({ cue: null });
	useEffect(() => {
		window.emotionScene = setScene;
	}, []);
	return (
		<main style={{ height: "100%", display: "flex", flexDirection: "column" }}>
			<section className="chat-panel" data-chat-hidden style={{ flex: 1 }}>
				<GlbAvatarBackground
					kind={kind}
					active
					cue={scene.cue}
					phase="neutral"
					backdrop={{
						url: null,
						color: null,
						busy: false,
						onPick() {},
						onClear() {},
						onColor: async () => true,
						onReset() {},
					}}
					ribbons={{ strength: "off", onChange() {} }}
				/>
			</section>
		</main>
	);
}

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<Shell />
	</StrictMode>,
);
