import { mix, type V } from "../../../../parts/vector";
import {
	beam,
	chain,
	post,
	rope,
	tube,
	type Frame,
} from "../../../../parts/works/shape";
import { beside, frameOf, type Stage } from "../stage";

/** Posts with ropes from one to the next, `u` metres right of the way, from `from` to `to` along it. */
export function ropeRail(
	stage: Stage,
	from: number,
	to: number,
	u: number,
	{
		every = 3.2,
		ropes = [0.86, 0.5],
		chained = false,
	}: { every?: number; ropes?: readonly number[]; chained?: boolean } = {},
) {
	const { land, works, random: r } = stage;
	let last: V[] | undefined;
	for (let s = from; s <= to + 0.01; s += every) {
		const { x, z } = beside(stage, s, u);
		const soil = land.soil(x, z);
		if (soil.sea > 0 || soil.bank < 0.2) {
			last = undefined;
			continue;
		}
		const foot: V = [x, soil.h, z];
		post(works, foot, Math.max(...ropes) + 0.12, chained ? 0.028 : 0.058, {
			stuff: chained ? "iron" : "plank",
			seed: Math.floor(r() * 90),
			shade: 0.85 + 0.25 * r(),
		});
		const holds = ropes.map((h): V => [x, soil.h + h, z]);
		if (last)
			for (const [i, hold] of holds.entries())
				if (chained) chain(works, last[i]!, hold, 0.12);
				else
					rope(works, last[i]!, hold, 0.09 + 0.1 * r(), 0.0135, {
						stuff: "rope",
					});
		last = holds;
	}
}

/** A deck of boards along the way from `from` to `to`, `wide` metres, on posts that go down as far as `floor`. */
export function boards(
	stage: Stage,
	from: number,
	to: number,
	wide: number,
	{
		posts,
		board = 0.21,
	}: {
		/** How far down the posts go there; no post where it says none. */
		posts?: (x: number, z: number) => number | undefined;
		board?: number;
	} = {},
) {
	const { land, works, random: r } = stage;
	const { route } = land;
	const of = () => ({
		stuff: "plank" as const,
		seed: Math.floor(r() * 90),
		shade: 0.82 + 0.34 * r(),
	});
	for (let s = from; s < to; s += board + 0.014) {
		const p = route.at(s + board / 2);
		const f = frameOf(p);
		const out = wide / 2 + 0.05 * (r() - 0.5);
		beam(
			works,
			f(0, -0.03 + 0.008 * r(), -out),
			f(0, -0.03 + 0.008 * r(), out),
			[0.045, board],
			of(),
		);
	}
	const bay = 2.1;
	for (let s = from; s < to; s += bay) {
		const [a, b] = [route.at(s), route.at(Math.min(to, s + bay))].map(
			frameOf,
		) as [Frame, Frame];
		for (const w of [-wide * 0.36, wide * 0.36]) {
			beam(works, a(0, -0.13, w), b(0, -0.13, w), [0.15, 0.09], of());
			if (!posts) continue;
			const [x, y, z] = a(0, -0.06, w * 1.12);
			const low = posts(x, z);
			if (low !== undefined)
				tube(
					works,
					[
						[[x, low - 0.4, z], 0.075],
						[[x, y, z], 0.07],
					],
					{ ...of(), sides: 7, lump: 0.1 },
				);
		}
	}
}

/** Low steel rails on posts, `u` metres right of a paved road. */
export function guardRail(stage: Stage, from: number, to: number, u: number) {
	const { works, land, random: r } = stage;
	const at = (s: number, h: number, off = 0): V => {
		const { x, z, p } = beside(stage, s, u + off);
		return [x, p.y + h, z];
	};
	const of = { stuff: "steel" as const };
	for (let s = from; s < to; s += 2) {
		const on = Math.min(to, s + 2);
		beam(works, at(s, 0.62), at(on, 0.62), [0.13, 0.05], of);
		beam(works, at(s, 0.44), at(on, 0.44), [0.13, 0.05], of);
		beam(
			works,
			at(s, 0.53, 0.025 * Math.sign(u)),
			at(on, 0.53, 0.025 * Math.sign(u)),
			[0.1, 0.02],
			{ ...of, shade: 0.85 },
		);
		const [x, y, z] = at(s, 0.7, 0.09 * Math.sign(u));
		tube(
			works,
			[
				[[x, Math.min(y - 1, land.height(x, z) - 0.3), z], 0.055],
				[[x, y, z], 0.055],
			],
			{ ...of, seed: Math.floor(r() * 9), shade: 0.9, sides: 8 },
		);
	}
}

/** Where `t` of the way from `a` to `b` is. */
export const amid = (a: V, b: V, t: number): V => [
	mix(a[0], b[0], t),
	mix(a[1], b[1], t),
	mix(a[2], b[2], t),
];
