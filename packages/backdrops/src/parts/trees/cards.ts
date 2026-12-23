import type { Foliage, Surface } from "./mesh";
import { add, cross, scale, unit, type V } from "../vector";

export type CardWriter = {
	readonly count: number;
	vertex(
		p: V,
		n: V,
		u: number,
		v: number,
		four: readonly [number, number, number, number],
		from: V,
	): void;
	index: number[];
	build(): Surface;
};

export type SprayData = {
	at: V;
	dir: V;
	face: V;
	size: number;
	light: number;
	due: number;
	rank: number;
	seed: number;
	out: V;
	limb: number;
};

const HEX_CLUSTER: readonly [number, number][] = [
	[0.5, 0.02],
	[0.04, 0.25],
	[0.04, 0.75],
	[0.5, 0.98],
	[0.96, 0.75],
	[0.96, 0.25],
];

const HEX_PAD_H: readonly [number, number, number][] = [
	[0.5, 0.0, -0.05],
	[0.02, 0.24, 0.04],
	[0.05, 0.78, 0.14],
	[0.5, 1.0, 0.24],
	[0.95, 0.78, 0.14],
	[0.98, 0.24, 0.04],
];

function pushHex(out: CardWriter, first: number) {
	out.index.push(
		first,
		first + 1,
		first + 5,
		first + 1,
		first + 2,
		first + 5,
		first + 2,
		first + 4,
		first + 5,
		first + 2,
		first + 3,
		first + 4,
	);
}

/**
 * How large a card of size 1 is; how far along its way from the branch it has its middle, and how far its tip
 * hangs, for its length: one round the twig, one that begins there, or a pine's pad upright over it. `up`: how
 * much of its light is from above, whichever way it stands.
 */
export function seated({ placement = "branch", droop, long, wide }: Foliage) {
	if (placement === "crown")
		return { long, wide, rise: 0.18, hang: 0, up: 0.28 };
	if (placement === "branch")
		return { long, wide, rise: 0.5, hang: droop * 0.45, up: 0.28 };
	return { long: long * PAD, wide, rise: LIFT / PAD + 0.14, hang: 0, up: 1 };
}
/** How high a pine's pad is, and how far above its branch, for its foliage's length. */
const PAD = 0.64;
const LIFT = 0.14;

/** How a card stands: its two sides and, square to them, the way it faces. */
export function cardOf({ dir, face }: SprayData, { placement }: Foliage) {
	if (placement !== "tips")
		return { right: unit(cross(dir, face)), along: dir, face };
	const level = Math.hypot(dir[0], dir[2]);
	const ahead: V =
		level > 0.05 ? [dir[0] / level, 0, dir[2] / level] : [1, 0, 0];
	return { right: [-ahead[2], 0, ahead[0]] as V, along: UP, face: ahead };
}
const UP: V = [0, 1, 0];

/** How a card is written: with its crossed second plane or without, at what size, and folded or flat. */
export type CardStyle = { planes: 1 | 2; size: number; flat: boolean };

/** The first number of a vertex: which of its card's crossed planes it belongs to. */
const PLANE = [1, 2] as const;

/**
 * Tight cutout card supporting 3 placement modes:
 * - `crown`: centered volumetric crossed 6-vert hexagons wrapping twigs with 3-way spherical normals.
 * - `tips`: flat-bottomed, softly domed pine cloud pad sitting above branch tips (horizontal dome + vertical cross).
 * - `branch`: rooted twig spray (7-vert V-folded dome or 6-vert hexagon).
 */
