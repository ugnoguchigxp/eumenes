import { build, createRandom } from "../backdrop-gl";
import type { Rgb, Vec3 } from "./air";
import type { SkyState } from "./lamps";

/** The colour of a star's light by its heat, calmed: from pale orange to pale blue. */
export const heats: readonly Rgb[] = [
	[1, 0.72, 0.52],
	[1, 0.84, 0.68],
	[1, 0.94, 0.85],
	[0.95, 0.96, 1],
	[0.8, 0.88, 1],
	[0.69, 0.8, 1],
];

/** Stars all round: `towards`, three numbers each, and `look`, a colour and what `bright` made of an even roll. */
export type StarField = { towards: Float32Array; look: Float32Array };
/**
 * The same stars for the same seed. `band`: more of them near the plane square to `pole`, as in
 * the galaxy's; `share` of the others are left out elsewhere.
 */
export function starField(
	seed: number,
	count: number,
	bright: (roll: number) => number,
	band?: { pole: Vec3; width: number; share: number },
): StarField {
	const random = createRandom(seed);
	const towards = new Float32Array(count * 3);
	const look = new Float32Array(count * 4);
	for (let i = 0; i < count; i++) {
		let at: Vec3;
		let kept: boolean;
		do {
			const z = random() * 2 - 1;
			const a = random() * Math.PI * 2;
			const flat = Math.sqrt(1 - z * z);
			at = [flat * Math.cos(a), flat * Math.sin(a), z];
			kept = true;
			if (band) {
				const [x, y, w] = band.pole;
				const across = (at[0] * x + at[1] * y + at[2] * w) / band.width;
				kept = random() >= band.share * (1 - Math.exp(-across * across));
			}
		} while (!kept);
		towards.set(at, i * 3);
		const heat = heats[Math.min(5, Math.floor(random() ** 0.8 * 6))]!;
		look.set([...heat, bright(random())], i * 4);
	}
	return { towards, look };
}

/** How a star is drawn: a soft point, larger and brighter the brighter it is, from `least` by `more`. */
export const starLook = /* glsl */ `
float starSize(float bright, float least, float more) {
	return least + more * smoothstep(0.25, 1.3, bright);
}
vec3 starShade(vec3 heat, float bright, float least, float more) {
	return heat * (least + more * bright);
}
float starSoft(vec2 at) {
	return 1.0 - smoothstep(0.12, 0.5, length(at - 0.5));
}
`;

/** The stars over the land, brightest first. As many of each magnitude as the real sky has (9000 down to 6.5), and on to 7.2. */
const COUNT = 20000;
let over: (StarField & { magnitudes: Float32Array }) | undefined;
export function landStars() {
	if (over) return over;
	const pole: Vec3 = [0.4476, 0.3481, 0.8237];
	const { towards, look } = starField(
		23,
		COUNT,
		(roll) =>
			Math.max(-1.4, (Math.log10(Math.max(1e-9, roll) * COUNT) - 0.7) / 0.5),
		{ pole, width: 0.22, share: 0.6 },
	);
	const order = Array.from({ length: COUNT }, (_, i) => i).sort(
		(a, b) => look[a * 4 + 3]! - look[b * 4 + 3]!,
	);
	const sorted = {
		towards: new Float32Array(COUNT * 3),
		look: new Float32Array(COUNT * 4),
		magnitudes: new Float32Array(COUNT),
	};
	order.forEach((from, to) => {
		sorted.towards.set(towards.subarray(from * 3, from * 3 + 3), to * 3);
		sorted.look.set(look.subarray(from * 4, from * 4 + 4), to * 4);
		sorted.magnitudes[to] = look[from * 4 + 3]!;
	});
	over = sorted;
	return sorted;
}
/** How many of them, from the brightest, are seen at all against a sky. */
export function starsSeen(state: SkyState) {
	const { magnitudes } = landStars();
	if (state.over.cloud >= 1) return 0;
	let low = 0;
	let high = COUNT;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (magnitudes[middle]! < state.limit + 0.3) low = middle + 1;
		else high = middle;
	}
	return low;
}

/**
 * The stars over the land (GLSL ES 3.00). `uStarLook`: from the world's directions to the picture;
 * `uStarSky`: the faintest magnitude seen, how fast the air hides them towards the horizon, the
 * share not under cloud, and the running seconds (0: they do not twinkle); `uStarSize`: picture
 * elements to one of a picture 1080 high. `open` gives `float skyOpen(vec3 d, vec2 at)`: how much
 * of a star's light gets past what the scene drew before it, `at` running from 0 to 1 over the
 * picture.
 */
