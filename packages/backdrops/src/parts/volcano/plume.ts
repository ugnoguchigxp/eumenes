import { buildLater, type Program } from "../backdrop-gl";
import { cloudWind, fullVertex } from "../clouds/volume";
import { smooth } from "../vector";
import { beatGlsl } from "./beat";
import { volcanoHeader } from "./glsl";
import type { Stage } from "./stages";
import type { Vent } from "./vents";

/** So many craters' smoke is drawn at most, the nearest ones': there are never more in one picture within its reach. */
const PLUMES = 10;
/** Metres from which on the smoke of a crater grows thinner, and where none is left: with the air between it is faint there anyway. */
const reach = [7000, 9500] as const;

/**
 * What rises from a crater at each stage: how wide against an eruption's column, how thick, how
 * white (steam) or grey (ash), and how strongly lava lights it from below.
 */
const smoke: Partial<
	Record<
		Stage,
		readonly [wide: number, thick: number, white: number, lit: number]
	>
> = {
	erupting: [1, 1, 0, 1],
	lake: [0.55, 0.4, 0.75, 0.55],
	cooling: [0.3, 0.6, 0.9, 0.12],
	steaming: [0.17, 0.9, 1, 0],
};
const smokes = ({ stage }: Vent) => smoke[stage] !== undefined;

const wind = (() => {
	const [x, z] = cloudWind;
	const l = Math.hypot(x, z);
	return `vec2(${(x / l).toFixed(5)}, ${(z / l).toFixed(5)})`;
})();

/**
 * Smoke bent over by the wind: its middle line climbs as the way downwind to the power of two
 * thirds (Briggs), and the column widens with the height it has gained. Its density is how deep in
 * the column a place lies, worn from outside by billows that go up with it (after Schneider's
 * Nubis, 2023); each pulse of the eruption goes up in it as a thicker puff. Lit by the sun through
 * itself, by the sky most at its edges, and by the lava from below. Under the bent column ash falls
 * in long thin veils; and by the craters the air itself is lit a little.
 */
