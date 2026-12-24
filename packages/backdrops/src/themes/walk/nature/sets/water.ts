import { limb, stack, wall, type Foot } from "../../../../parts/crags/shape";
import { layStream } from "../../../../parts/streams/shape";
import { noise2 } from "../../../../parts/value-noise";
import { mix, smooth, type V } from "../../../../parts/vector";
import {
	archRing,
	block,
	courses,
	tube,
	type Frame,
} from "../../../../parts/works/shape";
import { BEHIND, inTheOpen, POND, POOL } from "../lies";
import {
	between,
	beside,
	faceOf,
	fernsOnRock,
	footing,
	middleFrame,
	plant,
	rocksBeside,
	strew,
	tree,
	undergrowth,
	type Feeler,
	type Setting,
	type Stage,
} from "../stage";
import { mooredBoat } from "./boat";
import { boards, ropeRail } from "./paths";
import { flank } from "./woods";

/** Rocks in a brook's bed and along its edge, from `from` to `to` metres down it. */
function* rocksInBed(
	stage: Stage,
	many: number,
	from: number,
	to: number,
	most = 1.7,
): Generator<void> {
	const { plan, random: r } = stage;
	const bed = plan.stream!.filter((_, i, all) => {
		const { down } = plan.within(all[i]!.x, all[i]!.z);
		return down > from && down < to;
	});
	for (let k = 0; k < many; k++) {
		const p = bed[Math.floor(r() * bed.length)]!;
		const off = (r() < 0.5 ? -1 : 1) * p.half * (0.3 + 1.05 * r());
		const [c, s] = [Math.cos(plan.mid.heading), Math.sin(plan.mid.heading)];
		strew(stage, p.x + c * off, p.z + s * off, 0.35 + most * r() ** 2.2, {
			pattern: r() < 0.25 ? "heap" : "single",
		});
		yield;
	}
}

/** The stone that a bridge's low wall ends at. */
export function pier(
	{ works, random: r }: Stage,
	frame: Frame,
	l: number,
	w: number,
	deck: number,
) {
	const of = { stuff: "stone" as const, seed: Math.floor(r() * 90) };
	block(works, frame, [l, deck + 0.02, w], [0.62, 1.5, 0.76], of);
	block(works, frame, [l, deck + 0.83, w], [0.74, 0.16, 0.88], {
		...of,
		shade: 1.05,
	});
}

/** An old arch of wedged stones, with a low wall either side of the way. */
function stoneArch(stage: Stage) {
	const { works, random: r, land } = stage;
	const f = middleFrame(stage);
	const of = { stuff: "stone" as const };
	const radius = 3.1;
	const deep = 0.6;
	const spring = -radius - deep - 0.06;
	const half = 1.35;
	const deck = (l: number) =>
		land.route.at(stage.plan.mid.s + l).y - stage.plan.mid.y;
	archRing(
		works,
		f,
		{
			middle: 0,
			spring,
			radius,
			deep,
			from: -half + 0.2,
			to: half - 0.2,
			wedges: 24,
			rows: 3,
		},
		{ ...of, shade: 0.8 },
		r,
	);
	for (const w of [-half, half]) {
		archRing(
			works,
			f,
			{
				middle: 0,
				spring,
				radius: radius + 0.05,
				deep: 0.66,
				from: w - 0.3,
				to: w + 0.3,
				wedges: 17,
			},
			of,
			r,
		);
		courses(
			works,
			f,
			{
				from: -7.2,
				to: 7.2,
				low: spring - 1.6,
				high: 0.8,
				course: 0.33,
				long: [0.45, 0.95],
				thick: 0.5,
				aside: w,
				has(l, h) {
					if (
						Math.hypot(l, Math.max(0, h - spring)) < radius + deep + 0.12 &&
						h > spring
					)
						return false;
					if (h <= spring && Math.abs(l) < radius + 0.1) return false;
					if (h > deck(l) + 0.38) return false;
					const [x, y, z] = f(l, h, w);
					return y > land.height(x, z) - 0.7;
				},
			},
			of,
			r,
		);
		for (let l = -7.2; l < 7.2; l += 0.95)
			block(works, f, [l + 0.47, deck(l + 0.47) + 0.49, w], [0.95, 0.2, 0.64], {
				...of,
				shade: 0.9 + 0.2 * r(),
				seed: Math.floor(r() * 90),
			});
		for (const l of [-7.45, 7.45]) pier(stage, f, l, w, deck(l));
	}
}

