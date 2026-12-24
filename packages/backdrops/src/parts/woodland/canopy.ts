import {
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	RepeatWrapping,
} from "three";
import { hash2 } from "../value-noise";

/** The picture has so many crowns to a side, and so many of its elements go to one crown. */
const CROWNS = 16;
const FINE = 16;
const SIZE = CROWNS * FINE;
/** Metres from one crown to the next, and how high the tallest stands over the gaps between them. */
const APART = 8;
const TALL = 7;
/** How far a crown reaches from its middle, in crowns. */
const REACH = 0.74;

/**
 * A wood's roof from above, crown by crown: how high it is there, a chance, and how far off the middle of its crown
 * lies in x and z, from -1 to 1 crowns.
 */
export function createCanopy() {
	const data = new Uint8Array(SIZE * SIZE * 4);
	const middle = (cell: number, other: number, use: number) =>
		0.18 +
		0.64 * hash2((cell + CROWNS) % CROWNS, (other + CROWNS) % CROWNS, use);
	for (let y = 0; y < SIZE; y++)
		for (let x = 0; x < SIZE; x++) {
			const [at, up] = [(x + 0.5) / FINE, (y + 0.5) / FINE];
			const [cx, cy] = [Math.floor(at), Math.floor(up)];
			let least = 9;
			let [dx, dy, tall, chance] = [0, 0, 0, 0];
			for (let b = cy - 1; b <= cy + 1; b++)
				for (let a = cx - 1; a <= cx + 1; a++) {
					const ox = a + middle(a, b, 5) - at;
					const oy = b + middle(a, b, 6) - up;
					const own = middle(a, b, 7);
					// (The broader ones have pushed their neighbours aside.)
					const off = Math.hypot(ox, oy) * (1.5 - 0.8 * own);
					if (off >= least) continue;
					least = off;
					[dx, dy, chance] = [ox, oy, (middle(a, b, 8) - 0.18) / 0.64];
					tall = 0.35 + 0.79 * own;
				}
			const dome = Math.sqrt(Math.max(0, 1 - (least / REACH) ** 2));
			data.set(
				[tall * dome, chance, (dx + 1) / 2, (dy + 1) / 2].map((v) =>
					Math.round(255 * Math.min(1, Math.max(0, v))),
				),
				(y * SIZE + x) * 4,
			);
		}
	const map = new DataTexture(data, SIZE, SIZE);
	map.wrapS = map.wrapT = RepeatWrapping;
	map.magFilter = LinearFilter;
	map.minFilter = LinearMipmapLinearFilter;
	map.generateMipmaps = true;
	map.needsUpdate = true;
	return map;
}

/**
 * Woods seen from so far that no tree of them is drawn: `Canopy canopyAt(vec2 p, vec2 view, float mu, float grain,
 * float bare)`, the crown one sees looking at p along `view`, both on the plane that the woods stand on, where a
 * picture element covers `grain` metres; `bare`: how far the trees have no leaves. Needs `uCanopy` (`createCanopy`),
 * `hash` and `noise2`.
 */
export const canopyGlsl = /* glsl */ `
uniform sampler2D uCanopy;
struct Canopy {
	/** How far off the crown's middle is, and its own chance. */
	vec2 middle;
	float own;
	/** Which way its leaves face there: on the plane, and out from it. */
	vec3 n;
	/** How high it is, from 0 in the gap to the next up to 1, and how much light reaches its leaves. */
	float high;
	float open;
	/** How far one crown is told from the next. */
	float told;
};
/** noise2 in the round: laid on from above it would run down a crown's side in streaks. */
float inTheRound(vec3 p) {
	float from = floor(p.z);
	float up = p.z - from;
	vec2 at = p.xy + 37.0 * from;
	return mix(noise2(at), noise2(at + 37.0), up * up * (3.0 - 2.0 * up));
}
Canopy canopyAt(vec2 p, vec2 view, float mu, float grain, float bare) {
	float told = 1.0 - smoothstep(0.35, 2.4, grain);
	// (Moved about a little, so that the picture does not come again as it was.)
	vec2 from = p + 9.0 * (vec2(noise2(p / 57.0), noise2(p / 57.0 + 19.0)) - 0.5);
	float lod = clamp(log2(grain * ${((FINE / APART) * 2.4).toFixed(1)}), 0.0, 7.0);
	vec2 at = from;
	float high = 0.5;
	float up = 0.0;
	if (told > 0.0) {
		vec2 back = view * ${TALL.toFixed(1)} * told * (1.0 - 0.5 * bare) / max(mu, 0.24);
		float before = 1.0;
		for (int i = 0; i < 9; i++) {
			up = 1.0 - float(i) / 8.0;
			at = from + back * up;
			high = textureLod(uCanopy, at / ${(CROWNS * APART).toFixed(1)}, lod).r;
			float here = up - high;
			if (here <= 0.0) {
				float over = 0.125 * here / (here - before);
				at += back * over;
				up += over;
				break;
			}
			before = here;
		}
	}
	vec2 cell = floor(at * ${(FINE / APART).toFixed(1)});
	vec4 crown = texelFetch(uCanopy, ivec2(mod(cell, ${SIZE}.0)), 0);
	vec2 off = (cell + 0.5) * ${(APART / FINE).toFixed(2)} + (crown.ba * 2.0 - 1.0) * ${APART.toFixed(1)} - at;
	float own = fract(crown.g + hash(vec3(floor((at + off) / ${(CROWNS * APART).toFixed(1)}), 3.0)));
	// Boughs, each with its own bit of sky, and their leaves in tufts; no more than a haze of twigs where they are bare.
	vec3 told3 = told * (1.0 - smoothstep(vec3(0.5, 0.24, 0.12), vec3(1.5, 0.7, 0.34), vec3(grain))) * vec3(1.0 - bare, 1.0, 1.0);
	vec3 leaf = vec3(at, up * told * ${TALL.toFixed(1)});
	vec3 b = leaf / 0.85;
	vec3 c = leaf / 0.38;
	vec2 lean = vec2(0.0);
	float tufts_ = 0.24 * told3.x * (inTheRound(leaf / 2.1) - 0.5);
	if (told3.y > 0.0) {
		float here = inTheRound(b);
		lean += 1.1 * told3.y * vec2(inTheRound(b + vec3(0.4, 0.0, 0.0)) - here, inTheRound(b + vec3(0.0, 0.4, 0.0)) - here) * -2.0;
		tufts_ += 0.36 * told3.y * (here - 0.5);
	}
	if (told3.z > 0.0) tufts_ -= 0.3 * told3.z * (1.0 - smoothstep(0.2, 0.52, inTheRound(c)));
	vec2 round_ = -off / ${(APART * 0.62).toFixed(2)} * (1.0 - 0.85 * bare) * told;
	high = mix(0.55, high, told * (1.0 - 0.7 * bare));
	float open = clamp(high + 0.08 * told3.z + tufts_, 0.0, 1.0);
	return Canopy(at + off - from, own, normalize(vec3(round_ + lean, 0.85)), high, open, told);
}
`;
