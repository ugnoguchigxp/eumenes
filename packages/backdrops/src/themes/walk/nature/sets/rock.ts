import { columns, limb, wall, type Foot } from "../../../../parts/crags/shape";
import { noise2 } from "../../../../parts/value-noise";
import { clamp, mix, smooth, type V } from "../../../../parts/vector";
import { beam, rope, tube } from "../../../../parts/works/shape";
import { HANGING } from "../kinds";
import { swelling } from "../lies";
import {
	beside,
	faceOf,
	fernsOnRock,
	footing,
	frameOf,
	gorgeFace,
	middleFrame,
	plant,
	rocksBeside,
	tree,
	undergrowth,
	type Feeler,
	type Setting,
	type Stage,
} from "../stage";
import { amid, ropeRail } from "./paths";

/** A cleft through the rock: it closes in on both sides and hides what comes after. */
export const cutting: Setting = function* (stage) {
	const { visit, plan, crags } = stage;
	const { mid } = plan;
	const hewn = visit.unique === "columns";
	const banded = visit.dress === "banded" && !hewn;
	const into = banded ? crags.dry : crags.green;
	const half = visit.long / 2 + 3;
	for (const side of [-1, 1]) {
		const feet: Foot[] = [];
		for (let l = -half; l <= half; l += hewn ? 3 : 2) {
			const swell = swelling(l, half * 2);
			const u =
				side *
				(2.35 +
					0.5 * noise2((mid.s + l) / 5, side, 3) +
					1.6 * (1 - swell) +
					(hewn ? 0.5 : 0));
			const p = beside(stage, mid.s + l, u);
			const b = beside(stage, mid.s + l, u + side * 2.5);
			feet.push({
				x: p.x,
				z: p.z,
				low: p.p.y - 0.5,
				high: Math.max(p.p.y + 0.2, footing(stage, b.x, b.z) + 0.25),
			});
		}
		if (hewn)
			columns(
				into,
				feet,
				{ wide: 0.62, deep: 3, seed: side < 0 ? 31 : 35 },
				side < 0,
			);
		else
			yield* wall(
				into,
				feet,
				{
					block: banded ? [3.4, 0.9] : [2.3, 1.7],
					push: banded ? 0.75 : 1,
					lean: 0.16,
					step: 0.23,
					seed: 31 + side + visit.index,
				},
				side < 0,
			);
		yield;
	}
	if (visit.unique === "rockArch") {
		const f = middleFrame(stage);
		const line = Array.from({ length: 13 }, (_, i): readonly [V, number] => {
			const t = i / 12;
			const a = Math.PI * t;
			return [
				f(
					0.9 * Math.sin(t * 5),
					-0.8 + 6.4 * Math.sin(a) ** 0.62,
					-Math.cos(a) * 4.7,
				),
				1.45 + 1.1 * Math.abs(Math.cos(a)) ** 1.5,
			];
		});
		yield* limb(into, line, {
			block: [2.4, 1.8],
			push: 0.62,
			step: 0.22,
			seed: 63,
		});
		stage.sight = { at: f(0, 4, 0), from: mid.s - 24, to: mid.s - 3 };
		yield;
	}
	if (hewn)
		stage.sight = {
			at: middleFrame(stage)(4, 3, 3),
			from: mid.s - 20,
			to: mid.s,
		};
	// Fallen from the walls.
	yield* rocksBeside(stage, {
		every: 5,
		off: [1.9, 2.8],
		across: [0.25, 0.9],
		dry: banded,
	});
	if (!banded) yield* fernsOnRock(stage, visit.dress === "ferny" ? 0.1 : 0.05);
	yield;
	yield* undergrowth(stage, 160);
};

