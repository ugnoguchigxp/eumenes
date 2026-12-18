import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import GlbAvatarBackground from "../../web/src/components/domains/conversation/GlbAvatarBackground";
import { AvatarStage } from "../../web/src/components/domains/conversation/AvatarStage";
import {
	createSpace,
	createTrain,
	defaultTrainChoice,
	type TrainChoice,
	type AvatarCue,
	type AvatarThemeKind,
	type RibbonStrength,
	type Space,
} from "../../web/src/domains/avatar";
import { jump } from "../../web/src/domains/avatar/space/voyage";
import "../../web/src/app.css";

type Scene = {
	interactive?: boolean;
	cue: AvatarCue | null;
	phase: "neutral" | "listening" | "thinking";
	theme: AvatarThemeKind;
	strength: RibbonStrength;
	color: string | null;
	image: string | null;
	train: TrainChoice;
};

declare global {
	interface Window {
		/** Drives what the background is told, as the conversation would. */
		ribbonScene: (next: Partial<Scene>) => void;
		/** Sets the voyage through space off for the next system now. */
		spaceJump: () => void;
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

/** The same voyage every time ("?seed=" chooses another), and one the test can send on its way. */
function createSpaceLayer(host: HTMLElement, onLost?: () => void) {
	const seed = Number(new URLSearchParams(location.search).get("seed") ?? 1);
	const space: Space | null = createSpace(host, onLost, seed);
	// The shortest tunnel: the test knows when the next system has arrived.
	window.spaceJump = () => space?.depart(jump.tunnel);
	return space;
}

/** The same line every time; "?hour=" fixes the local time and "?start=" the place on the line. */
function createTrainLayer(host: HTMLElement, onLost?: () => void) {
	const query = new URLSearchParams(location.search);
	const hour = Number(query.get("hour") ?? 12);
	const now = new Date(2026, 11, 18, Math.floor(hour), (hour % 1) * 60);
	return createTrain(host, onLost, {
		seed: Number(query.get("seed") ?? 42),
		start: Number(query.get("start") ?? 0),
		now: () => now,
	});
}

type Props = Parameters<typeof GlbAvatarBackground>[0];
/** "?glb": the real 3D figure in front of the ribbons, instead of the transparent stand-in. */
const Background = new URLSearchParams(location.search).has("glb")
	? (props: Props) => <GlbAvatarBackground {...props} />
	: (props: Props) => (
			<AvatarStage
				{...props}
				createModel={createModel}
				createSpaceLayer={createSpaceLayer}
				createTrainLayer={createTrainLayer}
			/>
		);

function Shell() {
	const [scene, setScene] = useState<Scene>({
		cue: null,
		phase: "neutral",
		theme: "ribbons",
		strength: "standard",
		color: null,
		image: null,
		train: defaultTrainChoice,
	});
	useEffect(() => {
		window.ribbonScene = (next) => setScene((now) => ({ ...now, ...next }));
	}, []);
	return (
		<main style={{ height: "100%", display: "flex", flexDirection: "column" }}>
			<section
				className="chat-panel"
				data-chat-hidden={scene.interactive ?? true}
				style={{ flex: 1 }}
			>
				<Background
					kind="glb-maid"
					active
					interactive={scene.interactive ?? true}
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
					theme={{
						kind: scene.theme,
						ribbons: scene.strength,
						onKind: (theme) => setScene((now) => ({ ...now, theme })),
						onRibbons: (strength) => setScene((now) => ({ ...now, strength })),
						train: scene.train,
						onTrain: (next) =>
							setScene((now) => ({ ...now, train: { ...now.train, ...next } })),
						onTrainReset: () =>
							setScene((now) => ({ ...now, train: defaultTrainChoice })),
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