/**
 * Peeled poles to hold on to on a bridge, `from` so many metres along from the scene's middle `to` so many:
 * `out` metres to either side of the way's own middle, or to one only, their posts as far down as `low`.
 */
function poleRails(
	stage: Stage,
	[from, to]: readonly [number, number],
	out: number,
	low = -0.5,
	sides: readonly number[] = [-1, 1],
) {
	const { works } = stage;
	const f = middleFrame(stage);
	const bays = Math.max(3, Math.round((to - from) / 2.6));
	for (const side of sides.map((s) => s * out)) {
		for (let k = 0; k <= bays; k++) {
			const l = mix(from + 0.3, to - 0.3, k / bays);
			tube(
				works,
				[
					[f(l, low, side), 0.055],
					[f(l, 1, side), 0.05],
				],
				{ stuff: "plank", seed: 3, sides: 7 },
			);
		}
		for (const h of [0.5, 0.95])
			tube(
				works,
				[
					[f(from, h, side), 0.045],
					[f(to, h, side), 0.04],
				],
				{ stuff: "plank", seed: 8, sides: 7, lump: 0.1 },
			);
	}
}

/** Two felled trunks, poles laid across them, and a handrail on one side. */
function logBridge(stage: Stage, half: number) {
	const { works, random: r } = stage;
	const f = middleFrame(stage);
	for (const w of [-0.55, 0.55])
		tube(
			works,
			[
				[f(-half - 0.7, -0.42, w), 0.27],
				[f(0, -0.36, w), 0.25],
				[f(half + 0.7, -0.42, w), 0.23],
			],
			{ stuff: "bark", seed: w > 0 ? 4 : 9, sides: 12, lump: 0.08 },
		);
	for (let l = -half; l <= half; l += 0.175)
		tube(
			works,
			[
				[f(l, -0.07, -0.95 - 0.12 * r()), 0.082],
				[f(l + 0.04 * (r() - 0.5), -0.07, 0.95 + 0.12 * r()), 0.074],
			],
			{
				stuff: "plank",
				seed: Math.floor(r() * 90),
				sides: 7,
				shade: 0.8 + 0.3 * r(),
			},
		);
	poleRails(stage, [-half, half], 1);
}

/** Great flat stones from bank to bank, on two heaps of stones in the bed. */
function slabs(stage: Stage, half: number) {
	const { works, random: r, plan, land } = stage;
	const f = middleFrame(stage);
	const parts = 5;
	const long = (half * 2) / parts;
	for (let k = 0; k < parts; k++) {
		const l = -half + (k + 0.5) * long;
		for (const w of [-0.44, 0.44])
			block(works, f, [l, -0.16 + 0.03 * r(), w], [long, 0.26, 0.86], {
				stuff: "stone",
				seed: Math.floor(r() * 90),
				shade: 0.86 + 0.2 * r(),
			});
		if (k === 0) continue;
		const p = f(-half + k * long, 0, 0);
		const low = land.height(p[0], p[2]) - plan.mid.y - 0.3;
		for (let h = low; h < -0.4; h += 0.32)
			for (const w of [-0.42, 0.42])
				block(
					works,
					f,
					[-half + k * long, h + 0.16, w],
					[0.75 + 0.2 * r(), 0.32, 0.8],
					{
						stuff: "stone",
						seed: Math.floor(r() * 90),
						shade: 0.72 + 0.2 * r(),
					},
				);
	}
}