const fragment = (air: string) => /* glsl */ `${volcanoHeader}
in vec2 vUv;
out vec4 colour;
/** The land already drawn, its distance in alpha. */
uniform sampler2D uScene;
uniform mat4 uSkyRay;
uniform vec3 uCam;
uniform float uTime;
/** Where along its first step each picture begins, so the steps' grain moves. */
uniform float uTurn;
uniform vec4 uVents[${PLUMES}];
uniform vec4 uSmoke[${PLUMES}];
/** How much of each is left at its distance, 0 to 1. */
uniform float uShown[${PLUMES}];
uniform int uCount;
uniform sampler3D uNoise;
uniform sampler3D uDetail;
${air}
${beatGlsl}
const vec2 WIND = ${wind};
/** Metres the middle line levels out at, and how fast the smoke goes along it, metres a second. */
const float TOP = 1500.0;
const float RISES = 15.0;
const vec3 LAVA = vec3(1.0, 0.27, 0.05);
float climbAt(float down) {
	return TOP * (1.0 - exp(-17.0 * pow(down, 0.6667) / TOP));
}
struct Column {
	/** How far from the middle line, over the column's half width there. */
	float out_;
	float wide;
	/** Metres downwind of the vent. */
	float down;
	/** Along the middle line, off it in the wind's plane, and across the wind: metres. */
	vec3 at;
	/** 0 in the creases between its billows, 1 on their crowns. */
	float crown;
};
Column columnAt(vec3 p) {
	Column c;
	c.down = dot(p.xz, WIND);
	float across = dot(p.xz, vec2(-WIND.y, WIND.x));
	// Off the middle line: from the chord between its points right under p and level with p.
	float s = max(c.down, 0.0);
	float rise = clamp(p.y, 0.0, TOP * 0.97);
	float climb = climbAt(s);
	float level = pow(-log(1.0 - rise / TOP) * TOP / 17.0, 1.5);
	float up = abs(p.y - climb);
	float aside = abs(c.down - level);
	float off = p.y > TOP * 0.97 ? up : up * aside / max(length(vec2(up, aside)), 1e-3);
	float share = up * up / max(up * up + aside * aside, 1e-3);
	s = mix(s, max(level, 0.0), share);
	climb = mix(climb, rise, share);
	if (p.y < 0.0) off = length(vec2(off, p.y));
	c.wide = 46.0 + 0.32 * climb + 0.05 * s;
	c.out_ = length(vec2(off, across)) / c.wide;
	c.at = vec3(length(vec2(s, climb)), p.y > climb ? off : -off, across);
	return c;
}
/** The smoke's density at p, metres from the vent, 0 to 1; below 0: outside, and so many metres from it at least. */
float smokeAt(vec3 p, vec4 vent, vec4 kind, float far, bool fine, out Column c) {
	c = columnAt(p / kind.x);
	c.at *= kind.x;
	c.wide *= kind.x;
	float gone = c.at.x;
	float puff = mix(beat(uTime - gone / RISES, vent.w), 0.62, max(smoothstep(300.0, 1900.0, gone), 1.0 - kind.w));
	c.out_ /= 0.78 + 0.42 * puff;
	if (c.out_ > 1.3) return -(c.out_ - 1.0) * c.wide;
	// Its billows are as large as the column is wide there: of the noise's sizes those that are.
	vec3 q = c.at - vec3(RISES * uTime, 0.0, 0.0);
	vec4 n = textureLod(uNoise, q / 900.0 + vent.w, max(0.0, log2(far / 16.0)));
	float billow = mix(mix(n.b, n.a, 0.75 * (1.0 - smoothstep(45.0, 130.0, c.wide))), n.g, smoothstep(140.0, 380.0, c.wide));
	c.crown = smoothstep(0.26, 0.72, billow);
	float inside = clamp((1.28 - c.out_) * 1.25, 0.0, 1.0);
	float worn = (1.0 - c.crown) * 0.78;
	float d = clamp((inside - worn) / (1.0 - worn) * 2.2, 0.0, 1.0);
	if (d <= 0.0) return 0.0;
	if (fine) {
		// Near by, small curls on the billows' skins.
		vec4 e = textureLod(uDetail, q / 230.0, max(0.0, log2(far / 7.0)));
		vec4 e2 = textureLod(uDetail, q / 61.0, max(0.0, log2(far / 2.0)));
		float curl = 1.0 - mix(e.g, 0.55 * e.g + 0.45 * e2.g, 1.0 - smoothstep(4.0, 9.0, far));
		d = clamp((d - curl * 0.5 * (1.0 - d)) / (1.0 - curl * 0.35), 0.0, 1.0);
	}
	// (Thinning out downwind, steam far sooner than ash; and clear just over the lava, where the fire stands.)
	// (None is left where the box it is looked for in ends.)
	return pow(d, 0.7) * exp(-max(c.down * kind.x, 0.0) / mix(6500.0, 520.0, kind.z)) * (1.0 - smoothstep(4500.0, 8600.0, c.down)) * smoothstep(40.0 * kind.x, 380.0 * kind.x, p.y) * (0.75 + 0.35 * puff);
}
void main() {
	ivec2 full = textureSize(uScene, 0);
	ivec2 middle = min(ivec2(gl_FragCoord.xy) * 3 + 1, full - 1);
	vec2 uv = (vec2(middle) + 0.5) / vec2(full);
	float scene = texelFetch(uScene, middle, 0).a;
	vec3 d = normalize((uSkyRay * vec4(uv * 2.0 - 1.0, 1.0, 1.0)).xyz);
	float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn);
	vec3 haze = hazeColour(d);
	vec3 sun = sunLight();
	// (Ash gives back the sky's light greyer than it came, thrown about in it many times.)
	vec3 above = mix(uSkyAmbient, vec3(dot(uSkyAmbient, vec3(0.3, 0.5, 0.2))), 0.6);
	float mu = max(dot(d, uSunDir), 0.0);
	float phase = 0.75 + 0.6 * mu * mu * mu * mu * mu * mu;
	/** Along the wind, up, and across it. */
	vec3 way = vec3(dot(d.xz, WIND), d.y, dot(d.xz, vec2(-WIND.y, WIND.x)));
	float through = 1.0;
	vec3 light = vec3(0.0);
	for (int v = 0; v < uCount; v++) {
		vec4 vent = uVents[v];
		vec4 kind = uSmoke[v];
		float shown = uShown[v];
		vec3 eye = uCam - vent.xyz;
		vec3 from = vec3(dot(eye.xz, WIND), eye.y, dot(eye.xz, vec2(-WIND.y, WIND.x)));
		// The box it lies in.
		vec3 low = vec3(-420.0, -60.0, -1500.0) * kind.x;
		vec3 high = vec3(9000.0, TOP + 1100.0, 1500.0) * kind.x;
		vec3 a = (low - from) / way;
		vec3 b = (high - from) / way;
		vec3 first = min(a, b);
		vec3 last = max(a, b);
		float t = max(max(first.x, max(first.y, first.z)), 0.0);
		float end = min(min(last.x, min(last.y, last.z)), min(scene, 30000.0));
		bool met = false;
		for (int i = 0; i < 72; i++) {
			if (t >= end || through < 0.03) break;
			vec3 p = eye + d * t;
			float far = max(t * 0.004, 1.5);
			Column c;
			float density = smokeAt(p, vent, kind, far, t < 4500.0, c);
			if (density < 0.0) {
				t += max(-density * 0.7, 12.0 * kind.x);
				continue;
			}
			float step_ = clamp(c.wide * 0.125, 6.0, 95.0) * (1.0 + t / 14000.0);
			if (!met) {
				t += step_ * jitter;
				met = true;
				continue;
			}
			// (Right before the eye it would be a blank wall: there it thins out.)
			density *= smoothstep(30.0, 800.0, t);
			if (density > 0.003) {
				// Towards the sun, and how much smoke lies that way.
				float before = 0.0;
				Column c2;
				for (int k = 1; k <= 2; k++) {
					float s = c.wide * (k == 1 ? 0.2 : 0.85);
					before += max(smokeAt(p + uSunDir * s, vent, kind, far * 2.0, false, c2), 0.0) * (k == 1 ? 1.4 : 4.2);
				}
				before *= kind.y;
				float sunlit = 0.72 * exp(-before) + 0.28 * exp(-before * 0.22);
				float edge = sqrt(clamp(c.out_, 0.0, 1.0));
				vec3 ash = mix(vec3(0.26, 0.247, 0.238), vec3(0.47, 0.46, 0.45), smoothstep(200.0, 3500.0, c.down));
				ash = mix(ash, vec3(0.74, 0.75, 0.77), kind.z);
				vec3 sky = mix(uGroundAmbient, above, smoothstep(-0.9, 0.9, c.at.y / c.wide)) * 1.35 * mix(0.35, 1.0, edge) * mix(mix(1.0, 0.42, density), 1.12, c.crown);
				vec3 lit = ash * (sun * sunlit * phase * 1.55 + sky);
				// The lava lights it from below, deepest where it is thin (Schneider's inner glow).
				float up = length(p * vec3(1.0, 0.8, 1.0)) / kind.x;
				float reached = pow(max(1.0 - up / 1500.0, 0.0), 9.0);
				lit += LAVA * kind.w * beat(uTime - up / 340.0, vent.w) * reached * mix(1.5, 0.55, density) * 1.15;
				float fog = 1.0 - exp(-airDepth(uCam, d, t));
				lit = mix(lit, haze, fog);
				float passed = exp(-density * 8.5 / c.wide * kind.y * shown * step_);
				light += through * (1.0 - passed) * lit;
				through *= passed;
			}
			t += step_;
		}
		if (kind.w > 0.9) {
			// Ash falling from under the bent column: three veils side by side, thin, streaked, drifting on.
			for (int k = -1; k <= 1; k++) {
				float over = float(k) * 170.0;
				float at = (over - from.z) / way.z;
				if (at <= 0.0 || at >= scene || at > 26000.0) continue;
				vec3 p = from + way * at;
				float falls = climbAt(max(p.x, 0.0)) - p.y;
				if (p.x < 200.0 || p.x > 6000.0 || falls < 0.0 || p.y < -900.0) continue;
				// (Fallen that far, the wind has carried it on.)
				float lane = p.x - falls * 0.42;
				float streak = textureLod(uNoise, vec3((lane - RISES * 0.6 * uTime) / 2100.0, p.y / 9000.0 + uTime * 0.0013, 0.37 * float(k) + vent.w), 0.0).b;
				streak = smoothstep(0.32, 0.78, streak);
				float thick = 0.24 * streak * smoothstep(200.0, 900.0, lane) * (1.0 - smoothstep(2200.0, 5200.0, lane)) * smoothstep(0.0, 260.0, falls) * exp(-falls / 1500.0);
				// Seen edge on it would be a wall: no thicker than so.
				thick *= min(1.0 / max(abs(way.z), 0.22), 3.0) * smoothstep(0.12, 0.4, abs(way.z));
				float passed = exp(-thick * shown);
				vec3 lit = vec3(0.30, 0.285, 0.275) * (sun * 0.7 * phase + uSkyAmbient * 1.1);
				lit = mix(lit, haze, 1.0 - exp(-airDepth(uCam, d, at)));
				light += through * (1.0 - passed) * lit;
				through *= passed;
			}
		}
		if (kind.w > 0.0) {
			// The air round the lava scatters its light: as from one point a little over it, all along the ray.
			vec3 to = vec3(0.0, 70.0, 0.0) - eye;
			float on = dot(to, d);
			float off = sqrt(max(dot(to, to) - on * on, 3600.0));
			float all = (atan((min(scene, 40000.0) - on) / off) + atan(on / off)) / off;
			float seen = exp(-airDepth(uCam, d, max(on, 0.0)));
			light += LAVA * vec3(1.0, 1.1, 1.3) * kind.w * shown * all * seen * mix(0.6, 3.6, uNight) * mix(0.8, 1.0, beat(uTime, vent.w)) * mix(1.0, through, 0.6);
		}
	}
	colour = vec4(light, through);
}
`;

