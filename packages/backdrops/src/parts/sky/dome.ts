import { build, type Program } from "../backdrop-gl";
import type { Air } from "./air";
import { calmGlsl, MOON_HALO, type SkyState } from "./lamps";
import { many, manyGlsl, modelOf, planet, through } from "./model";

/**
 * The picture of the clear sky's light, half the dome for each lamp (it is the same to the lamp's
 * left and right): columns from the lamp's side round to the far one, rows closer together towards
 * the horizon. Four such pictures one over the other: the sun's, all but what the haze throws on
 * at the first turn, then that alone and without its direction (which the shader gives it for each
 * picture element, so the light round the sun is not blurred to the picture's elements); then the
 * moon's two.
 */
const WIDE = 96;
const HIGH = 48;
/** The whole sky as it comes out, all round and up, for whatever only needs its colour there: haze, water, glass. */
const MAP_WIDE = 256;
const MAP_HIGH = 64;

const header = `#version 300 es
precision highp float;
precision highp sampler2D;
`;
const vertex = `${header}
void main() {
	gl_Position = vec4(vec2(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID & 2) * 2 - 1)), 0.0, 1.0);
}`;
const vec3 = (c: readonly number[]) => `vec3(${c.join(", ")})`;

/** The sum of createModel's sky() (./model.ts), for each element of the picture. */
const domeFragment = `${header}
uniform sampler2D uThrough;
uniform sampler2D uMany;
/** The sines of the sun's height and the moon's. */
uniform vec2 uUp;
/** The eye's distance from the planet's middle, the height over which the haze thins, and the ozone. */
uniform vec3 uAt;
/** The haze: what it scatters, and all it takes of each colour. */
uniform vec4 uHazy;
out vec4 light;
const float RG = ${planet.ground}.0;
const float RT = ${planet.top}.0;
const vec3 BR = ${vec3(planet.rayleigh)};
const vec3 BO = ${vec3(planet.ozone)};
float toTop(float r, float mu) {
	return -r * mu + sqrt(max(0.0, r * r * (mu * mu - 1.0) + RT * RT));
}
vec3 table(sampler2D t, vec2 at) {
	vec2 size = vec2(textureSize(t, 0));
	return texture(t, (clamp(at, 0.0, 1.0) * (size - 1.0) + 0.5) / size).rgb;
}
vec3 lamp(float r, float mu) {
	float rho = sqrt(max(0.0, (r - RG) * (r + RG)));
	float over = (mu + rho / r + ${planet.edge}) / ${2 * planet.edge};
	if (over <= 0.0) return vec3(0.0);
	float longest = sqrt(RT * RT - RG * RG);
	return smoothstep(0.0, 1.0, over)
		* table(uThrough, vec2((toTop(r, mu) - RT + r) / (rho + longest - RT + r), rho / longest));
}
vec3 turnedOften(float high, float mu) {
	return table(uMany, vec2(${manyGlsl}, sqrt(max(high, 0.0) / ${many.high}.0)));
}
void main() {
	vec2 cell = floor(gl_FragCoord.xy);
	float layer = floor(cell.y / ${HIGH}.0);
	float lampUp = layer < 2.0 ? uUp.x : uUp.y;
	vec2 at = vec2(cell.x, mod(cell.y, ${HIGH}.0)) / ${`vec2(${WIDE - 1}.0, ${HIGH - 1}.0)`};
	float height = at.y * at.y * 1.5707963;
	float up = sin(height);
	float flatly = cos(height) * cos(3.14159265 * at.x);
	float lampFlat = sqrt(max(0.0, 1.0 - lampUp * lampUp));
	float facing = flatly * lampFlat + up * lampUp;
	float phase = 3.0 / (16.0 * 3.14159265) * (1.0 + facing * facing);
	bool haze = mod(layer, 2.0) > 0.5;
	float far = toTop(uAt.x, up);
	vec3 passed = vec3(1.0);
	vec3 sum = vec3(0.0);
	float from = 0.0;
	for (int k = 0; k < 32; k++) {
		float to = far * pow(float(k + 1) / 32.0, 2.0);
		float dt = to - from;
		float t = from + dt * 0.5;
		from = to;
		float r = sqrt(uAt.x * uAt.x + t * t + 2.0 * uAt.x * up * t);
		float high = r - RG;
		float mu = (lampFlat * flatly * t + lampUp * (uAt.x + up * t)) / r;
		vec3 clean = BR * exp(-high / ${planet.rayleighHeight}.0);
		float hazy = exp(-high / uAt.y);
		float ozone = max(0.0, 1.0 - abs(high - ${planet.ozoneAt}.0) / ${planet.ozoneHalf}.0) * uAt.z;
		vec3 takes = clean + uHazy.yzw * hazy + BO * ozone;
		vec3 q = exp(-takes * dt);
		vec3 piece = passed * (1.0 - q) / takes;
		float thrown = uHazy.x * hazy;
		sum += haze
			? piece * thrown * lamp(r, mu)
			: piece * (clean * phase * lamp(r, mu) + (clean + thrown) * turnedOften(high, mu));
		passed *= q;
	}
	light = vec4(sum, 1.0);
}`;

