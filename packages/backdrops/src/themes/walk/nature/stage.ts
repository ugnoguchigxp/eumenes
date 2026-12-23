import { crag, type Crag } from "../../../parts/crags/shape";
import type { Puff } from "../../../parts/mist/kinds";
import { randomOf } from "../../../parts/megacity/writer";
import { scatter, type Pattern } from "../../../parts/rocks/scatter";
import type { Rock } from "../../../parts/rocks/surface";
import { stream, type Stream } from "../../../parts/streams/shape";
import { plantNames, type PlantName } from "../../../parts/undergrowth/kinds";
import { noise2 } from "../../../parts/value-noise";
import { mix, smooth, type V } from "../../../parts/vector";
import {
	frameAt,
	works,
	type Frame,
	type Works,
} from "../../../parts/works/shape";
import type { GroveName } from "./groves";
import type { Land } from "./land";
import type { Plan } from "./lies";
import type { Visit, WayPoint } from "./route";
import { bare } from "./soil";
import { footOf, groveAt, modelAt } from "./trees";

export type StageTree = {
	/** Its place in ../../../parts/trees/species.ts. */
	model: number;
	x: number;
	y: number;
	z: number;
	tall: number;
	turn: number;
	seed: number;
	shade: number;
};
/** What the eyes go to while one goes from `from` to `to` metres along. */
export type Sight = { at: V; from: number; to: number };

/** All that stands on the ground in one scene. Places are the land's own metres. */
export type Stage = {
	land: Land;
	plan: Plan;
	visit: Visit;
	random: () => number;
	trees: StageTree[];
	/** Damp and mossy rock, and dry rock with turf on it. */
	rocks: { green: Rock[]; dry: Rock[] };
	crags: { green: Crag; dry: Crag };
	works: Works;
	stream: Stream;
	puffs: Puff[];
	/** PLANT numbers each (parts/undergrowth). */
	plants: Record<PlantName, number[]>;
	/** Round what one could not walk through, seen from over it: for tests. */
	solid: { x: number; z: number; r: number; what: string }[];
	/** Clouds lying in the valleys below, at this height. */
	clouds?: number;
	sight?: Sight;
};
/** Puts up a scene bit by bit: a picture has not time for all of it. */
export type Setting = (stage: Stage) => Generator<void>;

export function emptyStage(land: Land, plan: Plan): Stage {
	return {
		land,
		plan,
		visit: plan.visit,
		random: randomOf(land.seed, plan.visit.index, 51),
		trees: [],
		rocks: { green: [], dry: [] },
		crags: { green: crag(), dry: crag() },
		works: works(),
		stream: stream(),
		puffs: [],
		plants: Object.fromEntries(
			plantNames.map((name) => [name, [] as number[]]),
		) as Record<PlantName, number[]>,
		solid: [],
	};
}

/** `u` metres right of the way, `s` along it. */
export function beside(stage: Stage, s: number, u: number) {
	const p = stage.land.route.at(s);
	return {
		x: p.x - Math.sin(p.heading) * u,
		z: p.z + Math.cos(p.heading) * u,
		p,
	};
}
/** The ground's own height there. */
export const footing = (stage: Stage, x: number, z: number) =>
	stage.land.height(x, z);
export const between = (stage: Stage, a: number, b: number) =>
	mix(a, b, stage.random());
/** The frame of the scene's middle: along the way, up from it, and aside to its right. */
export const middleFrame = ({ plan: { mid } }: Stage): Frame =>
	frameAt([mid.x, mid.y, mid.z], mid.heading);
export const frameOf = (p: WayPoint): Frame =>
	frameAt([p.x, p.y, p.z], p.heading);

/** A tree of the grove `name`; by default of the one that the place is in (./trees.ts). */
export function tree(
	stage: Stage,
	x: number,
	z: number,
	tall: number,
	{
		name = groveAt(stage.land, x, z),
		...more
	}: Partial<StageTree> & { name?: GroveName } = {},
) {
	const r = stage.random;
	stage.trees.push({
		model: modelAt(stage.land, name, x, z),
		x,
		z,
		y: footOf((px, pz) => footing(stage, px, pz), x, z, tall),
		tall,
		turn: r() * Math.PI * 2,
		seed: Math.floor(r() * 997),
		shade: 0.92 + 0.16 * r(),
		...more,
	});
	stage.solid.push({ x, z, r: 0.03 * tall, what: "tree" });
}

