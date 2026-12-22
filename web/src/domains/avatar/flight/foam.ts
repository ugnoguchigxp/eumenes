import { TILE } from "./ground";

/**
 * The sea's foam. Where the wind's waves break, the patches gather it (./ocean.ts): thick on a
 * breaking crest, then left behind it on the water, thinning. Here is how it looks: how much of it
 * shows for how rough the sea runs, and the pattern it tears into as it thins, a web of bubbles
 * round holes of dark water that grow until only scraps are left.
 */

/** Points along a side of the pattern. */
export const FROTH_SIZE = 256;

/**
 * The pattern, repeating at its edges, two bytes a point: how much foam there must be (0 to 255
 * for none to whole) before the point is covered, every amount equally often, so that where there
 * is foam enough for a share of the water, that share is white; and the square of it, so that the
 * smaller levels of the texture still know how much detail they have averaged away.
 */
export function frothPattern() {
	const n = FROTH_SIZE;
	const hash = (x: number, y: number, k: number) => {
		let h =
			Math.imul(x + 1, 0x8da6b343) ^
			Math.imul(y + 1, 0xd8163841) ^
			Math.imul(k + 1, 0xcb1ab31f);
		h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
		h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
		return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
	};
	/** The holes' size, by how many there are along a side, and how much each size counts. */
	const sizes = [
		{ holes: 7, share: 0.5 },
		{ holes: 17, share: 0.32 },
		{ holes: 41, share: 0.18 },
	].map(({ holes, share }, k) => ({
		holes,
		share,
		middles: Float32Array.from({ length: holes * holes * 2 }, (_, i) =>
			hash((i >> 1) % holes, Math.floor((i >> 1) / holes), k * 2 + (i & 1)),
		),
	}));
	const needed = new Float32Array(n * n);
	const turn = (2 * Math.PI) / n;
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			// Bent a little, so that the holes are not all of one straight-sided kind.
			const u =
				i / n +
				0.022 * Math.sin(turn * (2 * j + i) + 1) +
				0.011 * Math.sin(turn * (5 * j - 3 * i));
			const v =
				j / n +
				0.022 * Math.sin(turn * (2 * i - j) + 4) +
				0.011 * Math.sin(turn * (5 * i + 3 * j) + 2);
			let sum = 0;
			for (const { holes, share, middles } of sizes) {
				const x = u * holes;
				const y = v * holes;
				const cx = Math.floor(x);
				const cy = Math.floor(y);
				let first = 9;
				let second = 9;
				for (let b = cy - 1; b <= cy + 1; b++)
					for (let a = cx - 1; a <= cx + 1; a++) {
						const at =
							(((b + holes) % holes) * holes + ((a + holes) % holes)) * 2;
						const d = Math.hypot(
							a + middles[at]! - x,
							b + middles[at + 1]! - y,
						);
						if (d < first) {
							second = first;
							first = d;
						} else if (d < second) second = d;
					}
				// Nothing on the wall between two holes, more toward the middle of one.
				sum += share * Math.min(1, second - first);
			}
			needed[j * n + i] = sum;
		}
	const order = Uint32Array.from(needed, (_, i) => i).sort(
		(a, b) => needed[a]! - needed[b]!,
	);
	const out = new Uint8Array(n * n * 2);
	order.forEach((at, rank) => {
		const share = (rank + 0.5) / order.length;
		out[at * 2] = Math.round(share * 255);
		out[at * 2 + 1] = Math.round(share * share * 255);
	});
	return out;
}

/**
 * How the pattern lies on the water, as whole turns across a tile of ground along x and z, so it
 * has no seam between tiles: once about 34 m along the wind and 14 m across it, drawn out as the
 * wind draws foam; once larger and aslant, to make it thicker here and thinner there; and once
 * very long and narrow, for the rows a strong wind lays old foam in.
 */
const laid = {
	fine: [
		[114, 40],
		[-97, 276],
	],
	broad: [
		[43, 52],
		[-61, 50],
	],
	rows: [
		[20, 7],
		[-25, 71],
	],
} as const;

/**
 * How much foam must have gathered (./ocean.ts `seaFoam`) before the water shows any, over a quiet
 * sea and a rough one; and how much more hides it whole.
 */
export const foamShows = { quiet: 0.46, rough: 0.1, whole: 0.8 };

/** Metres from the eye that the foam is drawn to, fading out from `fade` on. */
export const foamReach = { fade: 260, far: 620 };

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const onWater = (
	name: string,
	[[a, b], [c, d]]: (typeof laid)[keyof typeof laid],
) =>
	`vec2 ${name}(vec2 q) { return vec2(dot(q, vec2(${f(a)}, ${f(b)})), dot(q, vec2(${f(c)}, ${f(d)}))) / ${f(TILE)}; }`;

export const foamGlsl = /* glsl */ `
uniform sampler2D uFroth;
${onWater("frothFine", laid.fine)}
${onWater("frothBroad", laid.broad)}
${onWater("frothRows", laid.rows)}
/**
 * The foam on the water at q, where there is enough for a share \`foam\` of it: how much of the
 * water it hides (0 to 1), and how thick it lies there. Whole crests, torn webs or scraps, as sharp
 * as the picture can hold; past that, the share. dx, dy: how q changes from one picture element
 * to the next.
 */
vec2 frothed(vec2 q, vec2 dx, vec2 dy, float foam) {
	// Thicker here and thinner there; the older and thinner, the more it lies in rows down the wind.
	float broad = textureGrad(uFroth, frothBroad(q), frothBroad(dx), frothBroad(dy)).r;
	float rows = textureGrad(uFroth, frothRows(q), frothRows(dx), frothRows(dy)).r;
	foam = clamp(foam * (0.5 + broad) * mix(0.3 + 1.4 * (1.0 - rows), 1.0, foam), 0.0, 1.0);
	vec2 fine = textureGrad(uFroth, frothFine(q), frothFine(dx), frothFine(dy)).rg;
	// How far the foam goes past what covers this point: a film at its edge, then bubbles in heaps.
	float over = foam * 1.12 - fine.r;
	vec2 torn = vec2(smoothstep(0.0, 0.12, over) * 0.55 + smoothstep(0.08, 0.4, over) * 0.45, clamp(over * 1.1, 0.0, 1.0));
	// The spread within what was read is how much of the pattern has been averaged away: 0 close
	// by, a twelfth (all amounts alike) where none of it is left.
	return mix(torn, vec2(foam, foam * 0.6), clamp((fine.g - fine.r * fine.r) * 12.0, 0.0, 1.0));
}
`;
