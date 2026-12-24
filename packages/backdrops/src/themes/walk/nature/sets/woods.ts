import { LANDMARK } from "../../../../parts/trees/far-glsl";
import { mix, type V } from "../../../../parts/vector";
import { trunk, tube } from "../../../../parts/works/shape";
import {
	beside,
	footing,
	middleFrame,
	plant,
	rocksBeside,
	strew,
	tree,
	undergrowth,
	type Setting,
	type Stage,
} from "../stage";
import { groves } from "../groves";

/** Big trunks close by the way, one side and the other by turns: their branches meet over it. Of the wood they stand in. */
export function* flank(
	stage: Stage,
	from: number,
	to: number,
	apart = 6.5,
	tall: readonly [number, number] = [13, 19],
): Generator<void> {
	const { land, random: r } = stage;
	for (let s = from, k = 0; s < to; s += apart * (1 + 0.45 * r()), k++) {
		const side = k % 2 ? 1 : -1;
		const { x, z } = beside(stage, s, side * (2.8 + 1.5 * r()));
		const { bank, clear } = land.soil(x, z);
		if (bank < 3 || clear > 0.5) continue;
		tree(stage, x, z, mix(...tall, r()));
		yield;
	}
}

/** A tree as broad as a gate, its roots running out over the bank. */
function giant(stage: Stage) {
	const { plan, works, random: r } = stage;
	const { x, z } = plan.place(0, -7);
	const foot: V = [x, footing(stage, x, z), z];
	const radius = 1.95;
	trunk(
		works,
		foot,
		{ radius, high: 15, roots: 7, lean: [0.8, 0, 0.5] },
		{ stuff: "bark", seed: 3 + Math.floor(r() * 40) },
	);
	stage.solid.push({ x, z, r: radius * 1.5, what: "giant tree" });
	// Its limbs, and its crown: a tree's worth of leaves upon each of them and upon its top.
	const leaves = ([x, y, z]: V, tall: number) =>
		stage.trees.push({
			model: groves.beeches.models[0]!,
			x,
			y,
			z,
			tall,
			turn: r() * 6.28,
			seed: LANDMARK + Math.floor(r() * 600),
			shade: 0.9 + 0.12 * r(),
		});
	leaves([foot[0] + 0.7, foot[1] + 13.6, foot[2] + 0.4], 12);
	for (let k = 0; k < 6; k++) {
		const a = (k / 6) * Math.PI * 2 + r();
		const [c, s] = [Math.cos(a), Math.sin(a)];
		const y = 7.5 + 5 * r();
		const at = (out: number, up: number): V => [
			foot[0] + 0.5 + c * out,
			foot[1] + y + up,
			foot[2] + 0.3 + s * out,
		];
		tube(
			works,
			[
				[at(0.6, 0), 0.62],
				[at(3, 1.1), 0.46],
				[at(6, 3.2), 0.33],
				[at(9.5, 5.4), 0.17],
			],
			{ stuff: "bark", seed: k * 7, sides: 10, lump: 0.2 },
		);
		for (const [out, up] of [
			[3.6, 1.4],
			[6.6, 3.4],
			[9.3, 5.2],
		] as const)
			leaves(at(out, up), 6.5 + 2.5 * r());
	}
	for (let k = 0; k < 46; k++) {
		const a = r() * Math.PI * 2;
		const out = radius * (1.5 + 1.1 * r());
		const px = x + Math.cos(a) * out;
		const pz = z + Math.sin(a) * out;
		if (stage.land.soil(px, pz).path > 1.7)
			plant(stage, r() < 0.7 ? "fern" : "sasa", px, pz, 0.3 + 0.3 * r());
	}
	const top: V = [x, foot[1] + 5, z];
	stage.sight = { at: top, from: plan.mid.s - 24, to: plan.mid.s - 1 };
}

/** A great tree that came down across the way from bank to bank: one goes under it. */
function fallen(stage: Stage) {
	const { works, plan, random: r } = stage;
	const f = middleFrame(stage);
	const skew = 1.6 * (r() < 0.5 ? -1 : 1);
	const line = Array.from({ length: 13 }, (_, i): readonly [V, number] => {
		const t = i / 12;
		return [
			f(
				skew * (t - 0.5) * 2,
				3.35 + 0.5 * t + 0.25 * Math.sin(t * 3),
				mix(-10.5, 13, t),
			),
			0.92 - 0.38 * t,
		];
	});
	tube(works, line, { stuff: "bark", seed: 11, sides: 18, lump: 0.12 });
	// Its broken limbs, and moss and ferns along its back.
	for (const [t, up, along, long] of [
		[0.62, 1, 0.5, 2.2],
		[0.74, 0.5, -1, 2.6],
		[0.84, 0.9, 0.7, 1.9],
	] as const) {
		const [p] = line[Math.round(t * 12)]!;
		tube(
			works,
			[
				[p, 0.24],
				[[p[0] + along * long * 0.5, p[1] + up * long * 0.6, p[2] + 0.3], 0.17],
				[[p[0] + along * long, p[1] + up * long, p[2] + 0.2], 0.09],
			],
			{ stuff: "bark", seed: 5, sides: 8, lump: 0.2 },
		);
	}
	for (let k = 0; k < 60; k++) {
		const t = r() * 12;
		const [[a, ra], [b]] = [
			line[Math.floor(t)]!,
			line[Math.min(12, Math.floor(t) + 1)]!,
		];
		const q = t % 1;
		plant(
			stage,
			"fern",
			mix(a[0], b[0], q) + 0.5 * (r() - 0.5),
			mix(a[2], b[2], q),
			0.2 + 0.24 * r(),
			{ y: mix(a[1], b[1], q) + ra * 0.93 },
		);
	}
	const foot = plan.place(0, -11);
	strew(stage, foot.x, foot.z, 2.4, { pattern: "heap" });
	stage.sight = { at: f(0, 3.2, 0), from: plan.mid.s - 30, to: plan.mid.s - 4 };
}

/** Sunlight through leaves, trunks close on both sides, and moss and ferns to the path's edge. */
export const woods: Setting = function* (stage) {
	const { visit } = stage;
	if (visit.unique === "giantTree") giant(stage);
	if (visit.unique === "fallenTrunk") fallen(stage);
	yield* flank(
		stage,
		visit.from + 2,
		visit.to - 1,
		{ cedars: 4.4, birches: 6, broadleaf: 11 }[visit.dress as "cedars"],
		(
			{
				cedars: [20, 27],
				birches: [11, 15],
				broadleaf: [15, 21],
			} as const
		)[visit.dress as "cedars"],
	);
	yield;
	yield* rocksBeside(stage, { every: 7, off: [2.2, 5], across: [0.4, 1.7] });
	yield* rocksBeside(stage, {
		every: 22,
		off: [3, 8],
		across: [1.2, 2.8],
		pattern: "outcrop",
	});
	yield;
	yield* undergrowth(stage, visit.dress === "cedars" ? 200 : 240);
};