const names = [
	"uDome",
	"uLampSun",
	"uLampSunLow",
	"uLampMoon",
	"uLampMoonLit",
	"uLampMoonLight",
	"uLampGlow",
	"uLampDisc",
	"uLampAir",
	"uLampOver",
] as const;
export type SkyUniform = (typeof names)[number];
/** What skyGlsl reads. */
export const skyUniforms: readonly SkyUniform[] = names;
/** A state's numbers under the names skyGlsl knows them by. */
export function skyValues(
	state: SkyState,
): Record<Exclude<SkyUniform, "uDome">, number[]> {
	return {
		uLampSun: state.sun,
		uLampSunLow: state.sunLow,
		uLampMoon: state.moon,
		uLampMoonLit: state.moonLit,
		uLampMoonLight: state.moonLight,
		uLampGlow: state.glow,
		uLampDisc: state.sunDisc,
		uLampAir: [state.sunLight, state.air.g, state.dark, state.moonShows],
		uLampOver: [state.over.grey, state.over.mist, ...state.levels],
	};
}

/** Half the discs' width: some three times what they are, as large as such a picture needs them. */
const DISC = (0.75 * Math.PI) / 180;

/**
 * The sky itself, for the shader that draws it: `skyShown(d)`, its colour for the screen along d
 * (y up), and the two discs. Everything else takes `skyMapGlsl`.
 */
