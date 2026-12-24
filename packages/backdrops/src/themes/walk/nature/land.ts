import { mix, smooth } from "../../../parts/vector";
import type { ViewName } from "./kinds";
import { halfOf, PATH_HALF, planOf, type Plan } from "./lies";
import type { Near, Route, Visit } from "./route";
import { bare, type Soil } from "./soil";
import type { Sight } from "./stage";
import { createViews, type Column } from "./views";

/** Metres from the way within which its scene shapes the ground, and past which only the far view does. */
const OWN = [15, 46] as const;
/** Nearer than this the ground lies as the scene alone has it, and further than that as the land about it (./forms.ts) too. */
const LEVEL = [2.6, 13] as const;
/** Metres before and after the end of a scene over which its ground goes over into the next one's. */
const OVER = 11;
/** What the ground lies under the path, so that it never comes through it. */
const TUCK = 0.3;

const shares = [
	"woods",
	"sand",
	"grass",
	"silver",
	"clear",
] as const satisfies (keyof Soil)[];
/** Makes `into` what lies between it and `other`, `t` of the way. */
function blend(into: Soil, other: Soil, t: number) {
	into.h = mix(into.h, other.h, t);
	for (const key of shares) into[key] = mix(into[key], other[key], t);
	for (const k of [0, 1, 2] as const)
		into.bloom[k] = mix(into.bloom[k], other.bloom[k], t);
}
function clear(soil: Soil) {
	soil.h = 0;
	soil.path = soil.verge = 200;
	soil.bank = 99;
	soil.woods = soil.sand = soil.silver = soil.clear = soil.sea = 0;
	soil.grass = 1;
	soil.bloom[0] = soil.bloom[1] = soil.bloom[2] = 0;
}

/** The ground of a walk along `route`: the far view, and near the way its scene. Everything stands on it. */
export function createLand(route: Route) {
	const views = createViews(route);
	const plans = new Map<number, Plan>();
	function plan(visit: Visit) {
		let own = plans.get(visit.index);
		if (!own) {
			plans.set(visit.index, (own = planOf(route, visit)));
			for (const old of plans.keys())
				if (old < visit.index - 14) plans.delete(old);
		}
		return own;
	}
	let column: Column | undefined;
	const own = bare();
	const next = bare();

	/** How the scenes lie there, near the way: this one's, or between two. */
	function lies(near: Near, x: number, z: number) {
		const visit = route.visitAt(near.s);
		const here = plan(visit);
		clear(own);
		here.lie(own, near, x, z);
		const [back, on] = [near.s - visit.from, visit.to - near.s];
		const least = Math.min(back, on);
		if (least >= OVER) return;
		const other =
			back < on
				? visit.from > 0 && route.visitAt(visit.from - 1)
				: route.visitAt(visit.to + 1);
		if (!other) return;
		clear(next);
		plan(other).lie(next, near, x, z);
		blend(own, next, 0.5 - 0.5 * smooth(0, OVER, least));
	}
	/** How much wider than the earth path the way is there, on either side: a road goes over into it at its ends. */
	function widerAt(s: number) {
		const { scene, from, to } = route.visitAt(s);
		return (
			(halfOf(scene) - PATH_HALF) * smooth(0, 3, Math.min(s - from, to - s))
		);
	}
	/** Puts what the ground is like at (x, z) into `into`. Quickest asked for one `x` after another. */
	function soil(x: number, z: number, into: Soil = bare(), lidded = false) {
		if (column?.x !== x) column = views.column(x);
		clear(into);
		views.far(column, z, into);
		const off = Math.abs(z - column.z);
		const near = off < 130 ? route.near(x, z, OWN[1]) : undefined;
		if (near) {
			into.path = near.away;
			into.verge = near.away - widerAt(near.s);
			lies(near, x, z);
			own.h += views.lying(column, z) * smooth(...LEVEL, near.away);
			blend(into, own, 1 - smooth(...OWN, near.away));
			// A hill that the way goes under: seen from over it, it is whole.
			const { lid, visit } = plan(route.visitAt(near.s));
			if (lid && near.s > lid.from - 2 && near.s < lid.to + 2) {
				const within = near.away < lid.half - 0.8;
				if (within && !lidded) into.h = near.y - 0.05;
				if (lidded) {
					// (Asked just beside it, where the hill stands.)
					const side = near.u < 0 ? -1 : 1;
					const at = { ...near, u: side * lid.half, away: lid.half };
					plan(visit).lie(own, near.away < lid.half ? at : near, x, z);
					into.h =
						own.h +
						0.5 *
							(1 - (near.away / lid.half) ** 2) *
							(near.away < lid.half ? 1 : 0);
				}
			}
		}
		const firm = into.h;
		views.sea(column, z, into);
		if (near) {
			// The way itself keeps to firm ground, however near the water it goes.
			const half = halfOf(route.visitAt(near.s).scene);
			const free = smooth(half + 0.7, half + 4.2, near.away);
			if (free < 1) {
				into.h = mix(Math.max(firm, into.h), into.h, free);
				if (free < 0.5) into.sea = 0;
			}
		}
		if (off < 130) {
			const s = near?.s ?? route.atX(x).s;
			const visit = route.visitAt(s);
			for (const each of [
				visit,
				visit.from > 0 && s - visit.from < 60 && route.visitAt(visit.from - 1),
				visit.to - s < 60 && route.visitAt(visit.to + 1),
			])
				if (each) plan(each).carve?.(into, x, z, near);
			if (near && !lidded) {
				const visit = route.visitAt(near.s);
				const half = halfOf(visit.scene);
				const bridged = plan(visit).decks.some(
					([a, b]) => near.s > a - 0.3 && near.s < b + 0.3,
				);
				if (!bridged && near.away < half + 0.35) {
					const tuck = Math.min(1, (half + 0.35 - near.away) / 0.35);
					into.h = Math.min(into.h, near.y - 0.05 - TUCK * tuck);
					into.sea = 0;
				}
			}
		}
		return into;
	}
	const asked = bare();
	const coasts = new Map<number, Pick<Column, "sea" | "side" | "shore">>();
	return {
		/** What there is to look at in the scenes put up so far (./sets/), by their number. */
		sights: new Map<number, Sight>(),
		route,
		seed: route.seed,
		soil,
		height: (x: number, z: number) => soil(x, z, asked).h,
		plan,
		/** How much of a coast there is at `x`, on which side its sea is and how far from z = 0: to within a few metres. */
		coastAt(x: number) {
			const near = Math.round(x / 4);
			let own = coasts.get(near);
			if (!own) {
				if (coasts.size > 2000) coasts.clear();
				const { sea, side, shore } = views.column(near * 4);
				coasts.set(near, (own = { sea, side, shore }));
			}
			return own;
		},
		/** How much each far view stands about there, and the side its sea or its valley is on. */
		viewsAt: (x: number) => {
			const own = views.column(x);
			const { views: there, sea, side, shore } = own;
			const share = (name: ViewName) =>
				there.reduce((sum, v) => sum + (v.view === name ? v.share : 0), 0);
			/** Metres at `z` to the sea of a coast that ends before `x` or begins after it. */
			const seaAway = (z: number) => views.seaAway(own, z);
			return { share, sea, side, shore, seaAway };
		},
	};
}
export type Land = ReturnType<typeof createLand>;
