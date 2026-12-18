import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { ConversationBackground } from "../../web/src/components/ConversationBackground";
import { Scene } from "three";
import "../../web/src/app.css";

declare global {
	interface Window {
		avatarViewMatrix: () => number[];
		/** The image the fixture's stand-in picker chooses. */
		avatarBackdropUrl?: string;
	}
}

/** Stands in for the settings document, which keeps the colour across reloads and restarts. */
const colorKey = "avatar-view-fixture.color";

function Shell() {
	const [hidden, setHidden] = useState(false);
	const glb = location.search === "?glb";
	const [selected, setSelected] = useState(!glb);
	const [kind, setKind] = useState<"glb-midnight" | "glb-maid">("glb-maid");
	const [backdrop, setBackdrop] = useState<string | null>(null);
	const [color, setColor] = useState(() => localStorage.getItem(colorKey));
	const saveColor = (next: string | null) => {
		if (next === null) localStorage.removeItem(colorKey);
		else localStorage.setItem(colorKey, next);
		setColor(next);
	};
	return (
		<main style={{ height: "100%", display: "flex", flexDirection: "column" }}>
			<button type="button" onClick={() => setHidden((v) => !v)}>
				{hidden ? "チャットを表示" : "チャットを隠す"}
			</button>
			<button type="button" onClick={() => setSelected((v) => !v)}>
				背景を切り替える
			</button>
			{glb &&
				(["glb-midnight", "glb-maid"] as const).map((id) => (
					<button
						type="button"
						key={id}
						onClick={() => {
							setSelected(true);
							setKind(id);
						}}
					>
						{id}
					</button>
				))}
			<section
				className="chat-panel"
				data-chat-hidden={hidden || undefined}
				style={{ flex: 1 }}
			>
				{selected ? (
					<ConversationBackground
						kind={kind}
						active
						interactive={hidden}
						backdrop={{
							url: backdrop,
							onPick: () =>
								setBackdrop(window.avatarBackdropUrl ?? "/backdrop.png"),
							onClear: () => setBackdrop(null),
							color,
							busy: false,
							onColor: async (next) => {
								saveColor(next);
								return true;
							},
							onReset: () => {
								setBackdrop(null);
								saveColor(null);
							},
						}}
					/>
				) : (
					<div>ほかの背景</div>
				)}
				<div className="chat-history">会話の履歴</div>
				<input aria-label="メッセージ" />
			</section>
		</main>
	);
}

// Observe the real projection and camera position after the model is framed.
let matrix: number[] = [];
const before = Scene.prototype.onBeforeRender;
Scene.prototype.onBeforeRender = function (...args) {
	const camera = args[2];
	matrix = camera.projectionMatrix
		.clone()
		.multiply(camera.matrixWorldInverse)
		.toArray();
	before.apply(this, args);
};
window.avatarViewMatrix = () => matrix;
createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<Shell />
	</StrictMode>,
);
