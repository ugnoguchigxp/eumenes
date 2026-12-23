import {
	ShaderMaterial,
	Vector2,
	Vector3,
	type Vector4,
	type Texture,
	type WebGLRenderer,
} from "three";
import { tiledNoiseGlsl } from "../noise";
import { waterGlsl, waterKinds } from ".";
import { REPEAT } from "./kinds";
import { createSceneWaters } from "./three";
import { common } from "../climate/glsl";
import type { Atmosphere } from "../climate/atmosphere";

/**
 * Open water in a land one goes through: the sea along the coast, and rivers and pools, each a kind of
 * the shared water (./kinds.ts). Where a river runs into the sea the two are drawn one over the
 * other, giving way along the shore.
 */
const kinds = { sea: waterKinds.bay, river: waterKinds.pond } as const;
export type WaterPart = keyof typeof kinds;

const vertex = /* glsl */ `
attribute float aDepth;
attribute float aSea;
varying vec3 vWorld;
varying float vDepth;
varying float vSea;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vDepth = aDepth;
	vSea = aSea;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** What each part's bottom is: pale sand, darker where weed grows; and a river's gravel and mud. */
const beds: Record<WaterPart, string> = {
	sea: "mix(vec3(0.27, 0.23, 0.165), vec3(0.075, 0.085, 0.055), smoothstep(0.05, 0.4, noised(p, 97).x) * smoothstep(1.5, 4.0, depth))",
	river:
		"mix(vec3(0.16, 0.145, 0.11), vec3(0.075, 0.085, 0.05), smoothstep(-0.3, 0.3, noised(p, 307).x))",
};
/** How rough each part runs, 0 to 1, and how high its waves are, by the weather's uWaves. */
const forces: Record<WaterPart, string> = {
	sea: "w.state = clamp(0.08 + 0.9 * uWaves + 0.35 * (gust - 0.5), 0.0, 1.0);\n\tw.amount = mix(0.35, 1.6, w.state);",
	river:
		"w.state = clamp(gust * (0.5 + uWaves), 0.0, 1.0);\n\tw.amount = mix(0.35, 1.1, w.state);",
};

export const waterFragment = (part: WaterPart) => /* glsl */ `
${common}
uniform mat4 projectionMatrix;
uniform float uWaves;
uniform float uRain;
uniform float uTime;
/** The eye, and the scene's own middle: metres from the corner of the noise's tile uNoiseTile. */
uniform vec3 uCam;
uniform vec2 uOrigin;
uniform ivec2 uNoiseTile;
/** The scene's light, linear: the sun's (or the moon's), the sky's and the ground's. */
uniform vec3 uWaterSun;
uniform vec3 uWaterSky;
uniform vec3 uWaterGround;
/** The sky as the eye sees it, over the whole picture. */
uniform sampler2D uSkyPicture;
varying vec3 vWorld;
varying float vDepth;
varying float vSea;
${tiledNoiseGlsl(REPEAT)}
vec3 noised(vec2 p, int m) {
	return noisedIn(p, m, uNoiseTile);
}
float shows(float wavelength, float footprint) {
	return 1.0 - smoothstep(0.15, 0.35, footprint / wavelength);
}
vec3 sunLight() {
	return uWaterSun;
}
vec3 skyLight() {
	return uWaterSky;
}
vec3 ambientOn(vec3 n) {
	return mix(uWaterGround, uWaterSky, n.y * 0.5 + 0.5);
}
/**
 * The eye looks level, so what the water mirrors stands in the picture itself, as high over the
 * horizon as the water lies under it: the clouds and the far mountains come from there.
 */
