import { noise2, random } from "../value-noise";
import {
	add,
	across,
	cross,
	dot,
	length,
	mix,
	scale,
	sub,
	unit,
	type V,
} from "../vector";

/** What people have put by a path, and what is left of old trees: planks, logs, ropes, chains, laid stone and brick. */
export const stuffs = [
	"plank",
	"bark",
	"bleached",
	"stone",
	"brick",
	"rope",
	"iron",
	"whitewash",
	"lamp",
	"roof",
	"steel",
	"painted",
	"concrete",
	"vermilion",
	/** Concrete standing in the sea, whose face lies as high as its `seed` says: wet over it, and green with weed. */
	"mole",
] as const;
export type Stuff = (typeof stuffs)[number];

export type Works = {
	position: number[];
	normal: number[];
	/** The stuff's number, shade, a chance, and how far it lies open to the light. */
	look: number[];
	/** Metres along its grain and across it. */
	grain: number[];
	index: number[];
};
export const works = (): Works => ({
	position: [],
	normal: [],
	look: [],
	grain: [],
	index: [],
});

type Of = { stuff: Stuff; shade?: number; seed?: number };

/** Adds one corner; answers its number. */
function corner(
	out: Works,
	at: V,
	normal: V,
	{ stuff, shade = 1, seed = 0 }: Of,
	grain: readonly [number, number],
	open = 1,
) {
	out.position.push(...at);
	out.normal.push(...normal);
	out.look.push(stuffs.indexOf(stuff), shade, seed, open);
	out.grain.push(...grain);
	return out.position.length / 3 - 1;
}

/**
 * A beam or a board from `a` to `b` through its middle: `tall` along `up`, `wide` across. Its grain runs
 * along it. `rough`: metres that its corners are out of true.
 */
export function beam(
	out: Works,
	a: V,
	b: V,
	[tall, wide]: readonly [number, number],
	of: Of & { up?: V; rough?: number },
) {
	const along = unit(sub(b, a));
	const long = length(sub(b, a));
	const right = unit(cross(along, of.up ?? [0, 1, 0]));
	const up = cross(right, along);
	const middle = mixed(a, b, 0.5);
	const { rough = 0, seed = 0 } = of;
	const at = (l: number, h: number, w: number): V => {
		const off = (k: number) =>
			rough * 2 * (noise2(l * 7 + k + seed * 1.7, h * 9 + w * 5 + k, 5) - 0.5);
		return add(
			add(
				add(middle, along, l * long * 0.5 + off(1)),
				up,
				h * tall * 0.5 + off(20),
			),
			right,
			w * wide * 0.5 + off(40),
		);
	};
	const face = (
		normal: V,
		corners: readonly (readonly [number, number, number])[],
		grains: readonly (readonly [number, number])[],
	) => {
		const [p, q, r, s] = corners.map(([l, h, w], i) =>
			corner(out, at(l, h, w), normal, of, grains[i]!),
		) as [number, number, number, number];
		out.index.push(p, r, q, p, s, r);
	};
	const [l, h, w] = [long / 2, tall / 2, wide / 2];
	const flat = (k: number) =>
		[
			[-l, -k],
			[l, -k],
			[l, k],
			[-l, k],
		] as const;
	face(
		up,
		[
			[-1, 1, -1],
			[1, 1, -1],
			[1, 1, 1],
			[-1, 1, 1],
		],
		flat(w),
	);
	face(
		scale(up, -1),
		[
			[-1, -1, 1],
			[1, -1, 1],
			[1, -1, -1],
			[-1, -1, -1],
		],
		flat(w),
	);
	face(
		right,
		[
			[-1, -1, 1],
			[-1, 1, 1],
			[1, 1, 1],
			[1, -1, 1],
		].map((c) => c as [number, number, number]),
		[
			[-l, -h],
			[-l, h],
			[l, h],
			[l, -h],
		],
	);
	face(
		scale(right, -1),
		[
			[1, -1, -1],
			[1, 1, -1],
			[-1, 1, -1],
			[-1, -1, -1],
		],
		[
			[l, -h],
			[l, h],
			[-l, h],
			[-l, -h],
		],
	);
	const end = [
		[-h, -w],
		[h, -w],
		[h, w],
		[-h, w],
	] as const;
	face(
		along,
		[
			[1, -1, -1],
			[1, -1, 1],
			[1, 1, 1],
			[1, 1, -1],
		],
		end,
	);
	face(
		scale(along, -1),
		[
			[-1, -1, 1],
			[-1, -1, -1],
			[-1, 1, -1],
			[-1, 1, 1],
		],
		end,
	);
}
const mixed = (a: V, b: V, t: number): V => add(scale(a, 1 - t), b, t);

