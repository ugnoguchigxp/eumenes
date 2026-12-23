import {
	Camera,
	HalfFloatType,
	LinearFilter,
	Matrix4,
	RedFormat,
	Vector2,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import { LAMPS } from "./lamps";
import { fullPass, websGlsl } from "./webs";

/** The view cut into boxes: so many across and up, and so many slices going away, laid side by side in one picture. */
const WIDE = 240;
const HIGH = 135;
const ACROSS = 6;
const DOWN = 4;
const SLICES = ACROSS * DOWN;
/** The slices end from the nearest to the farthest of these metres, each longer than the last by the same share. */
const NEAR = 0.5;
const FAR = 80;
const f = (x: number) => x.toFixed(6);
const GROWS = Math.log(FAR / NEAR) / SLICES;

/** How much of the lamps' light the water before them turns to the eye, a metre of it. */
const BEAMS = 0.00102;
/** None of it this near: a lamp at the eye's side would only grey the picture. */
const CLEAR = [2, 6] as const;
/**
 * Metres out from the lamp at which a beam has faded to half. Far out the eye sees much of it in
 * little of the picture: fading all along it keeps it from ending in a blunt tip in open water.
 */
const FADED = 17;
/**
 * The two swinging spots' beams, the last two lamps, seen as a thin bright core in a faint skirt:
 * the radius of each at the lamp and how much it grows each metre out. The skirt is as wide as the
 * cone of full light (5 degrees), the core a little over a quarter of that: the screen's curve
 * lifts what is faint, and a brighter skirt would read as one broad band; a thinner, brighter core
 * as a cross of two rods where the two meet.
 */
const SPOTS = LAMPS - 2;
const CORE = [0.06, 0.024] as const;
const SKIRT = [0.3, 0.087] as const;
/** The share of the light that is in the core. */
const CORED = 0.6;

/**
 * `beamAt(way, far)`: the spots' light that the water turns to the eye along `way` as far as `far`
 * metres, their beams: worked out from where the view passes nearest each beam's middle.
 * `shaftAt(far)`: how much of the sunlight comes to the water between the eye and what this
 * picture element shows `far` metres off, 1 on the average: the light webs drawn out into shafts,
 * and the shadows across them.
 */
export const shaftsGlsl = /* glsl */ `
uniform sampler2D uShafts;
uniform float uShaftsOn;
uniform vec2 uPicture;
float shaftSlice(vec2 at, int k) {
	vec2 tile = vec2(float(k % ${ACROSS}), float(k / ${ACROSS})) * vec2(${f(WIDE)}, ${f(HIGH)});
	return textureLod(uShafts, (tile + clamp(at, vec2(0.5), vec2(${f(WIDE - 0.5)}, ${f(HIGH - 0.5)}))) / vec2(${f(WIDE * ACROSS)}, ${f(HIGH * DOWN)}), 0.0).r;
}
float shaftAt(float far) {
	if (uShaftsOn < 0.5) return 1.0;
	float k = log(max(far, ${f(NEAR)}) / ${f(NEAR)}) / ${f(GROWS)} - 1.0;
	if (k <= -1.0) return 1.0;
	vec2 at = gl_FragCoord.xy / uPicture * vec2(${f(WIDE)}, ${f(HIGH)});
	int near = int(clamp(floor(k), 0.0, ${f(SLICES - 1)}));
	float first = shaftSlice(at, near);
	if (k < 0.0) return mix(1.0, first, k + 1.0);
	return mix(first, shaftSlice(at, min(near + 1, ${SLICES - 1})), clamp(k - float(near), 0.0, 1.0));
}
vec3 beamAt(vec3 way, float far) {
	if (uLamps <= 0.02) return vec3(0.0);
	float sum = 0.0;
	for (int i = ${SPOTS}; i < ${LAMPS}; i++) {
		vec3 from = uEye - uLampAt[i];
		vec3 aim = uLampAim[i];
		float b = dot(way, aim);
		float across = max(1.0 - b * b, 1e-4);
		// Where the view passes nearest the beam: t metres from the eye, s metres out from the lamp.
		float t = (b * dot(from, aim) - dot(from, way)) / across;
		float s = dot(from + way * t, aim);
		if (t <= ${f(CLEAR[0])} || s <= 0.0) continue;
		vec3 off = from + way * t - aim * s;
		float d2 = dot(off, off);
		float core = ${f(CORE[0])} + ${f(CORE[1])} * s;
		float skirt = ${f(SKIRT[0])} + ${f(SKIRT[1])} * s;
		// The same light through every cut across it, gathered all along the view's way through it.
		float lit = ${f(CORED)} * exp(-d2 / (core * core)) / core + ${f(1 - CORED)} * exp(-d2 / (skirt * skirt)) / skirt;
		// Looked at along its length there is more of it, up to five times.
		float slant = max(sqrt(across), 0.2);
		// What stands before the beam hides it; none above the water.
		float before = smoothstep(-1.4, 1.4, (far - t) * slant / core);
		float under = 1.0 - smoothstep(-0.5, 0.0, uEye.y + way.y * t);
		sum += uLampColour[i].g * lit * ${f(Math.sqrt(Math.PI))} / slant * before * under
			* smoothstep(${f(CLEAR[0])}, ${f(CLEAR[1])}, t) * smoothstep(0.5, 4.0, s) / (1.0 + s * s / ${f(FADED * FADED)}) * exp(-uSees.g * lampWater(s + t));
	}
	return vec3(0.3, 0.72, 0.9) * sum * ${f(BEAMS)};
}
`;

/**
 * The sunlight in the water before the eye: first how much of it comes to each box, through the
 * light webs and past the shadows, then all the boxes from the eye to each, the nearer the more.
 */
export function createShafts(
	renderer: WebGLRenderer,
	/** The webs' and the sun's shadow's uniforms, and uEye, uSunWater, uVeil. */
	given: Record<string, { value: unknown }>,
) {
	const camera = new Camera();
	const target = () =>
		new WebGLRenderTarget(WIDE * ACROSS, HIGH * DOWN, {
			format: RedFormat,
			type: HalfFloatType,
			minFilter: LinearFilter,
			magFilter: LinearFilter,
			depthBuffer: false,
			stencilBuffer: false,
		});
	const boxes = target();
	const summed = target();
	const inverse = { value: new Matrix4() };
	const caustics = { value: 0 };
	const place = /* glsl */ `
	ivec2 at = ivec2(gl_FragCoord.xy);
	ivec2 tile = at / ivec2(${WIDE}, ${HIGH});
	int slice = tile.x + tile.y * ${ACROSS};
	ivec2 own = at - tile * ivec2(${WIDE}, ${HIGH});
`;
	const fill = fullPass(
		/* glsl */ `
uniform vec3 uEye;
uniform vec3 uSunWater;
uniform float uVeil;
uniform mat4 uInverse;
uniform sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowStrength;
uniform float uShadows;
uniform float uCaustics;
${websGlsl}
out vec4 light;
float openAt(vec3 world) {
	if (uShadowStrength <= 0.01) return 1.0;
	vec3 q = (uShadowMatrix * vec4(world, 1.0)).xyz * 0.5 + 0.5;
	if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 1.0;
	return 1.0 - uShadowStrength * uShadows * (1.0 - texture(uShadowMap, q));
}
void main() {
${place}
	vec2 ndc = (vec2(own) + 0.5) / vec2(${f(WIDE)}, ${f(HIGH)}) * 2.0 - 1.0;
	vec4 end = uInverse * vec4(ndc, 1.0, 1.0);
	vec3 way = normalize(end.xyz / end.w - uEye);
	float from = slice == 0 ? 0.0 : ${f(NEAR)} * exp(${f(GROWS)} * float(slice));
	float to = ${f(NEAR)} * exp(${f(GROWS)} * float(slice + 1));
	float sum = 0.0;
	for (int i = 0; i < 4; i++) {
		vec3 world = uEye + way * mix(from, to, (float(i) + 0.5) * 0.25);
		if (world.y >= 0.0) { sum += 1.0; continue; }
		sum += mix(1.0, causticAt(world) * openAt(world), exp(uVeil * world.y / uSunWater.y));
	}
	light = vec4(sum * 0.25, 0.0, 0.0, 1.0);
}
`,
		{ ...given, uInverse: inverse, uCaustics: caustics },
	);
	const add = fullPass(
		/* glsl */ `
uniform sampler2D uBoxes;
out vec4 light;
void main() {
${place}
	float sum = 0.0;
	float all = 0.0;
	float from = 0.0;
	for (int k = 0; k <= slice; k++) {
		float to = ${f(NEAR)} * exp(${f(GROWS)} * float(k + 1));
		// The green and the blue of the ordinary water fade by about this much a metre.
		float w = exp(-0.06 * from) - exp(-0.06 * to);
		sum += w * texelFetch(uBoxes, own + ivec2(k % ${ACROSS}, k / ${ACROSS}) * ivec2(${WIDE}, ${HIGH}), 0).r;
		all += w;
		from = to;
	}
	light = vec4(sum / all, 0.0, 0.0, 1.0);
}
`,
		{ uBoxes: { value: boxes.texture } },
	);
	const uniforms = {
		uShafts: { value: summed.texture },
		uShaftsOn: { value: 0 },
		uPicture: { value: new Vector2(1, 1) },
	};
	return {
		uniforms,
		/**
		 * Works the shafts out for the view whose inverse is given; `sun`: how much of the light webs
		 * there is; with none the light is even.
		 */
		draw(view: Matrix4, sun: number) {
			caustics.value = sun;
			const shafted = sun > 0.01;
			uniforms.uShaftsOn.value = shafted ? 1 : 0;
			if (!shafted) return;
			inverse.value.copy(view);
			const before = renderer.getRenderTarget();
			renderer.setRenderTarget(boxes);
			renderer.render(fill.scene, camera);
			renderer.setRenderTarget(summed);
			renderer.render(add.scene, camera);
			renderer.setRenderTarget(before);
		},
		dispose() {
			boxes.dispose();
			summed.dispose();
			fill.dispose();
			add.dispose();
		},
	};
}