vec3 mirrored(vec3 r) {
	vec3 sky = skyAt(r);
	vec4 at = projectionMatrix * viewMatrix * vec4(r, 0.0);
	if (at.w > 0.01) {
		vec2 uv = at.xy / at.w * 0.5 + 0.5;
		vec2 off = max(abs(uv - 0.5) - 0.46, 0.0) / 0.035;
		sky = mix(texture2D(uSkyPicture, clamp(uv, 0.004, 0.996)).rgb, sky, clamp(max(off.x, off.y), 0.0, 1.0));
	}
	return pow(max(sky, vec3(0.0)), vec3(2.2));
}
vec3 bedAt(vec2 p, float depth, float footprint) {
	return ${beds[part]};
}
${waterGlsl(kinds[part])}
/** The slope of the rings that rain draws where it falls, one drop at a time in each square of size metres. */
vec2 rings(vec2 p, float size, float seed, float pace) {
	vec2 cell = floor(p / size);
	vec2 off = vec2(hash(vec3(cell, seed)), hash(vec3(cell, seed + 1.0))) - 0.5;
	vec2 from = fract(p / size) - 0.5 - off * 0.35;
	float phase = fract(uTime * pace + hash(vec3(cell, seed + 2.0)));
	float away = length(from);
	return from * sin(away * 36.0 - phase * 26.0) * (1.0 - phase) * step(away, phase * 0.47);
}
#ifdef HOLED
/** Where a finer piece of the water lies: x and z from, x and z to. */
uniform vec4 uHole;
#endif
void main() {
	vec2 q = vWorld.xz + uOrigin;
	vec2 dx = dFdx(q);
	vec2 dy = dFdy(q);
	if (vDepth < 0.0) discard;
	#ifdef HOLED
	if (vWorld.x > uHole.x && vWorld.x < uHole.z && vWorld.z > uHole.y && vWorld.z < uHole.w) discard;
	#endif
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	float footprint = max(abs(dx.x) + abs(dy.x), abs(dx.y) + abs(dy.y));
	float gust = gustAt(q);
	Wet w;
	w.at = q;
	w.laid = q;
	w.dx = dx;
	w.dy = dy;
	w.under = uRain > 0.0
		? (rings(q, 1.5, 11.0, 0.72) * shows(0.5, footprint) + rings(q + vec2(0.83, 1.37), 2.4, 17.0, 0.58) * shows(0.8, footprint)) * 1.2 * uRain
		: vec2(0.0);
	${forces[part]}
	w.depth = vDepth;
	vec3 colour = pow(max(waterLit(w, view, dist, footprint, uGlint), vec3(0.0)), vec3(1.0 / 2.2));
	gl_FragColor = vec4(fogged(colour, dist, view), ${part === "river" ? "1.0 - vSea" : "1.0"});
}
`;

const linear = (c: readonly number[]) =>
	c.map((v) => Math.max(0, v) ** 2.2) as [number, number, number];

/** How far off the nearest water of each part is, metres; Infinity where there is none. */
export type WaterNear = Record<WaterPart, number>;

/** `picture`: the sky as last drawn for the whole picture (../sky/half.ts). */
export function createOpenWater(
	renderer: WebGLRenderer,
	shared: Record<string, { value: unknown }>,
	picture: Texture,
) {
	const waters = createSceneWaters(renderer);
	const own = {
		uTime: { value: 0 },
		uCam: { value: new Vector3() },
		uOrigin: { value: new Vector2() },
		uNoiseTile: { value: new Vector2() },
		uWaterSun: { value: new Vector3() },
		uWaterSky: { value: new Vector3() },
		uWaterGround: { value: new Vector3() },
		uSkyPicture: { value: picture },
	};
	const material = (part: WaterPart, hole?: { value: Vector4 }) =>
		new ShaderMaterial({
			uniforms: {
				...shared,
				...own,
				...waters.uniforms(kinds[part]),
				...(hole && { uHole: hole }),
			},
			defines: hole ? { HOLED: "" } : {},
			vertexShader: vertex,
			fragmentShader: waterFragment(part),
			// The river lies over the sea it runs into, thinning out.
			...(part === "river" && {
				transparent: true,
				polygonOffset: true,
				polygonOffsetFactor: -1,
				polygonOffsetUnits: -1,
			}),
		});
	const materials = { sea: material("sea"), river: material("river") };
	const holed: ShaderMaterial[] = [];
	return {
		materials,
		/** The sea again, but for `hole` (x and z from, x and z to), where a finer piece of it lies. */
		seaRound(hole: { value: Vector4 }) {
			const own = material("sea", hole);
			holed.push(own);
			return own;
		},
		/**
		 * With the scene's origin at `base` on the land (x and z), the eye at `eye` from there, `clock`
		 * seconds on.
		 */
		update(
			base: readonly [number, number],
			eye: readonly [number, number, number],
			clock: number,
			light: Atmosphere,
			near: WaterNear,
		) {
			const tile = base.map((v) => Math.floor(v / REPEAT)) as [number, number];
			const at = base.map((v, k) => v - tile[k]! * REPEAT) as [number, number];
			own.uTime.value = clock % 1e5;
			own.uNoiseTile.value.set(...tile);
			own.uOrigin.value.set(...at);
			own.uCam.value.set(at[0] + eye[0], eye[1], at[1] + eye[2]);
			// The scene's light comes for the screen, the sun's over the sky's: the two apart in linear light.
			const sky = linear(light.skyAmbient);
			const both = linear(
				light.skyAmbient.map(
					(v, i) => v + light.sunColour[i]! * light.sunStrength,
				),
			);
			own.uWaterSky.value.set(...sky);
			own.uWaterGround.value.set(...linear(light.groundAmbient));
			own.uWaterSun.value.set(
				both[0] - sky[0],
				both[1] - sky[1],
				both[2] - sky[2],
			);
			waters.move(kinds.sea, clock, near.sea);
			waters.move(kinds.river, clock, near.river);
		},
		dispose() {
			waters.dispose();
			for (const each of [materials.sea, materials.river, ...holed])
				each.dispose();
		},
	};
}
export type OpenWater = ReturnType<typeof createOpenWater>;