/** A boulder held in a tree's roots, and water welling up at its foot. */
function* spring(stage: Stage): Generator<void> {
	const { plan, crags, works, random: r } = stage;
	const { x, z } = plan.place(15.5, -6.2);
	const y = footing(stage, x, z);
	yield* stack(
		crags.green,
		{ x, z, low: y - 0.8, high: 3, wide: 1.7, stretch: 1.25, turn: r() * 3 },
		{ block: [1.7, 1.3], push: 0.32, step: 0.2, seed: 81 },
	);
	stage.solid.push({ x, z, r: 2.1, what: "boulder" });
	yield;
	const top: V = [x, y + 2.5, z];
	for (let k = 0; k < 9; k++) {
		const a = (k / 9) * Math.PI * 2 + 0.3 * r();
		const at = (out: number, up: number, turn = 0): V => [
			x + Math.cos(a + turn) * out * 1.12,
			y + up,
			z + Math.sin(a + turn) * out * 1.12,
		];
		const w = 0.16 + 0.12 * r();
		tube(
			works,
			[
				[[top[0], top[1] + 0.35, top[2]], w * 1.3],
				[at(1.05, 2.35, 0.1), w],
				[at(1.8, 1.4, 0.2), w * 0.85],
				[at(2.05, 0.4, 0.1), w * 0.7],
				[at(2.7 + r(), -0.15, -0.1), w * 0.4],
			],
			{ stuff: "bark", seed: k, sides: 8, lump: 0.2 },
		);
	}
	tree(stage, x, z, 11, { name: "maples", y: y + 2.4 });
	// Its water runs out in a thread over the stones to the brook.
	const line = Array.from({ length: 24 }, (_, i) => {
		const t = i / 23;
		const p = plan.place(
			mix(14.6, 3.4, t) + 0.7 * Math.sin(t * 7),
			-4.4 - 5.6 * t,
		);
		return {
			...p,
			level: footing(stage, p.x, p.z) + 0.05,
			half: t < 0.16 ? 0.9 : 0.3,
		};
	});
	for (let i = 1; i < line.length; i++)
		line[i]!.level = Math.min(line[i]!.level, line[i - 1]!.level);
	layStream(stage.stream, line);
	for (let k = 0; k < 12; k++) {
		const p = plan.place(14.6 + 2.8 * (r() - 0.5), -4.4 + 2.6 * (r() - 0.5));
		strew(stage, p.x, p.z, 0.25 + 0.4 * r());
	}
	stage.sight = {
		at: [x, y + 1.6, z],
		from: plan.mid.s - 8,
		to: plan.mid.s + 13,
	};
}

/** A brook over mossy stones, and the way across it. */
export const brook: Setting = function* (stage) {
	const { visit, plan, random: r } = stage;
	layStream(stage.stream, plan.stream!);
	const [deck] = plan.decks;
	const half = deck ? (deck[1] - deck[0]) / 2 : 0;
	if (visit.dress === "maples") stoneArch(stage);
	else if (visit.dress === "mossy") logBridge(stage, half);
	else slabs(stage, half);
	if (visit.unique === "bluePool") {
		const pool = plan.place(0, POOL);
		stage.sight = {
			at: [
				pool.x,
				plan.stream!.find((p) => plan.within(p.x, p.z).down > POOL)!.level,
				pool.z,
			],
			from: plan.mid.s - 20,
			to: plan.mid.s + 3,
		};
	}
	yield;
	if (visit.unique === "spring") yield* spring(stage);
	yield* rocksInBed(
		stage,
		visit.dress === "boulders" ? 110 : 80,
		-40,
		46,
		visit.dress === "boulders" ? 2.6 : 1.6,
	);
	yield;
	yield* rocksBeside(stage, { every: 8, off: [2.2, 5], across: [0.4, 1.6] });
	yield;
	const open = inTheOpen(visit);
	// Maples reach out over the water, and the wood closes behind; but in a meadow.
	for (const [along, down, tall] of [
		[-6.4, 5, 9],
		[6.6, 7.5, 8],
		[-7, -8, 10],
		[7.4, -11, 9],
		[-6.6, 15, 10],
		[8, 19, 9],
	] as const) {
		if (open) break;
		const p = plan.place(along + 1.2 * (r() - 0.5), down);
		if (stage.land.soil(p.x, p.z).path > 2.6)
			tree(stage, p.x, p.z, tall, { name: "maples" });
	}
	if (!open) {
		yield* flank(stage, visit.from + 2, plan.mid.s - half - 8);
		yield* flank(stage, plan.mid.s + half + 8, visit.to - 1);
	}
	yield;
	yield* undergrowth(stage, 210);
};

/** Puffs of spray where water comes down, `high` metres of it. */
function sprayAt(stage: Stage, at: V, high: number, wide: number) {
	for (let k = 0; k < 7; k++)
		stage.puffs.push({
			at: [
				at[0] + wide * 0.8 * (stage.random() - 0.5),
				at[1] + 0.3 + high * 0.1 * stage.random(),
				at[2] + wide * 0.8 * (stage.random() - 0.5),
			],
			wide: 1.4 + 0.16 * high + stage.random(),
			thick: 0.2,
			how: "drift",
			turn: stage.random(),
		});
}

