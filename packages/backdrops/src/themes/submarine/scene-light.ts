import {
	Matrix4,
	Vector3,
	type PerspectiveCamera,
	type WebGLRenderer,
} from "three";
import { createSunShadows } from "../../parts/sun-shadows";
import { SEA_SHADOWS } from "./optics/glsl";
import { createLampShadows } from "./optics/lamp-shadows";
import type { Optics } from "./optics/optics";
import { createShafts } from "./optics/shafts";
import { createLightWebs } from "./optics/webs";
import type { Shared } from "./scene-layers";

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** The pictures the light under water is read from: webs, shafts, the sun's shadows and the lamp's. */
export function createSeaLight(renderer: WebGLRenderer, own: Shared) {
	const sunShadows = createSunShadows(renderer, own, SEA_SHADOWS);
	const { casters } = sunShadows;
	const lampShadows = createLampShadows(renderer);
	const webs = createLightWebs(renderer);
	const shafts = createShafts(renderer, { ...own, ...webs.uniforms });
	const focus = new Vector3();
	const origin = new Vector3();
	const inverse = new Matrix4();
	/** When the last picture was, and whether the sun's shadows or the far webs have their turn. */
	let lastTime = -Infinity;
	let shadowsTurn = true;
	let shadowed = false;
	return {
		/** What throws shadows. */
		casters,
		uniforms: {
			...own,
			...webs.uniforms,
			...lampShadows.uniforms,
			...shafts.uniforms,
		},
		/** The picture's size in pixels. */
		picture: shafts.uniforms.uPicture.value,
		/** Makes the swell the webs come from, ahead. */
		make: () => webs.move(0),
		/** Draws them for one picture of the scene; `floorDepth`: metres down to the floor below. */
		draw(at: {
			camera: PerspectiveCamera;
			forward: Vector3;
			optics: Optics;
			depth: number;
			floorDepth: number;
			time: number;
			still: boolean;
		}) {
			const { camera, forward, optics, depth, time } = at;
			const eye = camera.position;
			// The sun's shadows and the webs far off move slowly: they take turns, a picture each.
			const anew = at.still || Math.abs(time - lastTime) > 0.2;
			lastTime = time;
			shadowsTurn = !shadowsTurn;
			if (optics.caustics > 0) webs.move(time);
			webs.draw({
				eye,
				way: forward,
				sunAir: optics.sky.sun,
				sunWater: optics.sunWater,
				top: Math.max(0, depth - 18),
				bottom: Math.min(at.floorDepth + 4, depth + 40),
				on: optics.caustics,
				far: anew || !shadowsTurn,
			});
			if (optics.shadows <= 0) {
				shadowed = false;
				own.uShadowStrength.value = 0;
			} else if (anew || shadowsTurn || !shadowed) {
				shadowed = sunShadows.aim(
					{ ...optics.sky, sun: optics.sunWater },
					focus.copy(eye).addScaledVector(forward, 32),
					origin,
				);
				if (shadowed) sunShadows.draw();
			}
			// The lamp's shadows come in where the sun's have gone, and at night.
			lampShadows.draw(
				casters,
				own.uLampAt.value[0]!,
				own.uLampAim.value[0]!,
				optics.lamps < 0.05
					? 0
					: Math.max(smooth(45, 60, depth), smooth(0.6, 1, optics.night)),
			);
			shafts.draw(
				inverse.multiplyMatrices(
					camera.matrixWorld,
					camera.projectionMatrixInverse,
				),
				optics.caustics,
			);
		},
		dispose() {
			webs.dispose();
			shafts.dispose();
			lampShadows.dispose();
			sunShadows.dispose();
		},
	};
}