export const skyGlsl = /* glsl */ `
uniform sampler2D uDome;
uniform vec3 uLampSun;
uniform vec3 uLampSunLow;
uniform vec3 uLampMoon;
uniform vec3 uLampMoonLit;
uniform vec3 uLampMoonLight;
uniform vec3 uLampGlow;
uniform vec3 uLampDisc;
/** The sun's light on the air, how far the haze throws light on, the dark, and how plainly the moon shows. */
uniform vec4 uLampAir;
/** The cloud's grey and the mist, and what a closed sky is evened to, low down and overhead. */
uniform vec4 uLampOver;
${calmGlsl}
vec3 skyDome(float lamp, vec3 d, vec3 to, float halo) {
	float across = acos(clamp(dot(d.xz, to.xz) / max(length(d.xz) * length(to.xz), 1e-6), -1.0, 1.0)) / 3.14159265;
	float high = sqrt(asin(clamp(d.y, 0.0, 1.0)) / 1.5707963);
	vec2 at = vec2(across * ${WIDE - 1}.0 + 0.5, high * ${HIGH - 1}.0 + 0.5 + lamp * ${2 * HIGH}.0);
	const vec2 size = vec2(${WIDE}.0, ${4 * HIGH}.0);
	float c = dot(d, to);
	float g = uLampAir.y;
	float phase = 0.11936621 * (1.0 - g * g) * (1.0 + c * c) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));
	return texture(uDome, at / size).rgb + halo * phase * texture(uDome, (at + vec2(0.0, ${HIGH}.0)) / size).rgb;
}
vec3 skyClear(vec3 d) {
	vec3 x = uLampGlow * (1.0 + 0.8 * pow(1.0 - clamp(d.y, 0.0, 1.0), 3.0));
	if (uLampAir.x > 0.0) x += skyDome(0.0, d, uLampSunLow, 1.0) * uLampAir.x;
	if (uLampMoonLight.r > 0.0) x += skyDome(1.0, d, uLampMoon, ${MOON_HALO}) * uLampMoonLight;
	// All three by the strongest, so a sunset keeps its colour instead of going pale.
	vec3 c = pow(x / (1.0 + max(x.r, max(x.g, x.b))), vec3(1.0 / 2.2));
	float y = dot(c, vec3(0.3, 0.59, 0.11));
	return skyCalm(mix(c, y * vec3(0.72, 0.9, 1.38), 0.45 * uLampAir.z));
}
/** Greyed and evened by cloud, and whitened low down by mist. */
vec3 skyOver(vec3 c, float up) {
	float high = smoothstep(0.0, 0.6, up);
	float grey = uLampOver.x;
	float y = dot(c, vec3(0.3, 0.59, 0.11));
	float even = mix(y, mix(uLampOver.z, uLampOver.w, high), grey);
	c = mix(c, vec3(even), grey * (0.8 + 0.05 * high)) * (1.0 - grey * (0.18 + 0.12 * high));
	float white = min(0.86, dot(c, vec3(0.3, 0.59, 0.11)) * 1.08 + 0.08);
	return mix(c, vec3(white), uLampOver.y * 0.7 * (1.0 - high));
}
/** The sky's colour for the screen along d; below the horizon, the horizon's. */
vec3 skyShown(vec3 d) {
	if (d.y < 0.0) d = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, 1e-6));
	return skyOver(skyClear(d), d.y);
}
/** How much of the sun's disc (uLampDisc its colour) lies along d. */
float skySunDisc(vec3 d) {
	float away = length(cross(d, uLampSun)) + step(dot(d, uLampSun), 0.0) * 9.0;
	return (1.0 - smoothstep(${(DISC * 0.92).toFixed(5)}, ${(DISC * 1.05).toFixed(5)}, away)) * smoothstep(-0.004, 0.004, d.y) * step(0.01, uLampDisc.r);
}
float skyHash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float skyNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = p - i;
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), f.x), mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
/** The moon along d: its colour for the screen, and how much of it. A ball lit from where the sun is, with its dark plains. */
vec4 skyMoonDisc(vec3 d) {
	if (uLampAir.w <= 0.0 || dot(d, uLampMoon) < 0.99 || d.y < -0.004) return vec4(0.0);
	vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), uLampMoon));
	vec3 up = cross(uLampMoon, right);
	vec2 q = vec2(dot(d, right), dot(d, up)) / ${DISC.toFixed(6)};
	float away = dot(q, q);
	if (away >= 1.0) return vec4(0.0);
	vec3 n = q.x * right + q.y * up - sqrt(1.0 - away) * uLampMoon;
	float lit = smoothstep(-0.05, 0.12, dot(n, uLampMoonLit));
	// (Each finer noise lies turned, so that no grid shows.)
	float sea = 0.0;
	vec2 at = q * 1.7 + 7.3;
	float share = 0.55;
	for (int i = 0; i < 4; i++) {
		sea += share * skyNoise(at);
		at = mat2(0.8, 0.6, -0.6, 0.8) * at * 2.1 + 3.7;
		share *= 0.5;
	}
	float plains = 1.0 - 0.26 * smoothstep(0.42, 0.62, sea);
	vec3 face = vec3(0.86, 0.87, 0.9) * plains * (0.04 + 0.96 * lit) * mix(0.6, 1.0, smoothstep(0.0, 0.06, d.y));
	return vec4(face, smoothstep(1.0, 0.86, away) * uLampAir.w);
}
/** Both discs laid over the colour c for the screen. */
vec3 skyWithDiscs(vec3 c, vec3 d) {
	c = mix(c, max(c, uLampDisc), skySunDisc(d));
	vec4 moon = skyMoonDisc(d);
	return mix(c, max(c, moon.rgb), moon.a);
}
`;

