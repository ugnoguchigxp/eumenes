import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { ConversationBackground } from "../../web/src/components/ConversationBackground";
import { Scene, Vector3 } from "three";
import "../../web/src/app.css";

declare global {
	interface Window {
		avatarViewMatrix: () => number[];
		avatarFacing: () => { body: number; face: number };
		/** The image the fixture's stand-in picker chooses. */
		avatarBackdropUrl?: string;
	}
}

/** These stand in for the settings document, which keeps both across reloads and restarts. */
const colorKey = "avatar-view-fixture.color";
const shaderKey = "avatar-view-fixture.shader";

function Shell() {
	const [hidden, setHidden] = useState(false);
	const glb = location.search === "?glb";
	const [selected, setSelected] = useState(!glb);
	const [kind, setKind] = useState<"glb-batler" | "glb-maid">("glb-maid");
	const [backdrop, setBackdrop] = useState<string | null>(null);
	const [color, setColor] = useState(() => localStorage.getItem(colorKey));
	const [shader, setShader] = useState(
		() => localStorage.getItem(shaderKey) ?? "standard",
	);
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
				(["glb-batler", "glb-maid"] as const).map((id) => (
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
						shader={{
							chosen: shader,
							onChoose(next) {
								localStorage.setItem(shaderKey, next);
								setShader(next);
							},
						}}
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
let facing = { body: 0, face: 0 };
const forward = new Vector3();
const before = Scene.prototype.onBeforeRender;
Scene.prototype.onBeforeRender = function (...args) {
	const camera = args[2];
	matrix = camera.projectionMatrix
		.clone()
		.multiply(camera.matrixWorldInverse)
		.toArray();
	const body = this.getObjectByName("Chest_JNT");
	const head = this.getObjectByName("Head_JNT");
	if (body && head) {
		body.getWorldDirection(forward);
		const bodyAngle = Math.atan2(forward.x, forward.z);
		head.getWorldDirection(forward);
		facing = { body: bodyAngle, face: Math.atan2(forward.x, forward.z) };
	}
	before.apply(this, args);
};
window.avatarViewMatrix = () => matrix;
window.avatarFacing = () => facing;
createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<Shell />
	</StrictMode>,
);