/** A round thing along `line` (each place, and its radius), closed at both ends. `lump`: how far from round. */
export function tube(
	out: Works,
	line: readonly (readonly [V, number])[],
	of: Of & { sides?: number; lump?: number; open?: (t: number) => number },
) {
	const { sides = 7, lump = 0, seed = 0 } = of;
	let aside: V = across(unit(sub(line[1]![0], line[0]![0])))[0];
	let gone = 0;
	const first = out.position.length / 3;
	line.forEach(([p, r], i) => {
		const before = line[Math.max(0, i - 1)]![0];
		const after = line[Math.min(line.length - 1, i + 1)]![0];
		if (i) gone += length(sub(p, before));
		const d = unit(sub(after, before));
		// Carried on from the last ring, so that it does not twist.
		aside = unit(sub(aside, scale(d, dot(aside, d))));
		const up = cross(d, aside);
		for (let k = 0; k <= sides; k++) {
			const a = ((k % sides) / sides) * Math.PI * 2;
			const n = add(scale(aside, Math.cos(a)), up, Math.sin(a));
			const own =
				r *
				(1 +
					lump *
						(noise2(
							Math.cos(a) * 1.7 + 9 + seed,
							Math.sin(a) * 1.7 + gone / (r * 5 + 0.2),
							7,
						) -
							0.5) *
						2);
			corner(
				out,
				add(p, n, own),
				n,
				of,
				[gone, (k / sides) * Math.PI * 2 * r],
				of.open?.(i / (line.length - 1)) ?? 1,
			);
			if (!i || k === sides) continue;
			const v = first + i * (sides + 1) + k;
			const u = v - sides - 1;
			out.index.push(u, u + 1, v, u + 1, v + 1, v);
		}
	});
	for (const end of [0, line.length - 1]) {
		const [p, r] = line[end]!;
		if (r < 0.01) continue;
		const other = line[end ? end - 1 : 1]![0];
		const n = unit(sub(p, other));
		const middle = corner(out, p, n, of, [0, 0]);
		const ring = first + end * (sides + 1);
		for (let k = 0; k < sides; k++)
			out.index.push(
				middle,
				...(end ? [ring + k, ring + k + 1] : [ring + k + 1, ring + k]),
			);
	}
}

/** A rope from `a` to `b` that hangs `sag` metres in its middle. */
export function rope(
	out: Works,
	a: V,
	b: V,
	sag: number,
	radius: number,
	of: Of,
	parts = 8,
) {
	const line = Array.from({ length: parts + 1 }, (_, i) => {
		const t = i / parts;
		return [
			add(mixed(a, b, t), [0, 1, 0], -sag * 4 * t * (1 - t)),
			radius,
		] as const;
	});
	tube(out, line, { sides: 5, ...of });
}

/** A chain from `a` to `b` that hangs `sag` metres: its links lie flat and upright by turns. */
export function chain(out: Works, a: V, b: V, sag: number, link = 0.115) {
	const many = Math.max(
		4,
		Math.round((length(sub(b, a)) + sag) / (link * 0.72)),
	);
	const at = (t: number) =>
		add(mixed(a, b, t), [0, 1, 0], -sag * 4 * t * (1 - t));
	for (let i = 0; i < many; i++) {
		const [p, q] = [at(i / many), at((i + 1) / many)];
		const d = unit(sub(q, p));
		const side = unit(cross(d, [0, 1, 0]));
		const w = i % 2 ? side : cross(side, d);
		const middle = mixed(p, q, 0.5);
		const ring = Array.from({ length: 7 }, (_, k): readonly [V, number] => {
			const u = (k / 6) * Math.PI * 2;
			return [
				add(
					add(middle, d, Math.cos(u) * link * 0.5),
					w,
					Math.sin(u) * link * 0.27,
				),
				0.0085,
			];
		});
		tube(out, ring, { stuff: "iron", seed: i % 7, sides: 3 });
	}
}

