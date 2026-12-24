import { LANDMARK } from "../../../../parts/trees/far-glsl";
import { stack } from "../../../../parts/crags/shape";
import { mix, type V } from "../../../../parts/vector";
import {
	block,
	deadTree,
	frameAt,
	turned,
} from "../../../../parts/works/shape";
import {
	beside,
	footing,
	frameOf,
	rocksBeside,
	strew,
	tree,
	undergrowth,
	type Setting,
	type Stage,
} from "../stage";
import { ropeRail } from "./paths";

/** One stone set upright, `high` metres over the ground. */
function* standing(
	stage: Stage,
	x: number,
	z: number,
	high: number,
	seed: number,
): Generator<void> {
	const { crags, random: r } = stage;
	const y = footing(stage, x, z);
	yield* stack(
		crags.green,
		{
			x,
			z,
			low: y - 0.6,
			high: high + 0.6,
			wide: 0.42 + 0.14 * r(),
			stretch: 1.5,
			turn: r() * 3,
		},
		{ block: [1.9, 2.2], push: 0.16, step: 0.17, seed },
	);
	stage.solid.push({ x, z, r: 0.8, what: "standing stone" });
}

/** A hillside in flower. */
export const flowers: Setting = function* (stage) {
	const { visit, plan, random: r, land } = stage;
	const { mid } = plan;
	if (visit.unique === "loneTree") {
		// Alone on its rise, as wide as it is tall.
		const { x, z } = plan.place(8, -17);
		tree(stage, x, z, 19, {
			name: "zelkovas",
			seed: LANDMARK + 124,
			shade: 1,
		});
		stage.sight = {
			at: [x, footing(stage, x, z) + 7, z],
			from: mid.s - 40,
			to: mid.s + 5,
		};
	}
	if (visit.unique === "stoneRing") {
		for (let k = 0; k < 11; k++) {
			const a = (k / 11) * Math.PI * 2;
			const p = plan.place(8 + Math.cos(a) * 5.7, 13 + Math.sin(a) * 5.7);
			yield* standing(
				stage,
				p.x,
				p.z,
				k === 7 ? 0.7 : 1.7 + 1.1 * r(),
				120 + k,
			);
			yield;
		}
		const p = plan.place(8, 13);
		strew(stage, p.x, p.z, 1.6);
		stage.sight = {
			at: [p.x, footing(stage, p.x, p.z) + 1, p.z],
			from: mid.s - 26,
			to: mid.s + 6,
		};
	}
	for (let k = 0; k < 5; k++) {
		const { x, z } = beside(
			stage,
			mix(visit.from, visit.to, (k + r()) / 5),
			(r() < 0.5 ? -1 : 1) * (9 + 15 * r()),
		);
		const from = plan.within(x, z);
		if (
			visit.unique &&
			Math.hypot(from.along - 8, Math.abs(from.down) - 15) < 13
		)
			continue;
		if (land.soil(x, z).sea > 0) continue;
		tree(stage, x, z, 5 + 4 * r());
	}
	yield* rocksBeside(stage, {
		every: 13,
		off: [2.6, 12],
		across: [0.6, 2.2],
		pattern: "outcrop",
	});
	yield* rocksBeside(stage, { every: 12, off: [2, 8], across: [0.3, 1.1] });
	ropeRail(
		stage,
		visit.from + 12,
		mix(visit.from, visit.to, 0.6),
		visit.side * 1.6,
		{ every: 4.2, ropes: [0.62] },
	);
	yield;
	yield* undergrowth(stage, 460);
};

/** A stone lantern as tall as a child, an old one: its cap has gone round with moss. */
function lantern(stage: Stage, x: number, z: number, heading: number) {
	const { works, random: r } = stage;
	const y = footing(stage, x, z);
	const of = () => ({
		stuff: "stone" as const,
		seed: Math.floor(r() * 90),
		shade: 0.86 + 0.2 * r(),
	});
	const f = frameAt([x, y, z], heading + 0.2 * (r() - 0.5));
	const foot: V = [x, y, z];
	turned(
		works,
		foot,
		[
			[0.34, -0.3],
			[0.34, 0.12],
			[0.26, 0.2],
			[0.14, 0.27],
			[0.125, 0.55],
			[0.15, 0.6],
			[0.125, 0.65],
			[0.13, 0.95],
			[0.27, 1.04],
			[0.29, 1.14],
			[0.01, 1.14],
		],
		{ ...of(), sides: 10 },
	);
	// The fire's box: four corner posts, dark between.
	for (const [a, b] of [
		[-1, -1],
		[-1, 1],
		[1, -1],
		[1, 1],
	] as const)
		block(works, f, [a * 0.145, 1.29, b * 0.145], [0.085, 0.31, 0.085], of());
	block(works, f, [0, 1.29, 0], [0.2, 0.29, 0.2], {
		stuff: "stone",
		shade: 0.2,
	});
	turned(
		works,
		foot,
		[
			[0.01, 1.43],
			[0.42, 1.45],
			[0.43, 1.5],
			[0.3, 1.6],
			[0.15, 1.71],
			[0.07, 1.76],
			[0.1, 1.82],
			[0.08, 1.91],
			[0.01, 1.98],
		],
		{ ...of(), sides: 6 },
	);
	stage.solid.push({ x, z, r: 0.45, what: "lantern" });
}

