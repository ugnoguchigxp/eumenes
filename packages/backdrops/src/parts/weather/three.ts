import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { createBackdropPost, type Finish } from "../post";
import { createGlassDrops } from "./glass-drops";
import { createPrecipitation, type WeatherMotion } from "./precipitation";
import type { Atmosphere } from "../climate/atmosphere";
import type { Look } from "../vision/kinds";

export type { WeatherMotion };

/**
 * World-space 3D rain and snow occluded by scene depth and tilted by viewer velocity,
 * routed through the shared selective-bloom + filmic tone-mapping post pass, plus
 * (for the train window) dt-integrated raindrops on the glass that race backward under wind,
 * drip downward when stopped, and refract the live tone-mapped backdrop. In a vision (`look`)
 * neither falls: only the scene is painted anew.
 */
export function createWeather(
	renderer: WebGLRenderer,
	glass = true,
	look?: Readonly<Look>,
	finish?: Readonly<Finish>,
) {
	const precipitation = createPrecipitation();
	const post = createBackdropPost(renderer, look, finish);
	const glassDrops = glass ? createGlassDrops(renderer) : null;

	return {
		resize(width: number, height: number, pixels: number) {
			precipitation.resize(width, height, pixels);
			post.resize(width, height, pixels);
			glassDrops?.resize(width, height);
		},
		/** The vision of the last picture. */
		get vision() {
			return post.vision;
		},
		/** True while raindrops remain on the glass after rain stops. */
		get activeDrops() {
			return glassDrops?.active ?? false;
		},
		/** Renders the main scene + 3D precipitation through post, then window raindrops. */
		render(
			scene: Scene,
			camera: PerspectiveCamera,
			light: Atmosphere,
			clock: number,
			motion: WeatherMotion,
			/** How much of what has no depth is outlined in a vision (../vision/three.ts). */
			painted?: readonly [number, number],
		) {
			const golden =
				(1 - light.cloud) *
				(1 - light.night) *
				Math.max(0, 1 - Math.abs(light.sun[1] - 0.15) * 3);
			const bloomStrength = 0.22 + 0.48 * light.night + 0.18 * golden;
			const bloomThreshold = 0.84 - 0.26 * light.night;
			post.render(
				() => {
					renderer.autoClear = true;
					renderer.render(scene, camera);
					if (post.vision === "none")
						precipitation.render(renderer, camera, light, clock, motion);
				},
				{
					bloomStrength,
					bloomThreshold,
					still: motion.still,
					view: {
						camera,
						eye: motion.origin,
						clock: motion.still ? 0 : clock,
						painted,
					},
				},
			);
			if (
				glassDrops &&
				post.vision === "none" &&
				(light.rain > 0.01 || glassDrops.active)
			) {
				glassDrops.render(light, motion);
			}
			renderer.autoClear = true;
		},
		dispose() {
			precipitation.dispose();
			post.dispose();
			glassDrops?.dispose();
		},
	};
}
