import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import GlbAvatarBackground from "../../web/src/components/domains/conversation/GlbAvatarBackground";
import { HiyoriAvatarBackground } from "../../web/src/components/domains/conversation/HiyoriAvatarBackground";
import type { AvatarCue, RibbonStrength } from "../../web/src/domains/avatar";
import "../../web/src/app.css";

type Scene = {
	cue: AvatarCue | null;
	phase: "neutral" | "listening" | "thinking";
	strength: RibbonStrength;
	color: string | null;
	image: string | null;
};

declare global {
	interface Window {
		/** Drives what the background is told, as the conversation would. */
		ribbonScene: (next: Partial<Scene>) => void;
	}
}

/** A transparent stand-in for the model: the ribbons behind it are all that shows. */
async function createModel(host: HTMLElement) {
	const canvas = document.createElement("canvas");
	canvas.className = "stand-in-model";
	host.append(canvas);
	return {
		canvas,
		resize() {},
		render() {},
		dispose: () => canvas.remove(),
	};
}

type Props = Parameters<typeof GlbAvatarBackground>[0];
/** "?glb": the real 3D figure in front of the ribbons, instead of the transparent stand-in. */
const Background =
	location.search === "?glb"
		? (props: Props) => <GlbAvatarBackground {...props} />
		: ({ kind: _threeD, ...props }: Props) => (
				<HiyoriAvatarBackground {...props} createModel={createModel} />
			);

function Shell() {
	const [scene, setScene] = useState<Scene>({
		cue: null,
		phase: "neutral",
		strength: "standard",
		color: null,
		image: null,
	});
	useEffect(() => {
		window.ribbonScene = (next) => setScene((now) => ({ ...now, ...next }));
	}, []);
	return (
		<main style={{ height: "100%", display: "flex", flexDirection: "column" }}>
			<section className="chat-panel" data-chat-hidden style={{ flex: 1 }}>
				<Background
					kind="glb-maid"
					active
					interactive
					cue={scene.cue}
					phase={scene.phase}
					backdrop={{
						url: scene.image,
						color: scene.color,
						busy: false,
						onPick() {},
						onClear: () => setScene((now) => ({ ...now, image: null })),
						onColor: async (color) => {
							setScene((now) => ({ ...now, color }));
							return true;
						},
						onReset: () =>
							setScene((now) => ({ ...now, color: null, image: null })),
					}}
					ribbons={{
						strength: scene.strength,
						onChange: (strength) => setScene((now) => ({ ...now, strength })),
					}}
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