/** A ledge along a rock face, the valley open on its other side. */
export const rockPath: Setting = function* (stage) {
	const { visit, plan, crags, works, land, random: r } = stage;
	const { mid } = plan;
	const hanging = visit.unique === "hangingBridge";
	const half = visit.long / 2;
	const over = visit.dress === "overhang";
	const gone = (l: number) => hanging && Math.abs(l) < 13.2;
	/** How much the face has come up there: not at the scene's ends. */
	const share = (l: number) => smooth(half + 3, half - 14, Math.abs(l));
	for (const part of hanging ? [-1, 1] : [0]) {
		const [a, b] = part
			? part < 0
				? [-half, -13]
				: [13, half]
			: [-half, half];
		const up: Foot[] = [];
		const drops: Feeler[] = [];
		for (
			let l = a!;
			l <= b! + 0.01;
			l += (b! - a!) / Math.ceil((b! - a!) / 2)
		) {
			const s = mid.s + l;
			const k = share(l);
			const p = beside(
				stage,
				s,
				-visit.side *
					((over ? 2.05 : 1.7) + 0.35 * noise2(s / 5, 2, 3) + 1.3 * (1 - k)),
			);
			const q = beside(stage, s, -visit.side * 5);
			up.push({
				x: p.x,
				z: p.z,
				low: p.p.y - 0.6,
				high: Math.max(p.p.y + 0.3, footing(stage, q.x, q.z) + 0.2),
				// (No block of it stands out over the end of the bridge.)
				rough: hanging ? mix(0.4, 1, smooth(13, 18, Math.abs(l))) : 1,
			});
			const e = beside(stage, s, visit.side * 6);
			const i = beside(stage, s, visit.side * 5);
			drops.push({ ...e, dx: i.x - e.x, dz: i.z - e.z, far: 5.5 });
		}
		yield* wall(
			crags.green,
			up,
			{
				block: [3, 2],
				push: 0.95,
				lean: over ? -0.1 : 0.12,
				step: 0.27,
				seed: 43 + visit.index,
			},
			visit.side > 0,
		);
		yield;
		const down = yield* faceOf(stage, drops, 0.6);
		if (down.length > 2)
			yield* wall(
				crags.green,
				down,
				{
					block: [3.2, 2.2],
					push: 1,
					lean: 0,
					step: 0.34,
					seed: 47 + visit.index,
				},
				visit.side > 0,
			);
	}
	if (visit.dress === "chain") {
		// Along the face, to hold on to.
		const holds: V[] = [];
		for (let l = -half + 14; l < half - 13; l += 3) {
			if (gone(l)) {
				holds.length = 0;
				continue;
			}
			const p = beside(stage, mid.s + l, -visit.side * 1.24);
			const at: V = [p.x, p.p.y + 0.98, p.z];
			const back = beside(stage, mid.s + l, -visit.side * 2.3);
			tube(
				works,
				[
					[at, 0.022],
					[[back.x, at[1] + 0.02, back.z], 0.022],
				],
				{ stuff: "iron", sides: 6 },
			);
			const last = holds.at(-1);
			if (last) rope(works, last, at, 0.16, 0.02, { stuff: "iron" });
			holds.push(at);
		}
	}
	for (const [a, b] of hanging
		? [
				[visit.from + 10, mid.s - 14.5],
				[mid.s + 14.5, visit.to - 10],
			]
		: [[visit.from + 10, visit.to - 10]])
		ropeRail(stage, a!, b!, visit.side * 1.12, {
			every: 2.6,
			ropes: visit.dress === "chain" ? [0.84] : [0.9, 0.5],
			chained: visit.dress === "chain",
		});
	yield;
	if (hanging) yield* hangingBridge(stage);
	if (visit.unique === "leaningPine") leaningPine(stage);
	yield* fernsOnRock(stage, 0.028);
	yield;
	for (let l = -half + 10; l < half - 8; l += 7 + 7 * r()) {
		if (gone(l)) continue;
		const { x, z } = beside(stage, mid.s + l, -visit.side * (4.4 + 2 * r()));
		if (land.soil(x, z).path > 3.6) tree(stage, x, z, 5 + 4 * r());
	}
	yield* undergrowth(stage, 120);
};