/** Silver grass higher than one's head, and the sky. */
export const silverGrass: Setting = function* (stage) {
	const { visit, plan, random: r, works, land } = stage;
	const { mid } = plan;
	if (visit.unique === "bleachedTree") {
		const { x, z } = plan.place(5, 9.5);
		deadTree(
			works,
			[x, footing(stage, x, z), z],
			{ high: 11, radius: 0.5, spread: 0.62, forks: 4, lean: [0.1, 0, 0.06] },
			{ stuff: "bleached", seed: 17, shade: 1.08 },
		);
		stage.solid.push({ x, z, r: 0.7, what: "bleached tree" });
		stage.sight = { at: [x, mid.y + 4, z], from: mid.s - 34, to: mid.s + 3 };
		yield;
	}
	if (visit.unique === "stoneLanterns") {
		// The way was once laid with stones; the grass has taken most of them back.
		const [a, b] = [mid.s - 21, mid.s + 21];
		for (let s = a; s < b; s += 0.62) {
			const p = land.route.at(s);
			const f = frameOf(p);
			let w = -0.86;
			while (w < 0.8) {
				const wide = 0.38 + 0.42 * r();
				if (r() < 0.84 - 0.5 * Math.abs((s - mid.s) / 21) ** 3)
					block(
						works,
						f,
						[0.05 * (r() - 0.5), 0.005 - 0.035 * r(), w + wide / 2],
						[0.6, 0.13, wide * 0.95],
						{
							stuff: "stone",
							seed: Math.floor(r() * 90),
							shade: 0.84 + 0.25 * r(),
						},
					);
				w += wide;
			}
		}
		yield;
		for (let s = a + 3, k = 0; s < b; s += 7.2, k++)
			for (const side of [-1, 1]) {
				if (side < 0 && k % 2) continue;
				const { x, z, p } = beside(stage, s + 1.6 * side, side * 1.72);
				lantern(stage, x, z, p.heading);
			}
		const { x, z } = beside(stage, mid.s, 1.7);
		stage.sight = { at: [x, mid.y + 1.2, z], from: a - 10, to: b - 10 };
	}
	const pines = visit.dress === "pines" ? 12 : 3;
	for (let k = 0; k < pines; k++) {
		const { x, z } = beside(
			stage,
			mix(visit.from, visit.to, (k + r()) / pines),
			(r() < 0.5 ? -1 : 1) * (5.5 + 16 * r()),
		);
		const from = plan.within(x, z);
		if (Math.hypot(from.along - 5, from.down - 9.5) < 7) continue;
		tree(stage, x, z, 6 + 6 * r());
	}
	yield* rocksBeside(stage, {
		every: 16,
		off: [2.6, 9],
		across: [0.6, 2],
		pattern: "outcrop",
	});
	yield* rocksBeside(stage, { every: 11, off: [2, 5], across: [0.3, 1] });
	yield;
	yield* undergrowth(stage, 250);
};

/** Along the top of the land, which falls away on both sides. */
export const ridge: Setting = function* (stage) {
	const { visit, plan, random: r, crags, land } = stage;
	const { mid } = plan;
	if (visit.unique === "seaOfClouds") {
		stage.clouds = mid.y + 20;
		const p = plan.place(40, 120);
		stage.sight = {
			at: [p.x, mid.y - 9, p.z],
			from: visit.from,
			to: visit.to,
		};
	}
	if (visit.unique === "balancedRocks") {
		// Three, each on the last, as if someone had put them so.
		const { x, z } = plan.place(6, 6.6);
		let low = footing(stage, x, z) - 0.7;
		for (const [wide, high, off] of [
			[2.1, 3, 0],
			[1.75, 2.5, 0.34],
			[1.25, 1.9, -0.2],
		] as const) {
			yield* stack(
				crags.green,
				{
					x: x + off,
					z: z + off * 0.6,
					low,
					high,
					wide,
					stretch: 1.28,
					turn: off * 5 + 0.5,
				},
				{
					block: [2.4, 1.9],
					push: 0.3,
					step: 0.2,
					seed: 130 + Math.round(wide * 10),
				},
			);
			low += high * 0.86;
			yield;
		}
		stage.solid.push({ x, z, r: 2.6, what: "balanced rocks" });
		stage.sight = { at: [x, mid.y + 2.6, z], from: mid.s - 28, to: mid.s + 5 };
	}
	const rocky = visit.dress === "rocks";
	yield* rocksBeside(stage, {
		every: rocky ? 5 : 10,
		off: [2.6, 11],
		across: [0.9, rocky ? 3.8 : 2.4],
		pattern: "outcrop",
	});
	yield* rocksBeside(stage, { every: 6, off: [1.9, 6], across: [0.3, 1.3] });
	yield;
	for (let k = 0; k < 16; k++) {
		const p = beside(
			stage,
			mix(visit.from, visit.to, r()),
			(r() < 0.5 ? -1 : 1) * (2 + 5 * r()),
		);
		if (land.soil(p.x, p.z).sand > 0.3)
			strew(stage, p.x, p.z, 1.6 + r(), { pattern: "pebbles" });
		yield;
	}
	const pines = visit.dress === "pines" ? 14 : 4;
	for (let k = 0; k < pines; k++) {
		const { x, z } = beside(
			stage,
			mix(visit.from, visit.to, (k + r()) / pines),
			(r() < 0.5 ? -1 : 1) * (4.4 + 11 * r()),
		);
		const from = plan.within(x, z);
		if (Math.hypot(from.along - 6, from.down - 6.6) < 6) continue;
		tree(stage, x, z, 4 + 4 * r());
	}
	ropeRail(stage, visit.from + 14, visit.to - 14, visit.side * 1.35, {
		every: 3.6,
		ropes: [0.7],
	});
	yield* undergrowth(stage, 110);
};