/** What is turned round an upright line at `foot`: its outline from the ground up, each a radius and a height. */
export function turned(
	out: Works,
	foot: V,
	outline: readonly (readonly [radius: number, high: number])[],
	of: Of & { sides?: number },
) {
	const { sides = 24 } = of;
	const first = out.position.length / 3;
	outline.forEach(([r, h], i) => {
		const [r0, h0] = outline[Math.max(0, i - 1)]!;
		const [r1, h1] = outline[Math.min(outline.length - 1, i + 1)]!;
		const slope = unit([h1 - h0, r0 - r1, 0]);
		for (let k = 0; k <= sides; k++) {
			const a = ((k % sides) / sides) * Math.PI * 2;
			const [c, s] = [Math.cos(a), Math.sin(a)];
			corner(
				out,
				[foot[0] + c * r, foot[1] + h, foot[2] + s * r],
				[c * slope[0], slope[1], s * slope[0]],
				of,
				[h, (k / sides) * Math.PI * 2 * Math.max(r, 0.3)],
			);
			if (!i || k === sides) continue;
			const v = first + i * (sides + 1) + k;
			const u = v - sides - 1;
			out.index.push(u, v, u + 1, u + 1, v, v + 1);
		}
	});
}

/** A post let into the ground at `foot`, `high` over it. */
export function post(
	out: Works,
	foot: V,
	high: number,
	radius: number,
	of: Of,
	lean: readonly [number, number] = [0, 0],
) {
	const top: V = [foot[0] + lean[0], foot[1] + high, foot[2] + lean[1]];
	tube(
		out,
		[
			[[foot[0], foot[1] - 0.5, foot[2]], radius * 1.08],
			[mixed(foot, top, 0.5), radius],
			[top, radius * 0.94],
		],
		{ sides: 8, lump: 0.12, ...of },
	);
}

/** Moves places a frame has `along`, `up` and `aside` of its middle into the land. */
export type Frame = (along: number, up: number, aside: number) => V;
export const frameAt =
	([x, y, z]: V, heading: number): Frame =>
	(along, up, aside) => {
		const [c, s] = [Math.cos(heading), Math.sin(heading)];
		return [x + c * along - s * aside, y + up, z + s * along + c * aside];
	};

/** A hewn block whose middle is at (`l`, `h`, `w`) of the frame, turned by `tilt` in its wall. */
export function block(
	out: Works,
	frame: Frame,
	[l, h, w]: V,
	[long, tall, wide]: V,
	of: Of,
	tilt = 0,
) {
	const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
	const a = frame(l - (c * long * 0.97) / 2, h - (s * long * 0.97) / 2, w);
	const b = frame(l + (c * long * 0.97) / 2, h + (s * long * 0.97) / 2, w);
	const zero = frame(0, 0, 0);
	const up = sub(frame(-s, c, 0), zero);
	beam(out, a, b, [tall * 0.96, wide], { up, rough: 0.025, ...of });
}

/**
 * An arch in a wall, its inside `radius` across from its middle at height `spring`: `rows` of wedges side by
 * side from `from` to `to` across the wall, `deep` metres thick.
 */
export function archRing(
	out: Works,
	frame: Frame,
	asked: {
		middle: number;
		spring: number;
		radius: number;
		deep: number;
		from: number;
		to: number;
		wedges: number;
		rows?: number;
	},
	of: Of,
	chance: () => number,
) {
	const { middle, spring, radius, deep, from, to, wedges, rows = 1 } = asked;
	const r = radius + deep / 2;
	const wide = (to - from) / rows;
	for (let row = 0; row < rows; row++)
		for (let k = 0; k < wedges; k++) {
			const a = (Math.PI * (k + 0.5)) / wedges;
			block(
				out,
				frame,
				[
					middle - Math.cos(a) * r,
					spring + Math.sin(a) * r,
					from + (row + 0.5) * wide,
				],
				[(Math.PI * r) / wedges, deep, wide],
				{
					...of,
					shade: (of.shade ?? 1) * (0.84 + 0.3 * chance()),
					seed: Math.floor(chance() * 90),
				},
				Math.PI / 2 - a,
			);
		}
}

/**
 * A wall laid in courses from `from` to `to` metres along the frame, where `has(l, h)` says there is any;
 * `thick` through, its middle at `aside`.
 */
export function courses(
	out: Works,
	frame: Frame,
	asked: {
		from: number;
		to: number;
		low: number;
		high: number;
		course: number;
		long: readonly [number, number];
		thick: number;
		aside: number;
		has: (l: number, h: number) => boolean;
	},
	of: Of,
	chance: () => number,
) {
	const { from, to, low, high, course, long, thick, aside, has } = asked;
	for (let h = low + course / 2; h < high; h += course)
		for (let l = from - long[0] * chance(); l < to;) {
			const own = mix(...long, chance());
			const middle = l + own / 2;
			if (middle > from && middle < to && has(middle, h))
				block(out, frame, [middle, h, aside], [own, course, thick], {
					...of,
					shade: (of.shade ?? 1) * (0.84 + 0.3 * chance()),
					seed: Math.floor(chance() * 90),
				});
			l += own;
		}
}

