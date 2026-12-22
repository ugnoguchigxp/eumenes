import {
	Camera,
	HalfFloatType,
	LinearFilter,
	Matrix4,
	RGFormat,
	Vector2,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import { LAMPS, lampWaterGlsl } from "./lamps";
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
const BEAMS = 0.0017;
/** None of it this near: a lamp at the eye's side would only grey the picture. */
const CLEAR = [2, 6] as const;

/**
 * `beamAt(far)`: the lamps' light that the water between the eye and there turns to the eye, their
 * beams. `shaftAt(far)`: how much of the sunlight comes to the water between the eye and what this
 * picture element shows `far` metres off, 1 on the average: the light webs drawn out into shafts,
 * and the shadows across them.
 */
export const shaftsGlsl = /* glsl */ `
uniform sampler2D uShafts;
uniform float uShaftsOn;
uniform vec2 uPicture;
vec2 shaftSlice(vec2 at, int k) {
	vec2 tile = vec2(float(k % ${ACROSS}), float(k / ${ACROSS})) * vec2(${f(WIDE)}, ${f(HIGH)});
	return textureLod(uShafts, (tile + clamp(at, vec2(0.5), vec2(${f(WIDE - 0.5)}, ${f(HIGH - 0.5)}))) / vec2(${f(WIDE * ACROSS)}, ${f(HIGH * DOWN)}), 0.0).rg;
}
vec2 shaftsTo(float far) {
	if (uShaftsOn < 0.5) return vec2(1.0, 0.0);
	float k = log(max(far, ${f(NEAR)}) / ${f(NEAR)}) / ${f(GROWS)} - 1.0;
	if (k <= -1.0) return vec2(1.0, 0.0);
	vec2 at = gl_FragCoord.xy / uPicture * vec2(${f(WIDE)}, ${f(HIGH)});
	int near = int(clamp(floor(k), 0.0, ${f(SLICES - 1)}));
	vec2 first = shaftSlice(at, near);
	if (k < 0.0) return mix(vec2(1.0, 0.0), first, k + 1.0);
	return mix(first, shaftSlice(at, min(near + 1, ${SLICES - 1})), clamp(k - float(near), 0.0, 1.0));
}
float shaftAt(float far) { return shaftsTo(far).x; }
vec3 beamAt(float far) { return vec3(0.3, 0.72, 0.9) * shaftsTo(far).y; }
`;

/**
 * The sunlight in the water before the eye: first how much of it comes to each box, through the
 * light webs and past the shadows, then all the boxes from the eye to each, the nearer the more.
 */
export function createShafts(
	renderer: WebGLRenderer,
	/** The webs', the sun's shadow's and the lamps' uniforms, and uEye, uSunWater, uVeil, uSees. */
	given: Record<string, { value: unknown }>,
) {
	const camera = new Camera();
	const target = () =>
		new WebGLRenderTarget(WIDE * ACROSS, HIGH * DOWN, {
			format: RGFormat,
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
uniform vec3 uSees;
uniform float uLamps;
uniform vec3 uLampAt[${LAMPS}];
uniform vec3 uLampAim[${LAMPS}];
uniform vec3 uLampColour[${LAMPS}];
uniform vec3 uLampShape[${LAMPS}];
${websGlsl}
${lampWaterGlsl}
out vec4 light;
float openAt(vec3 world) {
	if (uShadowStrength <= 0.01) return 1.0;
	vec3 q = (uShadowMatrix * vec4(world, 1.0)).xyz * 0.5 + 0.5;
	if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 1.0;
	return 1.0 - uShadowStrength * uShadows * (1.0 - texture(uShadowMap, q));
}
/** The lamps' light in the water at a place this far from the eye. */
float lampsIn(vec3 world, float far) {
	float sum = 0.0;
	for (int i = 0; i < ${LAMPS}; i++) {
		// The broad ones would only grey all the water: the beams of the narrow ones show.
		if (uLampShape[i].x < 0.95) continue;
		vec3 to = world - uLampAt[i];
		float r = dot(to, uLampAim[i]);
		if (r <= 0.0) continue;
		// The same light through every cut across it: the wider the beam has grown, the fainter.
		vec3 off = to - uLampAim[i] * r;
		float wide = 0.3 + 0.062 * r;
		sum += uLampColour[i].g * exp(-dot(off, off) / (wide * wide)) / (wide * wide) * exp(-uSees.g * lampWater(r + far));
	}
	return sum;
}
void main() {
${place}
	vec2 ndc = (vec2(own) + 0.5) / vec2(${f(WIDE)}, ${f(HIGH)}) * 2.0 - 1.0;
	vec4 end = uInverse * vec4(ndc, 1.0, 1.0);
	vec3 way = normalize(end.xyz / end.w - uEye);
	float from = slice == 0 ? 0.0 : ${f(NEAR)} * exp(${f(GROWS)} * float(slice));
	float to = ${f(NEAR)} * exp(${f(GROWS)} * float(slice + 1));
	float sum = 0.0;
	float lamps = 0.0;
	for (int i = 0; i < 4; i++) {
		float far = mix(from, to, (float(i) + 0.5) * 0.25);
		vec3 world = uEye + way * far;
		if (world.y >= 0.0) { sum += 1.0; continue; }
		if (uLamps > 0.02 && far > ${f(CLEAR[0])}) lamps += lampsIn(world, far) * smoothstep(${f(CLEAR[0])}, ${f(CLEAR[1])}, far);
		if (uCaustics <= 0.01) { sum += 1.0; continue; }
		sum += mix(1.0, causticAt(world) * openAt(world), exp(uVeil * world.y / uSunWater.y));
	}
	light = vec4(sum * 0.25, lamps * 0.25 * (to - from) * ${f(BEAMS)}, 0.0, 1.0);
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
	float beams = 0.0;
	float from = 0.0;
	for (int k = 0; k <= slice; k++) {
		float to = ${f(NEAR)} * exp(${f(GROWS)} * float(k + 1));
		// The green and the blue of the ordinary water fade by about this much a metre.
		float w = exp(-0.06 * from) - exp(-0.06 * to);
		vec2 box = texelFetch(uBoxes, own + ivec2(k % ${ACROSS}, k / ${ACROSS}) * ivec2(${WIDE}, ${HIGH}), 0).rg;
		sum += w * box.x;
		beams += box.y;
		all += w;
		from = to;
	}
	light = vec4(sum / all, beams, 0.0, 1.0);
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
		 * Works the shafts and beams out for the view whose inverse is given; `sun`: how much of the light
		 * webs there is; `on` false: even light and no beams.
		 */
		draw(view: Matrix4, sun: number, on: boolean) {
			caustics.value = sun;
			uniforms.uShaftsOn.value = on ? 1 : 0;
			if (!on) return;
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