/** A footbridge on ropes over a gorge. The way itself hangs with it (../route.ts); its ropes lie straight over it. */
function* hangingBridge(stage: Stage): Generator<void> {
	const { plan, works, land, random: r } = stage;
	const { mid } = plan;
	const { reach, held } = HANGING;
	const f = (l: number) => frameOf(land.route.at(mid.s + l));
	const of = { stuff: "plank" as const };
	for (const end of [-1, 1]) {
		const g = f(end * reach);
		for (const w of [-0.95, 0.95])
			tube(
				works,
				[
					[g(0, -1.2, w), 0.17],
					[g(0, 2.55, w), 0.15],
				],
				{ stuff: "bark", seed: w > 0 ? 3 : 8, sides: 10 },
			);
		tube(
			works,
			[
				[g(0, 2.3, -1.25), 0.11],
				[g(0, 2.3, 1.25), 0.1],
			],
			{ stuff: "bark", seed: 5, sides: 9 },
		);
	}
	const parts = 17;
	for (const w of [-0.95, 0.95]) {
		const high = (t: number): V =>
			f(mix(-reach, reach, t))(0, 2.42 - 1.5 * 4 * t * (1 - t), w);
		const low = (t: number): V => f(mix(-reach, reach, t))(0, -0.06, w * 0.78);
		for (let i = 0; i < parts; i++) {
			const [t, u] = [i / parts, (i + 1) / parts];
			rope(works, high(t), high(u), 0, 0.034, { stuff: "rope" }, 2);
			rope(works, low(t), low(u), 0, 0.03, { stuff: "rope" }, 2);
			if (i) rope(works, high(t), low(t), 0, 0.012, { stuff: "rope" }, 2);
		}
		for (const end of [-1, 1]) {
			// It pulls on along its own line, down to a stake in the ground.
			const g = f(end * (reach + held));
			rope(
				works,
				high(end < 0 ? 0 : 1),
				g(0, 0.22, w),
				0.06,
				0.034,
				{ stuff: "rope" },
				5,
			);
			tube(
				works,
				[
					[g(-end * 0.12, -0.5, w), 0.08],
					[g(end * 0.1, 0.38, w), 0.07],
				],
				{ stuff: "bark", seed: 21, sides: 8 },
			);
		}
	}
	yield;
	for (let l = -reach; l < reach; l += 0.255) {
		const g = f(l);
		if (r() < 0.02) continue;
		beam(
			works,
			g(0, -0.03, -0.72 - 0.06 * r()),
			g(0, -0.03 + 0.012 * r(), 0.72 + 0.06 * r()),
			[0.045, 0.2],
			{ ...of, seed: Math.floor(r() * 90), shade: 0.78 + 0.35 * r() },
		);
	}
	yield;
	yield* gorgeWalls(stage);
	stage.sight = { at: f(0)(0, 0.6, 0), from: mid.s - 40, to: mid.s - 12 };
}

/**
 * The two faces of the hanging bridge's gorge: over the way, under it and below it a wall each, for their tops are at
 * very different heights. Each turns the corner where the gorge meets the face over the way, or the drop under it.
 */
