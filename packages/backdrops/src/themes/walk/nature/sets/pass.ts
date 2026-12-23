import { wall, type Foot } from "../../../../parts/crags/shape";
import {
	archRing,
	block,
	courses,
	frameAt,
	type Frame,
} from "../../../../parts/works/shape";
import { BORE, ROAD_HALF, SPAN } from "../lies";
import {
	beside,
	fernsOnRock,
	footing,
	frameOf,
	middleFrame,
	rocksBeside,
	tree,
	undergrowth,
	type Setting,
	type Stage,
} from "../stage";
import { guardRail } from "./paths";
import { pier } from "./water";
import { flank } from "./woods";

/** A bridge of stone on one great arch, over a gorge. */
function* bridge(stage: Stage): Generator<void> {
	const { works, land, plan, visit, crags, random: r } = stage;
	const { mid } = plan;
	const f = middleFrame(stage);
	const of = { stuff: "stone" as const };
	const radius = 13.5;
	const deep = 1.15;
	const spring = -radius - deep - 0.5;
	const half = ROAD_HALF + 0.55;
	const deck = (l: number) => land.route.at(mid.s + l).y - mid.y;
	/** (The way bends a little on it: its walls go with it.) */
	const bent: Frame = (l, h, w) =>
		frameOf(land.route.at(mid.s + l))(0, h - deck(l), w);
	archRing(
		works,
		f,
		{
			middle: 0,
			spring,
			radius,
			deep: 1,
			from: -half + 0.3,
			to: half - 0.3,
			wedges: 46,
			rows: 3,
		},
		{ ...of, shade: 0.76 },
		r,
	);
	yield;
	for (const w of [-half, half]) {
		archRing(
			works,
			f,
			{
				middle: 0,
				spring,
				radius: radius + 0.05,
				deep,
				from: w - 0.32,
				to: w + 0.32,
				wedges: 41,
			},
			of,
			r,
		);
		yield;
		courses(
			works,
			bent,
			{
				from: -SPAN - 3.1,
				to: SPAN + 3.1,
				low: -20,
				high: 1,
				course: 0.5,
				long: [0.8, 1.6],
				thick: 0.55,
				aside: w,
				has(l, h) {
					if (h > deck(l) + 0.62) return false;
					if (
						h > spring
							? Math.hypot(l, h - spring) < radius + deep + 0.2
							: Math.abs(l) < radius + 0.2
					)
						return false;
					const [x, y, z] = bent(l, h, w);
					return y > land.height(x, z) - 0.8;
				},
			},
			of,
			r,
		);
		yield;
		for (let l = -SPAN - 3; l < SPAN + 3; l += 1.3)
			block(
				works,
				bent,
				[l + 0.65, deck(l + 0.65) + 0.74, w],
				[1.3, 0.24, 0.72],
				{ ...of, shade: 0.9 + 0.18 * r(), seed: Math.floor(r() * 90) },
			);
		for (const l of [-SPAN - 3.3, SPAN + 3.3])
			pier(stage, bent, l, w, deck(l) + 0.2);
	}
	yield;
	for (const end of [-1, 1]) {
		const feet: Foot[] = [];
		for (let down = -26; down <= 30; down += 3) {
			const along = end * (SPAN - 2.4 + 0.08 * down) + 3 * Math.sin(down / 26);
			const p = plan.place(along, down);
			const q = plan.place(along + end * 3, down);
			const g = plan.place(along - end * 7, down);
			const low = footing(stage, g.x, g.z) - 1;
			const high =
				footing(stage, q.x, q.z) + (Math.abs(down) < 3.4 ? -0.6 : 0.1);
			if (high - low > 3) feet.push({ x: p.x, z: p.z, low, high });
		}
		if (feet.length > 2)
			yield* wall(
				crags.green,
				feet,
				{ block: [3.6, 2.4], push: 1.3, lean: 0.2, step: 0.5, seed: 87 + end },
				end < 0 ? visit.side < 0 : visit.side > 0,
			);
	}
}