export type Stony = { dry?: boolean; pattern?: Pattern };
/** Rocks about (x, z), `across` metres of them; none that would lie on the way. */
export function strew(
	stage: Stage,
	x: number,
	z: number,
	across: number,
	{ dry = false, pattern = "single" }: Stony = {},
) {
	const { route } = stage.land;
	for (const rock of scatter({
		kind: dry ? "limestone" : "granite",
		pattern,
		at: [x, z],
		across,
		ground: stage.land.height,
		random: stage.random,
	})) {
		const near = route.near(rock.at[0], rock.at[2], 9);
		if (near && near.away < 1.15 + rock.width * 0.62) continue;
		stage.rocks[dry ? "dry" : "green"].push(rock);
		stage.solid.push({
			x: rock.at[0],
			z: rock.at[2],
			r: rock.width * 0.5,
			what: "rock",
		});
	}
}
/** Rocks by the way now and then, every `every` metres or so, `off` from it. */
export function* rocksBeside(
	stage: Stage,
	{
		every,
		off,
		across,
		side = 0,
		...stony
	}: Stony & {
		every: number;
		off: readonly [number, number];
		across: readonly [number, number];
		/** On which side of the way; on both with 0. */
		side?: number;
	},
): Generator<void> {
	const { visit, random: r } = stage;
	for (
		let s = visit.from + every * r();
		s < visit.to;
		s += every * (0.5 + r())
	) {
		const u = mix(...off, r()) * (side || (r() < 0.5 ? -1 : 1));
		const { x, z } = beside(stage, s, u);
		if (stage.land.soil(x, z).bank < 0.4) continue;
		strew(stage, x, z, mix(...across, r() ** 2), stony);
		yield;
	}
}

/** One low plant; `y` where it does not stand on the ground. */
export function plant(
	stage: Stage,
	name: PlantName,
	x: number,
	z: number,
	size: number,
	{ y, stretch = 1 }: { y?: number; stretch?: number } = {},
) {
	const r = stage.random;
	stage.plants[name].push(
		x,
		(y ?? footing(stage, x, z)) - 0.03,
		z,
		size,
		r() * Math.PI * 2,
		r(),
		0.85 + 0.35 * r(),
		stretch * (0.9 + 0.3 * r()),
	);
}

/** Metres from the way as far as the low plants are set out. */
const FAR = 34;
/**
 * The undergrowth, the wild flowers and the silver grass, wherever the ground says they grow: densest by
 * the way, for `tries` places to a metre of it.
 */
export function* undergrowth(stage: Stage, tries: number): Generator<void> {
	const { land, visit, random: r } = stage;
	const soil = bare();
	const many = Math.round(visit.long * tries);
	const flowers = ["white", "violet", "yellow"] as const;
	for (let k = 0; k < many; k++) {
		if (k % 120 === 119) yield;
		const s = mix(visit.from, visit.to, r());
		const side = r() < 0.5 ? -1 : 1;
		const { x, z } = beside(stage, s, side * (1.25 + FAR * r() ** 1.55));
		land.soil(x, z, soil);
		const { path } = soil;
		if (path < 1.3 || soil.sea > 0 || soil.bank < 0.5) continue;
		// Low where it grows into the path.
		const edge = 0.55 + 0.45 * smooth(1.3, 3, path);
		if (soil.woods > 0.45) {
			if (soil.clear > 0.6 && soil.bank > 6) continue;
			const clump = noise2(x / 5.5, z / 5.5, 12);
			const near = 1 - smooth(4, 26, path);
			if (r() > (0.16 + 1.5 * smooth(0.4, 0.66, clump)) * (0.45 + 0.55 * near))
				continue;
			const wet = 1 - smooth(4, 16, soil.bank);
			const which = noise2(x / 11, z / 11, 19) + 0.25 * wet;
			const name = which > 0.55 ? "fern" : which > 0.4 ? "sasa" : "shrub";
			const size =
				name === "fern"
					? 0.42 + 0.42 * r()
					: name === "sasa"
						? 0.4 + 0.35 * r()
						: 0.4 + 0.6 * r();
			plant(stage, name, x, z, size * edge, { y: soil.h });
			continue;
		}
		if (soil.grass < 0.4) continue;
		if (soil.silver > r()) {
			// (A tall plant needs more room.)
			if (r() < 0.3)
				plant(
					stage,
					"silver",
					x,
					z,
					(1.05 + 0.75 * r()) * (0.62 + 0.38 * smooth(1.6, 4.5, path)),
					{ y: soil.h },
				);
			continue;
		}
		const which = Math.floor(r() * 3) as 0 | 1 | 2;
		if (soil.bloom[which] > r())
			plant(stage, flowers[which], x, z, (0.34 + 0.24 * r()) * edge, {
				y: soil.h,
			});
	}
}

/** Ferns and moss's friends in the ledges of the bare rock so far put up: one corner in so many. */
export function* fernsOnRock(stage: Stage, share: number): Generator<void> {
	const { crags, random: r, land } = stage;
	const { position, normal } = crags.green;
	let tried = 0;
	for (let i = 0; i < position.length; i += 3) {
		if (r() > share || normal[i + 1]! < 0.42) continue;
		const [x, y, z] = [position[i]!, position[i + 1]!, position[i + 2]!];
		if (++tried % 60 === 0) yield;
		const soil = land.soil(x, z);
		if (soil.path < 1.5 || soil.bank < 0.4) continue;
		plant(stage, r() < 0.7 ? "fern" : "sasa", x, z, 0.2 + 0.28 * r(), { y });
	}
}