/**
 * The rock round the pool: a bowl open towards the way, notched where the water comes over, and the cliff that goes on
 * from it to both sides. All but the notch stands close before the ground (`faceOf`).
 */
function* bowl(
	stage: Stage,
	foot: {
		middle: number;
		round: number;
		notch: number;
		low: number;
		step: number;
		seed: number;
	},
	top: number,
): Generator<void> {
	const { plan, crags, visit } = stage;
	const { middle, round, notch, low, step, seed } = foot;
	/** From a place before the rock on into it. */
	const feeler = (
		along: number,
		down: number,
		turn: number,
		far: number,
	): Feeler => {
		const from = plan.place(along, down);
		const to = plan.place(along + Math.sin(turn), down - Math.cos(turn));
		return { ...from, dx: to.x - from.x, dz: to.z - from.z, far };
	};
	const angles = (from: number, to: number, by: number) =>
		Array.from(
			{ length: Math.round((to - from) / by) + 1 },
			(_, i) => ((from + i * by) * Math.PI) / 180,
		);
	// (Where the notch ends, seen from the pool's middle.)
	const edge = (Math.asin((notch + 0.9) / round) * 180) / Math.PI;
	const last = Math.max(66, edge + 14);
	const turns = angles(edge, last, (last - edge) / 5);
	const sidesOf = (side: number) =>
		faceOf(
			stage,
			turns.map((t) => feeler(0, middle, side * t, round + 7)),
			0.2,
		);
	const out = (round + 2.2) / 0.8;
	const beyond = (side: number) =>
		faceOf(
			stage,
			Array.from({ length: 11 }, (_, i) =>
				feeler(side * (out + i * 2.8), middle + 3, 0, 20),
			),
			0.3,
		);
	const [left, right] = [yield* sidesOf(-1), yield* sidesOf(1)];
	// (Smoothest, and a hand's breadth behind the water, for as far as that is wide.)
	const notched = [-1, -0.72, -0.36, 0, 0.36, 0.72, 1].map((share): Foot => {
		const along = share * (notch + 0.5);
		const down = middle - round - (Math.abs(share) < 1 ? 0.3 : 0);
		const { x, z } = plan.place(along, down);
		const lies = plan.place(along, down - 0.05 * (top - low));
		return {
			x,
			z,
			low,
			high: top,
			rough: Math.abs(share) < 1 ? 0.22 : 0.6,
			back: [
				[0, 0],
				[lies.x - x, lies.z - z],
			],
		};
	});
	const flip = visit.side > 0;
	const breaks = { lean: 0, push: 1.2, seed };
	yield* wall(
		crags.green,
		[...left.reverse(), ...notched, ...right],
		{ ...breaks, block: [2.8, 1.9], step },
		flip,
	);
	for (const side of [-1, 1]) {
		const next = side < 0 ? left[0] : right.at(-1);
		const feet = yield* beyond(side);
		if (next) feet.unshift(next);
		if (feet.length < 3) continue;
		if (side < 0) feet.reverse();
		yield* wall(
			crags.green,
			feet,
			{ ...breaks, block: [3.4, 2.3], step: 0.42, seed: seed + 4 + side },
			flip,
		);
	}
}