/** An old brick viaduct that crosses over the road, nothing going over it any more. */
function* viaduct(stage: Stage): Generator<void> {
	const { works, land, plan, random: r } = stage;
	const { mid } = plan;
	// (Its own way runs across: `l` is metres towards the road's right.)
	const f = frameAt([mid.x, mid.y, mid.z], mid.heading + Math.PI / 2);
	const of = { stuff: "brick" as const };
	const radius = 3.7;
	const bay = radius * 2 + 1.7;
	const spring = 3.1;
	const top = spring + radius + 1.5;
	const half = 1.75;
	const arches = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
	for (const k of arches) {
		archRing(
			works,
			f,
			{
				middle: k * bay,
				spring,
				radius,
				deep: 0.42,
				from: -half,
				to: half,
				wedges: 26,
				rows: 3,
			},
			{ ...of, shade: 0.88 },
			r,
		);
		if (k % 3 === 0) yield;
	}
	const [from, to] = [-4.5 * bay - 0.4, 4.5 * bay + 0.4];
	for (const w of [-half, half]) {
		courses(
			works,
			f,
			{
				from,
				to,
				low: spring,
				high: top + 0.85,
				course: 0.42,
				long: [0.7, 1.1],
				thick: 0.46,
				aside: w,
				has(l, h) {
					const own = l - Math.round(l / bay) * bay;
					return h < spring || Math.hypot(own, h - spring) > radius + 0.44;
				},
			},
			of,
			r,
		);
		yield;
		for (let l = from; l < to; l += 1.1)
			block(works, f, [l + 0.55, top + 0.98, w], [1.1, 0.2, 0.62], {
				stuff: "stone",
				shade: 0.85 + 0.2 * r(),
				seed: Math.floor(r() * 90),
			});
		for (let l = from; l < to; l += 1.1)
			block(works, f, [l + 0.55, top, w * 1.09], [1.1, 0.22, 0.5], {
				stuff: "stone",
				shade: 0.8 + 0.2 * r(),
				seed: Math.floor(r() * 90),
			});
	}
	yield;
	for (const k of [...arches, 5]) {
		const l = (k - 0.5) * bay;
		const [x, , z] = f(l, 0, 0);
		const low = Math.min(-0.4, land.height(x, z) - mid.y - 0.9);
		block(
			works,
			f,
			[l, (low + spring) / 2, 0],
			[1.62, spring - low, half * 2 + 0.2],
			of,
		);
		block(works, f, [l, spring - 0.05, 0], [1.9, 0.26, half * 2 + 0.5], {
			stuff: "stone",
			shade: 0.85,
		});
		block(works, f, [l, low + 0.75, 0], [2, 0.7, half * 2 + 0.6], {
			stuff: "stone",
			shade: 0.8,
		});
		stage.solid.push({ x, z, r: 0.95, what: "pier" });
	}
	// (Closed over the arches: the light does not come through.)
	block(works, f, [0, top - 0.12, 0], [to - from, 0.5, half * 2], {
		stuff: "stone",
		shade: 0.7,
	});
	stage.sight = {
		at: [mid.x, mid.y + 5, mid.z],
		from: mid.s - 48,
		to: mid.s - 6,
	};
}

/** Under a spur of the hill: old stones, wet and green, and the light at the other end. */
function* tunnel(stage: Stage): Generator<void> {
	const { works, land, plan, random: r } = stage;
	const { mid } = plan;
	const of = { stuff: "stone" as const };
	const radius = 2.65;
	const spring = 1.75;
	const deck = (l: number) => land.route.at(mid.s + l).y - mid.y;
	const bent: Frame = (l, h, w) =>
		frameOf(land.route.at(mid.s + l))(0, h - deck(l), w);
	const course = 0.62;
	for (let l = -BORE - 0.6; l < BORE + 0.6; l += course) {
		const y = deck(l + course / 2);
		const p = land.route.at(mid.s + l + course / 2);
		const f = frameAt([p.x, p.y, p.z], p.heading + Math.PI / 2);
		archRing(
			works,
			f,
			{
				middle: 0,
				spring,
				radius,
				deep: 0.45,
				from: -course / 2,
				to: course / 2,
				wedges: 17,
			},
			{ ...of, shade: 0.72 },
			r,
		);
		for (const w of [-radius - 0.2, radius + 0.2])
			for (let h = -0.3; h < spring; h += 0.41)
				block(
					works,
					bent,
					[l + course / 2, y + h + 0.2, w],
					[course, 0.41, 0.45],
					{ ...of, shade: 0.62 + 0.2 * r(), seed: Math.floor(r() * 90) },
				);
		if (Math.round(l / course) % 6 === 0) yield;
	}
	// A face of bigger stones at each end, a step wider than the hill behind it.
	for (const end of [-1, 1]) {
		const p = land.route.at(mid.s + end * (BORE + 0.9));
		const f = frameAt([p.x, p.y, p.z], p.heading + Math.PI / 2);
		archRing(
			works,
			f,
			{
				middle: 0,
				spring,
				radius: radius - 0.03,
				deep: 0.85,
				from: -0.5,
				to: 0.42,
				wedges: 19,
			},
			{ ...of, shade: 1.02 },
			r,
		);
		courses(
			works,
			f,
			{
				from: -6.6,
				to: 6.6,
				low: -0.6,
				high: 7.4,
				course: 0.52,
				long: [0.7, 1.35],
				thick: 0.8,
				aside: 0,
				has: (l, h) =>
					(h > spring
						? Math.hypot(l, h - spring) > radius + 0.95
						: Math.abs(l) > radius + 0.02) &&
					h < 7.3 - 0.52 * Math.max(0, Math.abs(l) - 3.2),
			},
			of,
			r,
		);
		block(works, f, [0, 7.55, 0], [6.8, 0.34, 1.15], { ...of, shade: 0.95 });
		yield;
	}
	stage.sight = {
		at: [mid.x, mid.y + 2, mid.z],
		from: mid.s - 50,
		to: mid.s - BORE,
	};
}