/**
 * The same sky read off its map, for haze, land, water and glass: `skyAt(d)`, its colour along d
 * without the discs; below the horizon, the horizon's.
 */
export const skyMapGlsl = /* glsl */ `
uniform sampler2D uSkyMap;
vec3 skyAt(vec3 d) {
	float up = sqrt(clamp(d.y / max(length(d), 1e-6), 0.0, 1.0));
	return textureLod(uSkyMap, vec2(atan(d.x, 1e-6 - d.z) / 6.2831853, (up * ${MAP_HIGH - 1}.0 + 0.5) / ${MAP_HIGH}.0), 0.0).rgb;
}
`;

const mapFragment = `${header}
uniform bool uLinear;
out vec4 colour;
${skyGlsl}
void main() {
	float up = pow(floor(gl_FragCoord.y) / ${MAP_HIGH - 1}.0, 2.0);
	float around = gl_FragCoord.x / ${MAP_WIDE}.0 * 6.2831853;
	float flatly = sqrt(1.0 - up * up);
	vec3 c = skyShown(vec3(sin(around) * flatly, up, -cos(around) * flatly));
	colour = vec4(uLinear ? pow(c, vec3(2.2)) : c, 1.0);
}`;

/** Sets a program's sky (skyGlsl) to a state, the dome on the texture unit `unit`. */
export function setSky(
	gl: WebGL2RenderingContext,
	at: Program["at"],
	dome: WebGLTexture,
	state: SkyState,
	unit: number,
) {
	gl.activeTexture(gl.TEXTURE0 + unit);
	gl.bindTexture(gl.TEXTURE_2D, dome);
	gl.uniform1i(at.uDome ?? null, unit);
	for (const [name, value] of Object.entries(skyValues(state)))
		if (value.length === 4) gl.uniform4fv(at[name] ?? null, value);
		else gl.uniform3fv(at[name] ?? null, value);
	gl.activeTexture(gl.TEXTURE0);
}

/** A change of a lamp's height smaller than this (its sine; about 0.03 degrees) does not show. */
const STILL = 5e-4;

/**
 * Draws the sky's two pictures (see WIDE and MAP_WIDE) with WebGL2 alone, each only when what it
 * shows has changed. `linear`: the map in linear light instead of the screen's colours.
 */