type Noises = { shape: WebGLTexture | null; detail: WebGLTexture | null };

/**
 * The craters' smoke, drawn into the picture the clouds' own would be (../clouds/march.ts): a third
 * as large as the scene, its light, and in alpha the share of what is behind it that shows. `air`:
 * the light it stands in, as the clouds' march takes it; `noises`: the clouds'.
 */
export function createPlumes(
	gl: WebGL2RenderingContext,
	{
		air,
		airUniforms,
		noises,
	}: { air: string; airUniforms: readonly string[]; noises: Noises },
) {
	const plume = buildLater(gl, fullVertex, fragment(air), [
		"uScene",
		"uSkyRay",
		"uCam",
		"uTime",
		"uTurn",
		"uVents",
		"uSmoke",
		"uShown",
		"uCount",
		"uNoise",
		"uDetail",
		...airUniforms,
	]);
	const empty = gl.createVertexArray();
	const frame = gl.createFramebuffer();
	let turn = 0;
	return {
		draw(
			vents: readonly Vent[],
			view: {
				/** From a point of the picture to its ray; the eye, as the vents are counted. */
				ray: Float32Array;
				eye: readonly [number, number, number];
				seconds: number;
				/** One picture that stays: its steps begin at the same place every time. */
				still: boolean;
				/** The land, its distance in alpha, and its size. */
				scene: WebGLTexture | null;
				width: number;
				height: number;
				/** Where it goes. */
				onto: WebGLTexture | null;
				light: (at: Program["at"]) => void;
			},
		) {
			const { at, program } = plume.now;
			const near = vents
				.filter((vent) => smokes(vent) && vent.off < reach[1])
				.slice(0, PLUMES);
			gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
			gl.framebufferTexture2D(
				gl.FRAMEBUFFER,
				gl.COLOR_ATTACHMENT0,
				gl.TEXTURE_2D,
				view.onto,
				0,
			);
			gl.viewport(0, 0, Math.ceil(view.width / 3), Math.ceil(view.height / 3));
			gl.disable(gl.DEPTH_TEST);
			gl.disable(gl.CULL_FACE);
			gl.disable(gl.BLEND);
			gl.useProgram(program);
			gl.bindVertexArray(empty);
			view.light(at);
			for (const [unit, name, target, texture] of [
				[2, "uNoise", gl.TEXTURE_3D, noises.shape],
				[8, "uDetail", gl.TEXTURE_3D, noises.detail],
				[0, "uScene", gl.TEXTURE_2D, view.scene],
			] as const) {
				gl.activeTexture(gl.TEXTURE0 + unit);
				gl.bindTexture(target, texture);
				gl.uniform1i(at[name]!, unit);
			}
			gl.uniformMatrix4fv(at.uSkyRay!, false, view.ray);
			gl.uniform3fv(at.uCam!, view.eye);
			gl.uniform1f(at.uTime!, view.seconds);
			turn = view.still ? 0 : (turn + 0.618034) % 1;
			gl.uniform1f(at.uTurn!, turn);
			gl.uniform1i(at.uCount!, near.length);
			if (near.length) {
				gl.uniform4fv(
					at.uVents!,
					near.flatMap(({ x, y, z, own }) => [x, y, z, own]),
				);
				gl.uniform4fv(
					at.uSmoke!,
					near.flatMap(({ stage }) => [...smoke[stage]!]),
				);
				gl.uniform1fv(
					at.uShown!,
					near.map(({ off }) => 1 - smooth(reach[0], reach[1], off)),
				);
			}
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		},
		dispose() {
			plume.dispose();
			gl.deleteVertexArray(empty);
			gl.deleteFramebuffer(frame);
		},
	};
}