/**
 * A big tree's trunk with its roots: `radius` at a man's height, running out into `roots` buttresses at its
 * foot and narrowing up to `high`.
 */
export function trunk(
	out: Works,
	foot: V,
	asked: {
		radius: number;
		high: number;
		roots: number;
		lean?: V;
		hollow?: number;
	},
	of: Of,
) {
	const { radius, high, roots, lean = [0, 0, 0] } = asked;
	const { seed = 0 } = of;
	const rows = 22;
	const sides = 44;
	const first = out.position.length / 3;
	const at = (t: number, a: number): V => {
		const h = high * t ** 1.5 - 0.6;
		const up = Math.max(0, h) / radius;
		const flare = 1.35 * Math.exp(-up * 1.7);
		const ridge =
			(0.5 + 0.5 * Math.cos(a * roots + 1.3 * Math.sin(a * 2 + seed))) ** 1.6;
		const furrow =
			0.1 *
			(noise2(Math.cos(a) * 4 + 7, Math.sin(a) * 4 + h * 0.16 + seed, 3) - 0.5);
		const r =
			radius *
			(1 - 0.42 * t) *
			(1 +
				furrow +
				flare * ridge +
				0.13 * (ridge - 0.5) * Math.exp(-up * 0.35));
		return [
			foot[0] + Math.cos(a) * r + lean[0] * t * t,
			foot[1] + h,
			foot[2] + Math.sin(a) * r + lean[2] * t * t,
		];
	};
	for (let j = 0; j <= rows; j++)
		for (let k = 0; k <= sides; k++) {
			const t = j / rows;
			const a = ((k % sides) / sides) * Math.PI * 2;
			const d = 0.01;
			const n = unit(
				cross(
					sub(at(Math.min(1, t + d), a), at(Math.max(0, t - d), a)),
					sub(at(t, a + 0.05), at(t, a - 0.05)),
				),
			);
			const p = at(t, a);
			corner(
				out,
				p,
				n,
				of,
				[p[1] - foot[1], a * radius],
				0.55 + 0.45 * Math.min(1, t * 5),
			);
			if (!j || k === sides) continue;
			const v = first + j * (sides + 1) + k;
			const u = v - sides - 1;
			out.index.push(u, v, u + 1, u + 1, v, v + 1);
		}
}

/**
 * What is left standing of a dead tree: its trunk and, forking again and again, its bare limbs. `spread`: how
 * far its limbs lean out, 0 to 1; `forks`: how many times they part.
 */
export function deadTree(
	out: Works,
	foot: V,
	asked: {
		high: number;
		radius: number;
		spread: number;
		forks: number;
		lean?: V;
	},
	of: Of,
) {
	const { high, radius, spread, forks, lean = [0, 0, 0] } = asked;
	const r = random((of.seed ?? 0) * 31 + 7);
	const grow = (from: V, d: V, long: number, thick: number, left: number) => {
		const line: (readonly [V, number])[] = [[from, thick]];
		let [p, way] = [from, d];
		const parts = left === forks ? 6 : 4;
		for (let i = 1; i <= parts; i++) {
			const bend: V = [r() - 0.5, (r() - 0.35) * 0.7, r() - 0.5];
			way = unit(add(way, bend, left === forks ? 0.16 : 0.42));
			p = add(p, way, long / parts);
			line.push([p, thick * (1 - (left ? 0.42 : 0.85) * (i / parts))]);
			// A limb now and then from its side.
			if (left && i > parts * 0.4 && r() < 0.55) {
				const [u, w] = across(way);
				const a = r() * Math.PI * 2;
				const out1 = add(scale(u, Math.cos(a)), w, Math.sin(a));
				grow(
					p,
					unit(add(way, out1, 0.7 + spread)),
					long * (0.4 + 0.25 * r()),
					thick * 0.42,
					left - 1,
				);
			}
		}
		tube(out, line, {
			...of,
			sides: Math.max(4, 9 - 2 * (forks - left)),
			lump: 0.16,
		});
		if (!left) return;
		const [u, w] = across(way);
		const a = r() * Math.PI * 2;
		for (const side of [0, Math.PI * (0.8 + 0.4 * r())]) {
			const out1 = add(scale(u, Math.cos(a + side)), w, Math.sin(a + side));
			grow(
				p,
				unit(add(way, out1, 0.35 + 0.6 * spread)),
				long * (0.55 + 0.2 * r()),
				thick * 0.5,
				left - 1,
			);
		}
	};
	grow(
		add(foot, [0, 1, 0], -0.4),
		unit(add([0, 1, 0], lean, 1)),
		high * 0.5,
		radius,
		forks,
	);
}