export function createDome(gl: WebGL2RenderingContext, linear = false) {
	if (!gl.getExtension("EXT_color_buffer_float"))
		throw new Error("Backdrop unavailable: no float pictures");
	const dome = build(
		gl,
		vertex,
		domeFragment,
		[],
		["uThrough", "uMany", "uUp", "uAt", "uHazy"],
	);
	const whole = build(gl, vertex, mapFragment, [], ["uLinear", ...names]);
	const empty = gl.createVertexArray();
	const picture = (width: number, height: number, round = false) => {
		const texture = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height);
		for (const [name, value] of [
			[gl.TEXTURE_MIN_FILTER, gl.LINEAR],
			[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
			[gl.TEXTURE_WRAP_S, round ? gl.REPEAT : gl.CLAMP_TO_EDGE],
			[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
		] as const)
			gl.texParameteri(gl.TEXTURE_2D, name, value);
		return texture;
	};
	const framed = (texture: WebGLTexture) => {
		const frame = gl.createFramebuffer()!;
		gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			texture,
			0,
		);
		return frame;
	};
	gl.activeTexture(gl.TEXTURE0);
	const letThrough = picture(through.width, through.height);
	const again = picture(many.width, many.height);
	const domePicture = picture(WIDE, HIGH * 4);
	const map = picture(MAP_WIDE, MAP_HIGH, true);
	const domeFrame = framed(domePicture);
	const mapFrame = framed(map);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	gl.bindTexture(gl.TEXTURE_2D, null);
	let air: Air | undefined;
	let drawn: readonly [number, number] | undefined;
	let shown = "";
	function draw(frame: WebGLFramebuffer, width: number, height: number) {
		gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
		gl.viewport(0, 0, width, height);
		gl.bindVertexArray(empty);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}
	return {
		dome: domePicture,
		/** For skyMapGlsl's uSkyMap. */
		map,
		/** Brings the pictures up to date; says whether it drew, and so left WebGL's state changed. */
		update(state: SkyState) {
			const values = JSON.stringify([state.air, skyValues(state)]);
			if (values === shown) return false;
			shown = values;
			for (const off of [
				gl.DEPTH_TEST,
				gl.BLEND,
				gl.CULL_FACE,
				gl.SCISSOR_TEST,
				gl.STENCIL_TEST,
			])
				gl.disable(off);
			gl.colorMask(true, true, true, true);
			const model = modelOf(state.air);
			if (air !== state.air) {
				// (three.js may have left these turned on.)
				gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
				gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
				gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
				gl.activeTexture(gl.TEXTURE0);
				for (const [texture, size, data] of [
					[letThrough, through, model.letThrough],
					[again, many, model.again],
				] as const) {
					gl.bindTexture(gl.TEXTURE_2D, texture);
					gl.texSubImage2D(
						gl.TEXTURE_2D,
						0,
						0,
						0,
						size.width,
						size.height,
						gl.RGBA,
						gl.FLOAT,
						data,
					);
				}
			}
			const up = [state.sunLow[1], state.moon[1]] as const;
			if (
				air !== state.air ||
				!drawn ||
				Math.abs(up[0] - drawn[0]) > STILL ||
				Math.abs(up[1] - drawn[1]) > STILL
			) {
				air = state.air;
				drawn = up;
				gl.useProgram(dome.program);
				gl.activeTexture(gl.TEXTURE1);
				gl.bindTexture(gl.TEXTURE_2D, again);
				gl.activeTexture(gl.TEXTURE0);
				gl.bindTexture(gl.TEXTURE_2D, letThrough);
				gl.uniform1i(dome.at.uThrough!, 0);
				gl.uniform1i(dome.at.uMany!, 1);
				gl.uniform2f(dome.at.uUp!, up[0], up[1]);
				gl.uniform3f(
					dome.at.uAt!,
					model.eye,
					state.air.mieHeight / 1000,
					state.air.ozone,
				);
				const scatters = state.air.mie * 1000;
				gl.uniform4f(
					dome.at.uHazy!,
					scatters,
					...(state.air.mieAbsorb.map((v) => scatters + v * 1000) as [
						number,
						number,
						number,
					]),
				);
				draw(domeFrame, WIDE, HIGH * 4);
			}
			gl.useProgram(whole.program);
			gl.uniform1i(whole.at.uLinear!, linear ? 1 : 0);
			setSky(gl, whole.at, domePicture, state, 0);
			draw(mapFrame, MAP_WIDE, MAP_HIGH);
			gl.bindVertexArray(null);
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			return true;
		},
		dispose() {
			for (const { program } of [dome, whole]) gl.deleteProgram(program);
			for (const texture of [letThrough, again, domePicture, map])
				gl.deleteTexture(texture);
			for (const frame of [domeFrame, mapFrame]) gl.deleteFramebuffer(frame);
			gl.deleteVertexArray(empty);
		},
	};
}