/** The old road over the pass, the only paved one: bends, a bridge, or trees all along it. */
export const pass: Setting = function* (stage) {
	const { visit, plan, random: r, works, crags } = stage;
	const { mid } = plan;
	const special =
		visit.unique === "brickArches" || visit.unique === "stoneTunnel";
	const bridged = plan.decks.length > 0;
	if (visit.unique === "brickArches") yield* viaduct(stage);
	else if (visit.unique === "stoneTunnel") yield* tunnel(stage);
	else if (bridged) yield* bridge(stage);
	/** Metres from the middle that what is built there takes up. */
	const taken = bridged
		? SPAN + 4
		: visit.unique === "stoneTunnel"
			? BORE + 2
			: visit.unique
				? 4
				: 0;
	const rails: [number, number][] = taken
		? [
				[visit.from + 6, mid.s - taken],
				[mid.s + taken, visit.to - 6],
			]
		: [[visit.from + 6, visit.to - 6]];
	for (const [a, b] of rails)
		if (b - a > 4) guardRail(stage, a, b, visit.side * (ROAD_HALF + 0.62));
	yield;
	if (visit.dress === "avenue") {
		// All of one kind: cherries, or maples. Each has its own month.
		const name = visit.index % 2 ? "maples" : "roadsideCherries";
		for (let s = visit.from + 4, k = 0; s < visit.to - 3; s += 7.4, k++) {
			if (Math.abs(s - mid.s) < taken + 2) continue;
			for (const side of [-1, 1]) {
				const { x, z } = beside(
					stage,
					s + side * 1.8,
					side * (ROAD_HALF + 2.5 + 0.4 * r()),
				);
				tree(stage, x, z, 8.6 + 1.6 * r(), { name });
			}
		}
	} else {
		// The hill is held back with stones where it comes down to the road.
		for (const [a, b] of rails) {
			const feet: Foot[] = [];
			for (let s = a + 6; s < b - 6; s += 2) {
				const u = -visit.side * (ROAD_HALF + 1.15);
				const p = beside(stage, s, u);
				const q = beside(stage, s, u * 1.55);
				const high = footing(stage, q.x, q.z) + 0.25;
				feet.push({
					x: p.x,
					z: p.z,
					low: p.p.y - 0.4,
					high: Math.max(p.p.y + 0.35, high),
				});
			}
			if (feet.length > 3)
				yield* wall(
					crags.green,
					feet,
					{ block: [0.75, 0.5], push: 0.2, lean: 0.2, step: 0.16, seed: 23 },
					visit.side > 0,
				);
		}
		yield* flank(stage, visit.from + 3, mid.s - taken, 9);
		yield* flank(stage, mid.s + taken, visit.to - 2, 9);
	}
	yield;
	// Milestones, lettered with nothing one can read.
	for (const s of [visit.from + 18, visit.to - 22]) {
		const { x, z, p } = beside(stage, s, -visit.side * (ROAD_HALF + 0.62));
		if (Math.abs(s - mid.s) < taken + 2) continue;
		block(
			works,
			frameAt([x, footing(stage, x, z), z], p.heading),
			[0, 0.28, 0],
			[0.2, 0.8, 0.2],
			{ stuff: "stone", seed: 4, shade: 1.1 },
		);
	}
	yield* fernsOnRock(stage, 0.02);
	yield* rocksBeside(stage, {
		every: 14,
		off: [3.4, 8],
		across: [0.5, 2.2],
		pattern: "outcrop",
	});
	yield;
	yield* undergrowth(stage, special ? 120 : 140);
};