export function writeCard(
	out: CardWriter,
	s: SprayData,
	foliage: Foliage,
	{ planes: most, size, flat }: CardStyle,
) {
	const placement = foliage.placement ?? "branch";
	const long = foliage.long * s.size * size;
	const wide = foliage.wide * s.size * size;
	const right = unit(cross(s.dir, s.face));
	const baseN = unit(add(scale(s.out, 0.74), s.face, 0.26));

	if (placement === "tips") {
		const center = add(s.at, [0, long * LIFT, 0]);
		const { right: side, face: fwd } = cardOf(s, foliage);
		const ang = s.seed * Math.PI;
		const ca = Math.cos(ang);
		const sa = Math.sin(ang);
		const vAxis: V = [
			side[0] * ca + fwd[0] * sa,
			0,
			side[2] * ca + fwd[2] * sa,
		];

		const vFirst = out.count;
		for (const [u, v] of HEX_CLUSTER) {
			const p = add(
				add(center, vAxis, (u - 0.5) * wide),
				[0, 1, 0],
				(v - 0.36) * long * PAD,
			);
			const n = unit(
				add(add(scale(s.out, 0.45), vAxis, (u - 0.5) * 0.45), [
					0,
					0.35 + (v - 0.4) * 0.85,
					0,
				]),
			);
			out.vertex(p, n, u, v, [1, s.due, s.light, s.seed], s.at);
		}
		pushHex(out, vFirst);

		const hFirst = out.count;
		const domeH = long * 0.3;
		for (const [u, v, lift] of HEX_PAD_H) {
			const p = add(
				add(add(center, side, (u - 0.5) * wide), fwd, (v - 0.5) * wide * 0.76),
				[0, 1, 0],
				lift * domeH * 2.2,
			);
			const n = unit(
				add(
					add(scale(side, (u - 0.5) * 0.55), fwd, (v - 0.5) * 0.55),
					[0, 0.88, 0],
				),
			);
			out.vertex(p, n, u, v, [1, s.due, s.light, s.seed], s.at);
		}
		pushHex(out, hFirst);
		return;
	}

	if (placement === "crown") {
		const center = add(s.at, s.dir, long * seated(foliage).rise);
		const planes: readonly [V, V][] = [
			[right, s.dir],
			[s.face, unit(add(s.dir, right, 0.25))],
		];
		const many = foliage.crossed ? most : 1;
		for (const [k, [axU, axV]] of planes.slice(0, many).entries()) {
			const first = out.count;
			for (const [u, v] of HEX_CLUSTER) {
				const du = u - 0.5;
				const dv = v - 0.5;
				const p = add(add(center, axU, du * wide), axV, dv * long);
				const radial = unit(add(scale(axU, du * 2), axV, dv * 2));
				const n = unit(
					add(add(scale(s.out, 0.62), radial, 0.34), [0, 0.28, 0]),
				);
				out.vertex(p, n, u, v, [PLANE[k]!, s.due, s.light, s.seed], s.at);
			}
			pushHex(out, first);
		}
		return;
	}

	const sides = foliage.crossed ? [right, s.face].slice(0, most) : [right];
	const fold = foliage.crossed ? 0 : wide * 0.1;
	for (const [k, side] of sides.entries()) {
		const perp = unit(cross(side, s.dir));
		const first = out.count;
		const pt = (u: number, v: number, lift = 0): V => {
			const droopY = -seated(foliage).hang * v * v * long;
			return add(add(add(s.at, s.dir, v * long), side, (u - 0.5) * wide), [
				perp[0] * lift,
				perp[1] * lift + droopY,
				perp[2] * lift,
			]);
		};
		const nAt = (u: number, liftSign = 0) =>
			unit(add(add(baseN, side, (u - 0.5) * 0.36), perp, liftSign * 0.18));

		if (!flat && !foliage.crossed) {
			const verts: readonly [number, number, number, number][] = [
				[0.5, 0.0, 0, 0],
				[0.0, 0.24, -fold * 0.35, -0.5],
				[0.5, 0.42, fold, 1.0],
				[1.0, 0.24, -fold * 0.35, -0.5],
				[0.08, 0.8, -fold * 0.25, -0.4],
				[0.92, 0.8, -fold * 0.25, -0.4],
				[0.5, 1.0, 0, 0.2],
			];
			for (const [u, v, lift, lSign] of verts) {
				out.vertex(
					pt(u, v, lift),
					nAt(u, lSign),
					u,
					v,
					[PLANE[k]!, s.due, s.light, s.seed],
					s.at,
				);
			}
			out.index.push(
				first,
				first + 1,
				first + 2,
				first,
				first + 2,
				first + 3,
				first + 1,
				first + 4,
				first + 2,
				first + 3,
				first + 2,
				first + 5,
				first + 4,
				first + 6,
				first + 2,
				first + 2,
				first + 6,
				first + 5,
			);
		} else {
			for (const [u, v] of HEX_CLUSTER) {
				out.vertex(
					pt(u, v, 0),
					nAt(u, 0),
					u,
					v,
					[PLANE[k]!, s.due, s.light, s.seed],
					s.at,
				);
			}
			pushHex(out, first);
		}
	}
}
