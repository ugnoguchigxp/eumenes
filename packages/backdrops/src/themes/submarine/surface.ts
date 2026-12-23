import {
	BackSide,
	BufferAttribute,
	BufferGeometry,
	FrontSide,
	Mesh,
	ShaderMaterial,
	Vector2,
	Vector3,
	type Scene,
	type WebGLRenderer,
} from "three";
import type { SceneSky } from "../../parts/sky/three";
import { REPEAT } from "../../parts/waters/kinds";
import { createSceneWaters } from "../../parts/waters/three";
import type { Lit } from "./scene-layers";
import { openSea, surfaceShaders } from "./shaders/surface";
import type { Atmosphere } from "../../parts/climate/atmosphere";

/** The fan of rings: how many, how many spokes, and how far it opens to either side, radians. */
const RINGS = 250;
const SPOKES = 220;
const OPEN = 1.5;
/** The second ring's distance and the last one's, metres. */
const FIRST = 0.4;
const LAST = 16_000;
/** Deeper than this nothing is told of the surface from below. */
export const SURFACE_SEEN = 75;

/** Each corner's distance, its way from straight ahead, and how wide the grid's squares are there. */
function fan() {
	const at = new Float32Array((RINGS + 1) * (SPOKES + 1) * 3);
	const index = new Uint32Array(RINGS * SPOKES * 6);
	const grows = (LAST / FIRST) ** (1 / (RINGS - 1));
	let k = 0;
	for (let i = 0; i <= RINGS; i++) {
		const r = i ? FIRST * grows ** (i - 1) : 0;
		for (let j = 0; j <= SPOKES; j++)
			at.set(
				[r, (j / SPOKES - 0.5) * 2 * OPEN, r * (grows - 1)],
				(i * (SPOKES + 1) + j) * 3,
			);
	}
	for (let i = 0; i < RINGS; i++)
		for (let j = 0; j < SPOKES; j++) {
			const a = i * (SPOKES + 1) + j;
			const b = a + SPOKES + 1;
			// (Seen from above its front.)
			index.set([a, a + 1, b, a + 1, b + 1, b], k);
			k += 6;
		}
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new BufferAttribute(at, 3));
	geometry.setIndex(new BufferAttribute(index, 1));
	return geometry;
}

const linear = (c: readonly number[]) =>
	c.map((v) => Math.max(0, v) ** 2.2) as [number, number, number];

/**
 * The sea's surface: the water every theme shares (../../parts/waters), its waves standing up round the
 * craft, seen from the air and from below. `sky`: the uniforms of the backdrop, which hold the
 * light of the hour.
 */
export function surfaceLayer(
	scene: Scene,
	renderer: WebGLRenderer,
	shared: Lit,
	sky: Record<string, { value: unknown }>,
	heaven: SceneSky,
) {
	const waters = createSceneWaters(renderer);
	const own = {
		uCam: { value: new Vector3() },
		uNoiseTile: { value: new Vector2() },
		uFacing: { value: new Vector2(1, 0) },
		uRide: { value: 0 },
		uAirSun: { value: new Vector3() },
		uAirSky: { value: new Vector3() },
		uAirGround: { value: new Vector3() },
	};
	const uniforms = {
		...sky,
		...shared,
		...heaven.map,
		...waters.uniforms(openSea),
		...own,
	};
	const geometry = fan();
	const side = (
		fragmentShader: string,
		seen: typeof FrontSide | typeof BackSide,
	) => {
		const mesh = new Mesh(
			geometry,
			new ShaderMaterial({
				uniforms,
				vertexShader: surfaceShaders.vertex,
				fragmentShader,
				side: seen,
			}),
		);
		mesh.frustumCulled = false;
		mesh.visible = false;
		scene.add(mesh);
		return mesh;
	};
	const above = side(surfaceShaders.above, FrontSide);
	const below = side(surfaceShaders.below, BackSide);
	return {
		/** Makes its waves and foam ahead: long enough to show as a jerk on the first way up. */
		make: () => waters.move(openSea, 0),
		/** For one picture: the eye, the way it faces, and whether any of the view is in the air. */
		update(
			eye: Vector3,
			yaw: number,
			time: number,
			light: Atmosphere,
			seen: { air: boolean; water: boolean },
		) {
			const depth = Math.max(0, -eye.y);
			above.visible = seen.air;
			below.visible = seen.water && depth < SURFACE_SEEN;
			if (!above.visible && !below.visible) return;
			waters.move(openSea, time);
			const tile = [Math.floor(eye.x / REPEAT), Math.floor(eye.z / REPEAT)];
			own.uNoiseTile.value.set(tile[0]!, tile[1]!);
			own.uCam.value.set(
				eye.x - tile[0]! * REPEAT,
				eye.y,
				eye.z - tile[1]! * REPEAT,
			);
			own.uFacing.value.set(Math.cos(yaw), Math.sin(yaw));
			own.uRide.value = Math.max(0, 1 - depth / 12);
			// The scene's light comes for the screen, the sun's over the sky's: the two apart in linear light.
			const from = linear(light.skyAmbient);
			const both = linear(
				light.skyAmbient.map(
					(v, i) => v + light.sunColour[i]! * light.sunStrength,
				),
			);
			own.uAirSky.value.set(...from);
			own.uAirGround.value.set(...linear(light.groundAmbient));
			own.uAirSun.value.set(
				both[0] - from[0],
				both[1] - from[1],
				both[2] - from[2],
			);
		},
		dispose() {
			geometry.dispose();
			above.material.dispose();
			below.material.dispose();
			waters.dispose();
		},
	};
}