export const waterfall: Setting = function* (stage) {
	const { visit, plan } = stage;
	const { mid } = plan;
	const points = plan.stream!;
	layStream(stage.stream, points);
	const behind = visit.unique === "fallToWalkBehind";
	if (behind) yield* walkBehind(stage);
	else {
		const great = visit.unique === "greatFall";
		const [back, round] = great ? [21, 7.5] : [15, 5.2];
		const wide = points.find(
			(p) => plan.within(p.x, p.z).down > -back - 2,
		)!.half;
		/** The water's level that far down it. */
		const level = (down: number) =>
			points.reduce((best, p) =>
				Math.abs(plan.within(p.x, p.z).down - down) <
				Math.abs(plan.within(best.x, best.z).down - down)
					? p
					: best,
			).level;
		const low = mid.y - 1.9;
		yield* bowl(
			stage,
			{
				middle: -back + round,
				round: round + 0.35,
				notch: wide + 0.5,
				low,
				step: great ? 0.3 : 0.24,
				seed: 36,
			},
			level(-back - 1.2) - 0.12,
		);
		const tiers = great ? [4.5] : visit.dress === "steps" ? [2.6, 5.4] : [];
		for (const [k, off] of tiers.entries()) {
			const from = level(-back - off + 1) - 0.8;
			const feet: Foot[] = [];
			for (let along = -7; along <= 7; along += 1) {
				const p = plan.place(along, -back - off - 0.02 * along * along + 0.35);
				const b = plan.place(along, -back - off - 2);
				feet.push({
					...p,
					low: from,
					high:
						Math.abs(along) < wide + 0.6
							? level(-back - off - 1.2) - 0.12
							: Math.max(from + 0.6, footing(stage, b.x, b.z) + 0.2),
				});
			}
			yield* wall(
				stage.crags.green,
				feet,
				{ block: [2.4, 1.6], push: 0.9, lean: 0.05, step: 0.26, seed: 41 + k },
				visit.side > 0,
			);
		}
		const foot = plan.place(0, -back + 1);
		sprayAt(
			stage,
			[foot.x, mid.y - 1, foot.z],
			level(-back - 1.2) - mid.y,
			wide * 2,
		);
		stage.sight = {
			at: [foot.x, mid.y + (great ? 8 : 4), foot.z],
			from: mid.s - 26,
			to: mid.s + 5,
		};
		const [from, to] = plan.decks[0]!;
		boards(stage, from, to, 1.5, { posts: (x, z) => footing(stage, x, z) });
		// (Open to the fall.)
		poleRails(stage, [from - mid.s, to - mid.s], 0.7, -0.2, [visit.side]);
		yield* fernsOnRock(stage, 0.045);
	}
	yield;
	yield* rocksInBed(stage, 70, behind ? 4 : -14, 44, 1.9);
	yield;
	yield* rocksBeside(stage, { every: 7, off: [2.2, 5], across: [0.4, 1.7] });
	if (!inTheOpen(visit)) {
		yield* flank(stage, visit.from + 2, mid.s - 9);
		yield* flank(stage, mid.s + 9, visit.to - 1);
	}
	yield;
	yield* undergrowth(stage, 210);
};

/** The way goes along a ledge under hanging rock, and the water falls past its open side. */
function* walkBehind(stage: Stage): Generator<void> {
	const { plan, crags, visit } = stage;
	const { mid } = plan;
	const { roof, lip, long } = BEHIND;
	const feet: Foot[] = [];
	for (let l = -long - 4; l <= long + 4; l += 1.6) {
		const near = Math.cos(
			(Math.min(1, Math.abs(l) / (long + 4)) * Math.PI) / 2,
		);
		const p = beside(stage, mid.s + l, -visit.side * (1.75 + 1.3 * (1 - near)));
		feet.push({
			x: p.x,
			z: p.z,
			low: p.p.y - 0.5,
			high: p.p.y + 0.8 + (roof + 1.2) * near ** 0.6,
		});
	}
	// Its face leans out over the way.
	yield* wall(
		crags.green,
		feet,
		{ block: [2.5, 1.7], push: 0.8, lean: -0.1, step: 0.24, seed: 52 },
		visit.side > 0,
	);
	const line = Array.from({ length: 11 }, (_, i): readonly [V, number] => {
		const l = mix(-long * 0.8, long * 0.8, i / 10);
		const swell = Math.cos((l / (long * 0.95)) * (Math.PI / 2)) ** 0.5;
		const p = beside(stage, mid.s + l, visit.side * (lip - 3.35));
		return [
			[p.x, p.p.y + roof + 2.35 - 0.5 * (1 - swell), p.z],
			1.5 + 1.15 * swell,
		];
	});
	yield;
	yield* limb(crags.green, line, {
		block: [2.6, 1.8],
		push: 0.75,
		step: 0.24,
		seed: 55,
	});
	yield;
	// The ledge's outer edge, down to the pool.
	const edge: Foot[] = [];
	for (let l = -long - 5; l <= long + 5; l += 1.6) {
		const p = beside(stage, mid.s + l, visit.side * 1.55);
		const near = Math.cos(
			(Math.min(1, Math.abs(l) / (long + 5)) * Math.PI) / 2,
		);
		edge.push({
			x: p.x,
			z: p.z,
			low: p.p.y - 0.3 - 3.4 * near,
			high: p.p.y - 0.12,
		});
	}
	yield* wall(
		crags.green,
		edge,
		{ block: [2.2, 1.4], push: 0.5, lean: 0.12, step: 0.22, seed: 57 },
		visit.side > 0,
	);
	const foot = plan.place(0, lip + 1);
	sprayAt(stage, [foot.x, mid.y - 3, foot.z], 9, 5);
	stage.sight = {
		at: [foot.x, mid.y + 1.5, foot.z],
		from: mid.s - 9,
		to: mid.s + 3,
	};
	ropeRail(stage, mid.s - long - 3, mid.s + long + 3, visit.side * 1.18, {
		every: 2.4,
		ropes: [0.84],
		chained: true,
	});
	yield* fernsOnRock(stage, 0.03);
}

