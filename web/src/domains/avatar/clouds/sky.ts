import { ExternalTexture, type Matrix4, type WebGLRenderer } from "three";
import type { Atmosphere } from "../train/sky";
import { createClouds } from "./march";
import { COVER, SHAPE, cloudWind, type CloudLayer } from "./volume";

/** At most this many rays are marched for the clouds, as the flight does at full HD. */
const MOST = 640 * 360;
/** The clouds pass this many times faster than the flight's wind: seen from the ground, so that one sees them move. */
const HURRY = 3;
/** Metres one sees through a clear day's air up to the clouds; Atmosphere's visibility then (../train/sky.ts). */
const CLEAR_AIR = 24000;
const CLEAR_DAY = 1900;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};
/** The sky's colours come for the screen; the clouds are lit in linear light. */
const linear = (c: readonly number[]) =>
	c.map((v) => Math.max(0, v) ** 2.2) as [number, number, number];

/** How far the clouds have grown together over the whole sky: 0 in fair weather, 1 in rain. */
const heaviness = (light: Atmosphere) =>
	Math.max(smooth(0.4, 0.95, light.cloud), 0.8 * light.fog);

/**
 * The weather's clouds: a few heaps on a clear day, fair-weather cumulus, towers in summer, and
 * under a heavy sky a lower, thicker layer grown together, its top out of sight.
 */
export function weatherClouds(light: Atmosphere): CloudLayer {
	const { cloud, thick, tower } = light;
	const heavy = heaviness(light);
	return {
		base: mix(950, 750, heavy),
		top: mix(1650, 1850, heavy),
		towers: 450 + 500 * tower,
		cover: mix(0.16, 0.3, smooth(0, 0.3, cloud)) + 0.6 * heavy,
		density: mix(0.75, 0.9, thick),
		deck: 0,
		cirrus: 0.75 * (1 - heavy),
		billow: SHAPE,
		wear: 0.3,
	};
}

/** The light the clouds stand in, from the day's (Atmosphere): see cloudMarchFragment. */
const air = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform float uSunStrength;
uniform vec3 uSkyTop;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
vec3 sunLight() {
	return uSunColour * uSunStrength * 1.15;
}
vec3 skyColour(vec3 d) {
	return uSkyTop;
}
`;
const airUniforms = [
	"uSunDir",
	"uSunColour",
	"uSunStrength",
	"uSkyTop",
	"uSkyAmbient",
	"uGroundAmbient",
] as const;

/**
 * For a sky's shader, `at` running from 0 to 1 over the picture: lays the clouds last drawn over
 * the sky's colour, softening their few texels together and bringing their light to the screen's
 * range. The alpha: how much of the sky shows between them.
 */
export const cloudsOverSky = /* glsl */ `
uniform sampler2D uClouds;
vec4 cloudsOverSky(vec3 sky, vec2 at) {
	ivec2 size = textureSize(uClouds, 0);
	vec2 p = at * vec2(size) - 0.5;
	ivec2 base = ivec2(floor(p));
	vec2 f = p - floor(p);
	vec4 sum = vec4(0.0);
	float all = 0.0;
	for (int j = -1; j <= 2; j++)
		for (int i = -1; i <= 2; i++) {
			vec2 off = vec2(float(i), float(j)) - f;
			float w = exp(-dot(off, off) * 0.8);
			sum += w * texelFetch(uClouds, clamp(base + ivec2(i, j), ivec2(0), size - 1), 0);
			all += w;
		}
	sum /= all;
	float hidden = 1.0 - sum.a;
	if (hidden < 0.002) return vec4(sky, 1.0);
	vec3 x = sum.rgb / hidden * 0.72;
	x = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
	// A little over the screen's range at the brightest: the picture's own pass rolls it off.
	return vec4(mix(sky, pow(x, vec3(1.0 / 2.2)) * 1.16, hidden), 1.0 - hidden);
}
`;

export type SkyView = {
	light: Atmosphere;
	/** From a point of the picture (−1 to 1, then 1, 1) to its ray in the world. */
	ray: Matrix4;
	/** Where the eye is, absolute metres, and the number of its world: each has a sky of its own. */
	eye: readonly [number, number, number];
	seed: number;
	/** Seconds the clouds have drifted. */
	clock: number;
	still: boolean;
};

/** The shared clouds (./march.ts) over a three.js scene's sky, in the day's light and weather. */
export function createSkyClouds(renderer: WebGLRenderer) {
	const gl = renderer.getContext() as WebGL2RenderingContext;
	const clouds = createClouds(gl, { air, airUniforms, open: true, most: MOST });
	// three.js keeps its own account of what is bound: it starts afresh after each drawing here.
	renderer.resetState();
	const ray = new Float32Array(16);
	return {
		/** For cloudsOverSky's uClouds. */
		texture: new ExternalTexture(clouds.texture),
		/** Draws the clouds of `view` for a picture `width` × `height`. */
		render(view: SkyView, width: number, height: number) {
			const { light, eye, clock, seed } = view;
			view.ray.toArray(ray);
			clouds.resize(width, height);
			clouds.draw({
				layer: weatherClouds(light),
				origin: [
					eye[0] + COVER * ((seed * 0.618034) % 1),
					eye[2] + COVER * ((seed * 0.754878) % 1),
				],
				drift: [cloudWind[0] * HURRY * clock, cloudWind[1] * HURRY * clock],
				ray,
				eye: [0, eye[1], 0],
				visibility: CLEAR_AIR * (light.visibility / CLEAR_DAY) ** 1.3,
				still: view.still,
				light(at) {
					// Whiter than the light on the land by day; under a closed layer, the light that
					// has found its way down through it.
					const sun = linear(light.sunColour);
					const grey = (sun[0] + sun[1] + sun[2]) / 3;
					const white = 0.55 * smooth(4, 24, light.elevation);
					const glow = 1 + 1.3 * heaviness(light);
					const lit = (c: readonly number[]) => linear(c).map((v) => v * glow);
					gl.uniform3fv(at.uSunDir!, light.sun);
					gl.uniform3fv(
						at.uSunColour!,
						sun.map((c) => mix(c, grey, white)),
					);
					gl.uniform1f(at.uSunStrength!, light.sunStrength);
					gl.uniform3fv(at.uSkyTop!, linear(light.skyTop));
					gl.uniform3fv(at.uSkyAmbient!, lit(light.skyAmbient));
					gl.uniform3fv(at.uGroundAmbient!, lit(light.groundAmbient));
				},
			});
			renderer.resetState();
		},
		dispose: clouds.dispose,
	};
}
