import type { District, Ground, Style } from "./kinds";
import type { Signs } from "./signs";
import { Wall } from "./writer";

/** The buildings of four to six floors: what a window on a viaduct sees most of. */
export const midrises = [
	"tenants",
	"concrete",
	"flats",
	"office",
	"stairs",
	"corridor",
	"pencil",
	"stepped",
	"glazed",
	"rounded",
	"parking",
] as const;
export type Midrise = (typeof midrises)[number];
export type Type =
	| Midrise
	| Ground
	| "house"
	| "apartment"
	| "farmhouse"
	| "tower"
	| "redevelopment"
	| "vacant";

/** What stands on one plot, settled with the plots round it (./plans.ts) before it is built. */
export type Plan = {
	/** The footprint's middle. */
	x: number;
	z: number;
	w: number;
	d: number;
	type: Type;
	floors: number;
	/** Metres from floor to floor, and from one window's middle to the next one's. */
	storey: number;
	column: number;
	style: Style;
	/** The walls' colour, one of its block's. */
	wall: number[];
	district: District;
	/** A lit shop front on the ground floor. */
	shop: boolean;
	near: boolean;
	/** The plot faces its back street: balconies and shop fronts are on the far side. */
	rear: boolean;
	/** Which end has what stands at one alone: the stairs, the lift, the round corner. */
	hand: -1 | 1;
	signs: Signs;
};

/** Where the walls end and the roof begins. */
export const roofOf = (plan: Plan) => plan.floors * plan.storey;
export const isMidrise = (plan: Pick<Plan, "type" | "floors">) =>
	plan.floors >= 4 &&
	plan.floors <= 6 &&
	(midrises as readonly string[]).includes(plan.type);

/** The stairs outside a building take this much of its front; a round corner has this radius. */
export const STAIRS = 2.9;
export const CORNER = 3;
/** Floors of a building that steps back which stand at its front. */
export const FULL = 3;
/** The own building of a place that has a block to itself: at the back of its ground, a yard before it. */
export function civic(plan: Plan) {
	const [most, share, deep] = {
		school: [50, 0.94, 11] as const,
		hospital: [48, 0.92, 16] as const,
		hall: [46, 0.9, 16] as const,
	}[plan.type as "school" | "hospital" | "hall"];
	const d = Math.min(deep, plan.d * 0.6);
	return {
		w: Math.min(most, plan.w * share),
		d,
		z: plan.z - plan.d / 2 + 1 + d / 2,
	};
}
/** How far a town hall's eaves stand out, and the bands between a narrow building's floors. */
export const EAVES = 0.9;
export const BANDS = 0.26;
/** The part of the front that is one flat wall, where signs may hang: its middle, width, top and place along z. */
export function frontOf(plan: Plan) {
	const { type, hand } = plan;
	if (type === "school" || type === "hospital" || type === "hall") {
		const { w, d, z } = civic(plan);
		return {
			x: plan.x,
			w,
			top: roofOf(plan),
			z: z + d / 2 + (type === "hall" ? EAVES : 0),
		};
	}
	const less = type === "stairs" ? STAIRS : type === "rounded" ? CORNER : 0;
	return {
		x: plan.x - (hand * less) / 2,
		w: plan.w - less,
		top: type === "stepped" ? FULL * plan.storey : roofOf(plan),
		z: plan.z + plan.d / 2 + (type === "pencil" ? BANDS : 0),
	};
}

/** The flags its walls are drawn with. */
export function flagsOf(plan: Plan, extra = 0) {
	return (
		extra |
		(plan.shop ? Wall.shop : 0) |
		(plan.style.era === "old" ? Wall.weathered : 0)
	);
}
