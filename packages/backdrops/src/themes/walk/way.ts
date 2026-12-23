import {
	liesOpen,
	sectionOf,
	type Road as TownRoad,
} from "../../parts/megacity/kinds";
import { noise2 } from "../../parts/value-noise";

/** What the walker (./walker.ts) has to know of the road gone along; `s` is metres along it. */
export type Way = {
	/** Has the road laid as far as `s`. */
	extend(s: number): void;
	/** Its middle there: which way it heads (from +x towards +z), how it turns to a metre (right positive) and rises. */
	at(s: number): {
		x: number;
		y: number;
		z: number;
		heading: number;
		curve: number;
		grade: number;
	};
	/** Metres right of the road's middle that one keeps to. */
	keepAt(s: number): number;
	/** How far ahead the eyes rest, who would look `usual` metres on, and how far right of the middle. */
	aheadAt(s: number, usual: number): number;
	aimAt(s: number): number;
	/** Radians that the eyes are lifted there above what they rest on. */
	liftAt(s: number): number;
	/** Radians that one turns at most to look at a view. */
	turn: number;
	/** 0 to 1: how open the view is from `eye` towards `angle` (from +x towards +z). */
	opennessAt(
		s: number,
		eye: readonly [number, number, number],
		angle: number,
	): number;
	/** 0 to 1: how much one likes to look round there. */
	moodAt(s: number): number;
	/** What draws the eyes there, if there is something: a place in the world. */
	sightAt?(s: number): readonly [number, number, number] | undefined;
};

/** Metres off the middle of a town's streets that one keeps, towards the closed side. */
const ASIDE = 0.2;
/** Going over from one side to the other takes this many metres. */
const OVER = 12;
/** On foot and riding alike the eyes rest no further on than this in a bend, nor beyond the next. */
const NEAR = 17;

/** The way through a town: near the middle, the eyes a little raised and never on a corner's wall. */
export function cityWay(road: TownRoad<string>): Way {
	/** Where one keeps, the changes of the open side smoothed out. */
	const keepAt = (s: number) => {
		const from = Math.floor(s);
		const side = (at: number) => road.at(Math.max(0, at)).open;
		let sum = side(from - OVER / 2) * (1 - (s - from));
		for (let off = 1 - OVER / 2; off < OVER / 2; off++) sum += side(from + off);
		sum += side(from + OVER / 2) * (s - from);
		return (-ASIDE * sum) / OVER;
	};
	return {
		extend: () => {},
		at(s) {
			const p = road.at(s);
			return { ...p, curve: p.bend };
		},
		keepAt,
		aheadAt(s, usual) {
			const bend = road.stretches(s, s + usual).find((g) => g.bend);
			return bend ? Math.min(usual, Math.max(NEAR, bend.from - s)) : usual;
		},
		aimAt: keepAt,
		liftAt: () => 0.16,
		// (The companion goes along in the middle of the view: turned further, over a railing 3 m off.)
		turn: 0.35,
		/** Over the water, the roadway or a square, where the houses stand far off. */
		opennessAt(s, _, angle) {
			const p = road.at(s);
			const off = Math.sin(angle - p.heading);
			if (Math.abs(off) < 0.3) return 0.2;
			return liesOpen(sectionOf(road, p), p.open, off > 0 ? 1 : -1) ? 0.6 : 0;
		},
		moodAt: (s) => noise2(s / 140, 4.5, road.seed),
	};
}