function* gorgeWalls(stage: Stage): Generator<void> {
	const { crags, visit, plan, land } = stage;
	const steps = (from: number, to: number) =>
		Array.from(
			{ length: Math.round((to - from) / 3) + 1 },
			(_, i) => from + i * 3,
		);
	for (const end of [-1, 1]) {
		const way = land.route.at(plan.mid.s + end * (HANGING.reach + 1)).y;
		const [over, under, below] = [
			yield* gorgeFace(stage, end, 18, [...steps(-42, -6), -4.6]),
			yield* gorgeFace(stage, end, 18, [-2.4, -1.2, 0, 1.2]),
			yield* gorgeFace(stage, end, 18, steps(3, 42)),
		];
		/** As the wall is at `foot`, but `further` along the way, and as far down from it as `down` has it at each height. */
		const turned = (
			foot: Foot,
			down: (h: number) => number,
			further: number,
		): Foot => {
			const at = foot.back!.map(([x, z], k, { length }) =>
				plan.place(
					plan.within(foot.x + x, foot.z + z).along + end * further,
					down(mix(foot.low, foot.high, k / (length - 1))),
				),
			);
			const { x, z } = at[0]!;
			return { ...foot, x, z, back: at.map((p) => [p.x - x, p.z - z]) };
		};
		const corner = (
			foot: Foot | undefined,
			down: (h: number) => number,
			far: number,
		) => (foot ? [turned(foot, down, 0), turned(foot, down, far)] : []);
		for (const foot of under) foot.high -= 0.15;
		const walls = [
			[
				...over,
				...corner(over.at(-1), (h) => -2.1 - 0.16 * Math.max(0, h - way), 6),
			],
			[
				...under,
				...corner(under.at(-1), (h) => 1.8 + clamp(0.1 * (way - h), 0, 1.4), 6),
			],
			[...corner(below[0], () => 2, 5).slice(1), ...below],
		];
		for (const [k, feet] of walls.entries())
			if (feet.length > 2)
				yield* wall(
					crags.green,
					feet,
					{
						block: [3.4, 2.3],
						push: k === 1 ? 0.7 : 1.2,
						lean: 0,
						step: 0.42,
						seed: 66 + end + k * 5,
					},
					end < 0 ? visit.side < 0 : visit.side > 0,
				);
	}
}

/** An old pine that has grown out of the cliff, level over the drop. */
function leaningPine(stage: Stage) {
	const { plan, works, random: r } = stage;
	const at = (along: number, up: number, down: number): V => {
		const p = plan.place(along, down);
		return [p.x, plan.mid.y + up, p.z];
	};
	const stem: (readonly [V, number])[] = [
		[at(0, -2.1, 1.6), 0.34],
		[at(0.5, -1.5, 2.8), 0.3],
		[at(1.6, -0.5, 4), 0.27],
		[at(2.6, -0.2, 5.4), 0.22],
		[at(3.2, 0.5, 6.8), 0.17],
		[at(4.6, 1.2, 7.9), 0.1],
	];
	tube(works, stem, { stuff: "bark", seed: 31, sides: 12, lump: 0.2 });
	const pads: (readonly [V, number])[] = [];
	for (const [i, along, up, down, wide] of [
		[2, -1.4, 1.5, 1.2, 1.2],
		[3, 1.8, 1.3, 0.9, 1.3],
		[3, -1.7, 1.1, 1.8, 1.1],
		[4, 1.4, 1.3, 1.6, 1.3],
		[4, -1.2, 1.6, 1.5, 1.1],
		[5, 0.7, 0.8, 0.9, 1.2],
	] as const) {
		const from = stem[i]![0];
		const p = plan.place(along, down);
		const to: V = [
			from[0] + p.x - plan.mid.x,
			from[1] + up,
			from[2] + p.z - plan.mid.z,
		];
		tube(
			works,
			[
				[from, 0.1],
				[amid(from, [to[0], from[1] + up * 0.35, to[2]], 0.55), 0.075],
				[to, 0.035],
			],
			{ stuff: "bark", seed: i, sides: 7, lump: 0.2 },
		);
		pads.push([to, wide]);
	}
	pads.push([stem[5]![0], 1.1]);
	// Flat clouds of needles, one over the other.
	for (const [[x, y, z], wide] of pads)
		for (let k = 0; k < 64; k++) {
			const a = r() * Math.PI * 2;
			const out = wide * Math.sqrt(r());
			plant(
				stage,
				"needles",
				x + Math.cos(a) * out,
				z + Math.sin(a) * out,
				0.3 + 0.12 * r(),
				{ y: y + 0.25 * (1 - (out / wide) ** 2) + 0.12 * r(), stretch: 0.72 },
			);
		}
	stage.sight = {
		at: at(2.5, 0.8, 5.5),
		from: plan.mid.s - 20,
		to: plan.mid.s + 1,
	};
}