export const starVertex = (
	open = "float skyOpen(vec3 d, vec2 at) { return 1.0; }",
) => /* glsl */ `precision highp float;
precision highp sampler2D;
in vec3 towards;
in vec4 look;
uniform mat4 uStarLook;
uniform vec4 uStarSky;
uniform vec3 uStarMoon;
uniform float uStarSize;
out vec3 vShade;
${starLook}
${open}
void main() {
	// Out of the picture unless it is seen.
	gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
	gl_PointSize = 1.0;
	vShade = vec3(0.0);
	vec4 at = uStarLook * vec4(towards, 1.0);
	if (towards.y <= 0.0 || at.w <= 0.0 || dot(towards, uStarMoon) > 0.99991) return;
	// How much air lies that way, the zenith's being 1 (Rozenberg).
	float air = 1.0 / (towards.y + 0.025 * exp(-11.0 * towards.y));
	float seen = smoothstep(uStarSky.x + 0.3, uStarSky.x - 0.7, look.w + uStarSky.y * (air - 1.0)) * uStarSky.z;
	if (seen <= 0.0) return;
	float bright = pow(10.0, -0.14 * (look.w - 1.0));
	float own = fract(look.w * 91.7 + towards.x * 37.1);
	bright *= 1.0 + 0.3 * sin(uStarSky.w * (5.0 + 6.0 * own) + own * 40.0) * clamp(air / 8.0, 0.08, 1.0);
	vec2 screen = at.xy / at.w * 0.5 + 0.5;
	seen *= skyOpen(towards, screen);
	vShade = starShade(look.rgb, bright, 0.8, 1.0) * seen * exp(-0.06 * (air - 1.0));
	gl_PointSize = max(2.0, starSize(bright, 2.7, 2.4) * uStarSize);
	// At the far end of the depth: whatever stands before the sky hides them.
	gl_Position = vec4(at.xy, at.w, at.w);
}`;
/** `linear`: for a picture in linear light. The picture's alpha stays as it is. */
export const starFragment = (
	linear = false,
) => /* glsl */ `precision highp float;
in vec3 vShade;
out vec4 colour;
${starLook}
void main() {
	float soft = starSoft(gl_PointCoord);
	colour = vec4(${linear ? "pow(min(vShade, vec3(1.25)), vec3(2.2)) * 1.4 * soft" : "vShade * soft"}, 0.0);
}`;
/** The numbers for uStarSky and uStarMoon. */
export function starValues(state: SkyState, seconds: number, still: boolean) {
	return {
		uStarSky: [
			state.limit,
			0.12 +
				1.1 * (state.air.mie + state.air.mieAbsorb[1]) * state.air.mieHeight,
			1 - state.over.cloud,
			// (Wound back, so that the numbers stay fine.)
			still ? 0 : seconds % 3600,
		],
		uStarMoon: state.moonShows > 0 ? [...state.moon] : [0, -1, 0],
	};
}

/** Draws the stars with WebGL2 alone into the picture bound now, over its sky, in linear light. */
export function createStars(gl: WebGL2RenderingContext) {
	const version = "#version 300 es\n";
	const { program, at } = build(
		gl,
		version + starVertex(),
		version + starFragment(true),
		["towards", "look"],
		["uStarLook", "uStarSky", "uStarMoon", "uStarSize"],
	);
	const field = landStars();
	const array = gl.createVertexArray();
	gl.bindVertexArray(array);
	const buffers = ([field.towards, field.look] as const).map((data, slot) => {
		const buffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
		gl.enableVertexAttribArray(slot);
		gl.vertexAttribPointer(slot, slot ? 4 : 3, gl.FLOAT, false, 0, 0);
		return buffer;
	});
	gl.bindVertexArray(null);
	return {
		/** `look`: the picture's projection and turn, the eye at the origin; `height` its picture elements. */
		draw(
			look: Float32Array,
			height: number,
			state: SkyState,
			seconds: number,
			still: boolean,
		) {
			const count = starsSeen(state);
			if (!count) return;
			const { uStarSky, uStarMoon } = starValues(state, seconds, still);
			gl.useProgram(program);
			gl.uniformMatrix4fv(at.uStarLook!, false, look);
			gl.uniform4fv(at.uStarSky!, uStarSky);
			gl.uniform3fv(at.uStarMoon!, uStarMoon);
			gl.uniform1f(at.uStarSize!, height / 1080);
			gl.enable(gl.BLEND);
			gl.blendFunc(gl.ONE, gl.ONE);
			gl.bindVertexArray(array);
			gl.drawArrays(gl.POINTS, 0, count);
			gl.bindVertexArray(null);
			gl.disable(gl.BLEND);
		},
		dispose() {
			gl.deleteProgram(program);
			for (const buffer of buffers) gl.deleteBuffer(buffer);
			gl.deleteVertexArray(array);
		},
	};
}
