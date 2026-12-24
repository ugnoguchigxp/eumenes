import { ExternalTexture, type Matrix4, type WebGLRenderer } from "three";
import type { Atmosphere } from "../climate/atmosphere";
import { createClouds } from "./march";
import { COVER, SHAPE, cloudWind, type CloudLayer } from "./volume";
import { smooth } from "../vector";

/** At most this many rays are marched for the clouds, as the flight does at full HD. */
const MOST = 640 * 360;
/** The clouds pass this many times faster than the flight's wind: seen from the ground, so that one sees them move. */
const HURRY = 3;
/** Metres one sees through a clear day's air up to the clouds; Atmosphere's visibility then (../climate/atmosphere.ts). */
const CLEAR_AIR = 24000;
const CLEAR_DAY = 1900;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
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

/** A sea of clouds about the eye: the flight's deck, so many times smaller. */
export type CloudSea = {
	/** The highest that it reaches, and metres from there to its flat underside. */
	top: number;
	deep: number;
	/** How many times smaller its billows are than those that one flies over. */
	small: number;
	/** How far off the eye the place is that it keeps off, and from how far to how far it thins in. */
	clear: readonly [x: number, z: number, from: number, to: number];
	/** What it lies on: 1 over (its distance times `small`), in red, for the whole picture. */
	land: WebGLTexture;
};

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

/** The few texels of `drawn` clouds about a place of the picture, softened together: `much` is how much each counts. */
const softened = (much: string) => /* glsl */ `
	ivec2 size = textureSize(drawn, 0);
	vec2 p = at * vec2(size) - 0.5;
	ivec2 base = ivec2(floor(p));
	vec2 f = p - floor(p);
	vec4 sum = vec4(0.0);
	float all = 0.0;
	for (int j = -1; j <= 2; j++)
		for (int i = -1; i <= 2; i++) {
			vec2 off = vec2(float(i), float(j)) - f;
			ivec2 texel = clamp(base + ivec2(i, j), ivec2(0), size - 1);
			float w = exp(-dot(off, off) * 0.8)${much};
			sum += w * texelFetch(drawn, texel, 0);
			all += w;
		}
	return cloudsShown(sum / all);
`;
/**
 * For a shader, `at` running from 0 to 1 over the picture: what `drawn` clouds look like there, their light brought
 * to the screen's range. The alpha: how much they hide.
 */
export const cloudsDrawn = /* glsl */ `
vec4 cloudsShown(vec4 sum) {
	float hidden = 1.0 - sum.a;
	if (hidden < 0.002) return vec4(0.0);
	vec3 x = sum.rgb / hidden * 0.72;
	x = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
	// A little over the screen's range at the brightest: the picture's own pass rolls it off.
	return vec4(pow(x, vec3(1.0 / 2.2)) * 1.16, hidden);
}
vec4 cloudsDrawn(sampler2D drawn, vec2 at) {${softened("")}}
`;
/**
 * The same for clouds that end on a `land` (CloudSea): only what was drawn about as far off as the land is there
 * counts, so that its edges stay as sharp as they are.
 */
export const cloudsDrawnOver = /* glsl */ `
${cloudsDrawn}
float cloudsLand(sampler2D land, vec2 at) {
	return max(texelFetch(land, ivec2(at * vec2(textureSize(land, 0))), 0).r, 1e-5);
}
vec4 cloudsDrawnOver(sampler2D drawn, sampler2D land, vec2 at) {
	float here = cloudsLand(land, at);${softened(" * (0.001 + exp(-9.0 * abs(log(cloudsLand(land, (vec2(texel) + 0.5) / vec2(size)) / here))))")}}
`;
/** For a sky's shader: lays the clouds last drawn over its colour. The alpha: how much of the sky shows between them. */
export const cloudsOverSky = /* glsl */ `
uniform sampler2D uClouds;
${cloudsDrawn}
vec4 cloudsOverSky(vec3 sky, vec2 at) {
	vec4 clouds = cloudsDrawn(uClouds, at);
	return vec4(mix(sky, clouds.rgb, clouds.a), 1.0 - clouds.a);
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
	const below = clouds.picture();
	/** Draws the weather's clouds as seen in `view`, for a picture `width` × `height`, or a `sea` of them into a picture of its own. */
	function drawn(view: SkyView, width: number, height: number, sea?: CloudSea) {
		const { light, clock, seed } = view;
		// (A small sea of clouds is a great one seen from as many times farther off.)
		const large = sea?.small ?? 1;
		const eye = view.eye.map((v) => v * large) as [number, number, number];
		view.ray.toArray(ray);
		const into = sea ? below : undefined;
		const hurry = sea ? 1 : HURRY;
		clouds.resize(width, height, into);
		clouds.draw(
			{
				layer: sea
					? {
							base: (sea.top - sea.deep) * large,
							top: sea.top * large,
							towers: 0,
							cover: 0.95,
							density: 0.4,
							deck: 1,
							cirrus: 0,
							billow: SHAPE / 2,
							wear: 0.55,
						}
					: weatherClouds(light),
				scene: sea?.land,
				clear: sea && [
					sea.clear[0] * large,
					sea.clear[1] * large,
					sea.clear[2] * large,
					sea.clear[3] * large,
				],
				origin: [
					eye[0] + COVER * ((seed * 0.618034) % 1),
					eye[2] + COVER * ((seed * 0.754878) % 1),
				],
				drift: [cloudWind[0] * hurry * clock, cloudWind[1] * hurry * clock],
				ray,
				eye: [0, eye[1], 0],
				// (What lies under the eye is put into the haze where it is laid over the land.)
				visibility: sea
					? CLEAR_AIR
					: CLEAR_AIR * (light.visibility / CLEAR_DAY) ** 1.3,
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
			},
			into,
		);
		renderer.resetState();
	}
	return {
		/** For cloudsOverSky's uClouds. */
		texture: new ExternalTexture(clouds.texture),
		/** The sea of clouds last drawn, for cloudsDrawn. */
		sea: new ExternalTexture(below.texture),
		/** Draws the weather's clouds of `view` for a picture `width` × `height`. */
		render: (view: SkyView, width: number, height: number) =>
			drawn(view, width, height),
		/** Draws a sea of clouds. */
		renderSea: drawn,
		dispose: clouds.dispose,
	};
}