/** Fog over the water that never quite lifts, and rocks that stand out of it. */
function* morningMist(stage: Stage, half: number): Generator<void> {
	const { plan, random: r } = stage;
	const { level } = plan.pond!;
	for (const [along, down, across] of [
		[-3, -1.2, 2.6],
		[-1.2, 0.3, 1.5],
		[-5, 0.2, 1.1],
	] as const) {
		const p = plan.place(along, POND.off + down);
		strew(stage, p.x, p.z, across, { pattern: "outcrop" });
		yield;
	}
	for (let k = 0; k < 16; k++) {
		const p = plan.place(
			mix(-1, 1, r()) * half,
			POND.off + mix(-0.5, 1.1, r()) * POND.wide,
		);
		stage.puffs.push({
			at: [p.x, level + 0.7 + r(), p.z],
			wide: 9 + 5 * r(),
			thick: 0.38,
			how: "bank",
			turn: r(),
		});
	}
	const at = plan.place(-3, POND.off - 1);
	stage.sight = {
		at: [at.x, level + 1.2, at.z],
		from: plan.mid.s - 26,
		to: plan.mid.s + 2,
	};
}

/** A still pond, and the way along its shore. */
export const pond: Setting = function* (stage) {
	const { visit, plan, random: r, land } = stage;
	const { level, inside } = plan.pond!;
	const half = visit.long * 0.33;
	/** Anywhere over the water or a little beyond its edge. */
	const anywhere = (much = 1) =>
		plan.place(
			mix(-half, half, r()) * much,
			POND.off + mix(-1.15, 1.15, r()) * POND.wide * much,
		);
	const lilies = { lilies: 900, reeds: 260, mirror: 130 }[
		visit.dress as "lilies"
	];
	for (let k = 0; k < lilies; k++) {
		if (k % 150 === 149) yield;
		const { x, z } = anywhere();
		if (inside(x, z) < 0.4) continue;
		if (noise2(x / 5, z / 5, 71) < (visit.dress === "lilies" ? 0.42 : 0.56))
			continue;
		plant(stage, "lily", x, z, 0.8 + 0.7 * r(), { y: level + 0.045 });
	}
	yield;
	const reeds = { lilies: 1500, reeds: 5200, mirror: 1300 }[
		visit.dress as "lilies"
	];
	for (let k = 0; k < reeds; k++) {
		if (k % 150 === 149) yield;
		const { x, z } = anywhere(1.1);
		const deep = inside(x, z);
		if (deep < -1.6) continue;
		// (Between the way and the water only here and there, or one saw nothing of it.)
		const near = 1 - smooth(5, 11, land.soil(x, z).path);
		const thick = noise2(x / 6, z / 6, 72) - 0.26 * near;
		if (
			deep >
				(visit.dress === "reeds" ? 1.4 + 9 * Math.max(0, thick - 0.5) : 1.5) ||
			thick < 0.36
		)
			continue;
		plant(stage, "reed", x, z, 1.1 + 0.75 * r(), {
			y: Math.max(level - 0.1, footing(stage, x, z)),
		});
	}
	if (visit.unique === "mooredBoat") yield* mooredBoat(stage);
	if (visit.unique === "morningMist") yield* morningMist(stage, half);
	yield* rocksBeside(stage, { every: 9, off: [2.4, 9], across: [0.5, 1.6] });
	for (let k = 0; k < 5; k++) {
		const p = plan.place(
			between(stage, -0.62, 0.62) * visit.long,
			POND.off + POND.wide + between(stage, 3, 9),
		);
		if (land.soil(p.x, p.z).bank > 1.5) tree(stage, p.x, p.z, 7 + 4 * r());
	}
	yield;
	yield* undergrowth(stage, 150);
};
