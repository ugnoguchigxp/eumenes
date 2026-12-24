import { deckOutline, usualBridge, type Bridge } from "./bridge";
import { drawingRatio } from "../../parts/pixels";
import { SPACE_FOCAL, project, toView, unit, type SpaceCamera } from "./camera";
import type { Look, Vision } from "../../parts/vision/kinds";
import type { SpaceScene } from "./scene";
import { arrange, type Stage } from "./stage";
import { WIDE, type StarSystem } from "./systems";
import { createVoyage } from "./voyage";

/** How much of the star's light, and of the tunnel's, falls on the figure; and the tunnel's colour. */
const starShare = 0.3;
const tunnelShare = 0.5;
const tunnelLight = [0.56, 0.68, 0.84];
/**
 * The voyage draws at most this many pixels: smooth at full HD is enough, and a larger area is
 * drawn at this size and scaled up.
 */
const pixelBudget = 1920 * 1080;
/** Pixels drawn per CSS pixel for an area of this size. */
export const spaceRatio = (width: number, height: number) =>
	Math.min(
		drawingRatio(width, height, 1.5),
		Math.sqrt(pixelBudget / Math.max(1, width * height)),
	);
const clamped = (value: number) => Math.max(-1, Math.min(1, value));

/**
 * A voyage through space behind the figure: stars, clouds of gas and the worlds of a star system,
 * and now and then a jump to the next one. The caller's one drawing loop drives it; without WebGL2
 * the layer reports itself lost.
 */
export function createSpace(
	host: HTMLElement,
	/** Asks for another frame: the context was lost, or the scene has just become ready. */
	onLost?: () => void,
	/** Which voyage: the same number visits the same systems. A new one each time by default. */
	seed = Math.floor(Math.random() * 100000),
) {
	const canvas = document.createElement("canvas");
	canvas.className = "avatar-space";
	canvas.setAttribute("aria-hidden", "true");
	// Before the ribbons' canvas and the model's, whichever was made first: later ones lie over it.
	host.insertBefore(canvas, host.querySelector("canvas"));
	const aspectOf = () =>
		Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight);
	const voyage = createVoyage(seed, aspectOf() >= WIDE);
	const light = new Float32Array(8);
	/** How the picture is drawn; the scene's last pass reads it each frame. */
	const look: Look = { vision: "none" };
	let lost = false;
	let disposed = false;
	let scene: SpaceScene | undefined;
	let previous: number | undefined;
	/** Whether the models that no first picture waits for are on their way. */
	let fetching = false;
	/** Where everything of the system stands, and for which system and shape of the area. */
	let stage: Stage | undefined;
	let composed:
		{ system: StarSystem; aspect: number; aboard: boolean } | undefined;
	const whenLost = () => {
		if (lost) return;
		lost = true;
		// A loop that is resting would never notice: tell the owner so it can make the layer again.
		onLost?.();
	};
	canvas.addEventListener("webglcontextlost", whenLost);
	function size() {
		const width = host.clientWidth;
		const height = host.clientHeight;
		scene?.resize(width, height, spaceRatio(width, height));
	}
	/** What was made before a failure goes with the context. */
	function giveUp() {
		const broken = scene;
		scene = undefined;
		broken?.dispose();
		if (broken) broken.loseContext();
		else
			canvas
				.getContext("webgl2")
				?.getExtension("WEBGL_lose_context")
				?.loseContext();
		whenLost();
	}
	// Load the scene only for this theme; until then the area's own background shows.
	void import("./scene")
		.then(async ({ createSpaceScene }) => {
			if (disposed || lost) return;
			const made = createSpaceScene(canvas, look);
			await made.compile();
			if (disposed || lost) {
				made.dispose();
				made.loseContext();
				return;
			}
			scene = made;
			size();
			// A loop resting under reduced motion would never draw the voyage.
			onLost?.();
		})
		.catch((error: unknown) => {
			if (disposed) return;
			console.warn("Space unavailable:", error);
			giveUp();
		});
	return {
		resize: size,
		get lost() {
			return lost;
		},
		/**
		 * `seconds`: a running clock. With `still` one picture stays. `bridge`: the viewer's own ship
		 * under it, for a figure that has one. Returns whether it is moving.
		 */
		render(seconds: number, still: boolean, bridge: Bridge | null = null) {
			const aspect = aspectOf();
			voyage.fit(aspect >= WIDE);
			const frame = voyage.step(
				previous === undefined ? 0 : seconds - previous,
				still,
			);
			previous = seconds;
			const { system } = frame;
			const level: SpaceCamera = { aspect, focal: SPACE_FOCAL, pitch: 0 };
			const view = bridge ? { ...bridge.camera, aspect } : level;
			const aboard = !!bridge;
			if (
				!stage ||
				composed?.system !== system ||
				composed.aspect !== aspect ||
				composed.aboard !== aboard
			) {
				// Composed for the usual framing: moving the hologram does not move the worlds.
				const usual = aboard ? usualBridge(aspect) : null;
				const camera = usual?.camera ?? level;
				stage = arrange(seed, system, camera, usual ? deckOutline(usual) : []);
				composed = { system, aspect, aboard };
			}
			if (scene && !lost)
				try {
					scene.draw(frame, view, stage, bridge);
					if (!fetching) void scene.load();
					fetching = true;
				} catch (error) {
					console.warn("Space unavailable:", error);
					giveUp();
					return false;
				}
			// What falls on the figure: the star's light in a system, the tunnel's pale blue in a jump.
			const { colour } = system.sun;
			const star =
				starShare * Math.min(1, frame.arrival * 1.5) * (1 - frame.leaving);
			for (let i = 0; i < 3; i++)
				light[i] = colour[i]! + (tunnelLight[i]! - colour[i]!) * frame.tunnel;
			light[3] = star + (tunnelShare - star) * frame.tunnel;
			const { sun } = stage.layout;
			const spot = sun.inFrame ? project(view, sun.at) : null;
			const [x, y] = spot
				? [spot.x / aspect, spot.y]
				: toView(view, unit(sun.at));
			light[4] = clamped(x);
			light[5] = clamped(y);
			light[6] = 0.68 * (1 - frame.tunnel * 0.35);
			light[7] = 0;
			return frame.moving;
		},
		/** How the picture is drawn (../../parts/vision). Cheap to call every frame. */
		vision(next: Vision) {
			look.vision = next;
		},
		/** The light the voyage throws on the figure in front of it: r, g, b and an amount (0 to 1). */
		light,
		get flight() {
			return voyage.flight;
		},
		/** Jumps to the next system now, without waiting for the voyage's own time. */
		depart: voyage.depart,
		dispose() {
			disposed = true;
			canvas.removeEventListener("webglcontextlost", whenLost);
			scene?.dispose();
			if (!lost) scene?.loseContext();
			canvas.remove();
		},
	};
}
export type Space = ReturnType<typeof createSpace>;
export { PROJECTOR, projectorScale, solveBridge, type Bridge } from "./bridge";
export { SPACE_FOV } from "./camera";
export type { FlightFrame } from "./flight";
