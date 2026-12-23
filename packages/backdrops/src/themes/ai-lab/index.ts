import { drawingRatio } from "../../parts/pixels";
import { createSceneryClock } from "../../parts/climate/clock";
import type { Look, Vision } from "../../parts/vision/kinds";
import type { LabScene } from "./scene";

/** The camera stays centred on the hologram. The stage owns the only frame loop. */
export function createAiLab(host: HTMLElement, wake?: () => void) {
	const canvas = document.createElement("canvas");
	canvas.className = "avatar-ai-lab";
	canvas.setAttribute("aria-hidden", "true");
	host.insertBefore(canvas, host.querySelector("canvas"));
	const controller = new AbortController();
	const daylight = createSceneryClock();
	const light = new Float32Array(8);
	light[7] = 1;
	/** How the picture is drawn; the scene reads it each frame. */
	const look: Look = { vision: "none" };
	let scene: LabScene | undefined;
	let lost = false;
	let previous: number | undefined;
	let clock = 0;
	function resize() {
		scene?.resize(
			host.clientWidth,
			host.clientHeight,
			drawingRatio(host.clientWidth, host.clientHeight, 1.5),
		);
	}
	function unavailable() {
		if (controller.signal.aborted || lost) return;
		lost = true;
		wake?.();
	}
	canvas.addEventListener("webglcontextlost", unavailable);
	void import("./scene")
		.then(async ({ loadLab }) => {
			if (controller.signal.aborted || lost) return;
			const ready = await loadLab(
				canvas,
				controller.signal,
				() => {
					if (!controller.signal.aborted && !lost) wake?.();
				},
				look,
			);
			if (controller.signal.aborted || lost) {
				ready.dispose();
				return;
			}
			scene = ready;
			resize();
			wake?.();
		})
		.catch(unavailable);

	return {
		light,
		get perform() {
			return scene?.perform;
		},
		resize,
		get lost() {
			return lost;
		},
		environment: daylight.environment,
		/** How the picture is drawn (../../parts/vision). Cheap to call every frame. */
		vision(next: Vision) {
			look.vision = next;
		},
		render(seconds: number, still: boolean) {
			if (!scene || lost) return false;
			const step = previous === undefined ? 0 : Math.max(0, seconds - previous);
			const sky = daylight.frame(seconds, step, still, previous !== undefined);
			previous = seconds;
			const dt = still ? 0 : Math.min(0.25, step);
			clock += dt;
			scene.draw(sky, still ? 0 : clock, dt, still);
			// Warm work lights stay on at night. Incoming daylight follows the dome.
			const daylightShare = (1 - sky.night) * (1 - sky.cloud * sky.thick * 0.6);
			light.set([
				0.98 + (sky.sunColour[0] - 0.98) * daylightShare,
				0.7 + (sky.sunColour[1] - 0.7) * daylightShare,
				0.46 + (sky.sunColour[2] - 0.46) * daylightShare,
				0.16 + 0.15 * daylightShare,
				sky.sun[0],
				sky.sun[1],
				0.36 * (1 - daylightShare),
				0.8 + 0.2 * daylightShare,
			]);
			return !still;
		},
		dispose() {
			controller.abort();
			canvas.removeEventListener("webglcontextlost", unavailable);
			scene?.dispose();
			canvas.remove();
		},
	};
}
export type AiLab = ReturnType<typeof createAiLab>;
export { labCamera } from "./camera";
export type { LabPose } from "./performance";
export type { LabFrame } from "./scene";
