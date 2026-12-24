import { createRandom } from "../backdrop-gl";
import { spacing, type District, type Ground, type Style } from "./kinds";
import {
	isMidrise,
	midrises,
	type Midrise,
	type Plan,
	type Type,
} from "./plan";
import { signsOn, type Sight } from "./signs";
import type { Lot } from "./town";
import { between, pick, shade } from "./writer";

/**
 * What stands on every plot of a stretch of town, settled for all of them at once and before any is
 * built: the kind of building, its height and its signs. So a building may be other than the one it
 * leans on, and a board on a roof knows what stands before it.
 */

/** How wide a plot each asks for, and how often it stands on one by district, against the others there. */
type Share = Partial<Record<District, number>>;
const choices: Record<Midrise, { wide: [number, number]; share: Share }> = {
	tenants: {
		wide: [3.5, 14],
		share: { shopping: 17, dense: 9, office: 9, suburb: 6 },
	},
	concrete: {
		wide: [4.5, 60],
		share: { shopping: 12, dense: 9, office: 17, suburb: 14 },
	},
	flats: {
		wide: [6, 60],
		share: { shopping: 19, dense: 26, office: 15, suburb: 34 },
	},
	office: {
		wide: [6, 60],
		share: { shopping: 12, dense: 5, office: 20, suburb: 5 },
	},
	stairs: {
		wide: [6.5, 18],
		share: { shopping: 16, dense: 9, office: 12, suburb: 5 },
	},
	corridor: {
		wide: [7, 60],
		share: { shopping: 20, dense: 30, office: 15, suburb: 30 },
	},
	pencil: { wide: [3, 7.2], share: { shopping: 10, dense: 8, office: 5 } },
	stepped: {
		wide: [5.5, 40],
		share: { shopping: 6, dense: 10, office: 9, suburb: 10 },
	},
	glazed: { wide: [4.5, 24], share: { shopping: 4, dense: 1, office: 13 } },
	rounded: {
		wide: [7, 28],
		share: { shopping: 10, dense: 5, office: 14, suburb: 3 },
	},
	parking: { wide: [10, 40], share: { shopping: 22, dense: 5, office: 14 } },
};
/** Picks one that fits, and is not what it leans on. */
function midrise(
	district: District,
	wide: number,
	beside: Type | undefined,
	random: () => number,
): Midrise {
	const fit = midrises.filter((type) => {
		const { wide: room, share } = choices[type];
		return (
			type !== beside && share[district] && wide >= room[0] && wide <= room[1]
		);
	});
	const share = (type: Midrise) => choices[type].share[district]!;
	let left = random() * fit.reduce((sum, type) => sum + share(type), 0);
	for (const type of fit) if ((left -= share(type)) < 0) return type;
	return fit.at(-1) ?? (beside === "concrete" ? "flats" : "concrete");
}

/** Metres from floor to floor, and between the middles of the windows. */
function measures(
	type: Type,
	style: Style,
	w: number,
	random: () => number,
): [storey: number, column: number] {
	const a = random();
	const b = random();
	switch (type) {
		case "tenants":
		case "stairs":
			return [3.1 + a * 0.3, 2.2 + b * 0.6];
		case "flats":
			return [2.95 + a * 0.2, (3.6 + b * 1.4) / 2];
		case "corridor":
			return [2.85 + a * 0.15, w / Math.max(1, Math.round(w / 5.4))];
		case "office":
			return [style.storey + 0.3, 1.6 + b * 0.6];
		case "pencil":
			return [3.2 + a * 0.3, w / 3];
		case "stepped":
			return [3 + a * 0.2, 2 + b * 0.7];
		case "glazed":
			return [3.7 + a * 0.2, 1.5 + b * 0.5];
		case "rounded":
			return [3.4 + a * 0.2, 1.7 + b * 0.5];
		case "parking":
			return [2.9, 5];
		case "tower":
			return [3.9, 1.5 + b * 0.4];
		case "house":
			return [2.9, 3.2 + b * 0.6];
		case "apartment":
			return [2.8, 2.4];
		case "school":
			return [3.8, 3];
		case "hospital":
			return [3.9, 2.4];
		case "hall":
			return [4, 2];
		case "estate":
			return [2.75, 2.7];
		default:
			return [style.storey, 2.6 + b * 1.6];
	}
}

/**
 * How tall a plot's building may be: by district, taller where the town is denser, and the
 * further back the taller, so the skyline rises behind the near streets.
 */
function floorsFor(lot: Lot, random: () => number) {
	const floors = floorsBy(lot, random);
	// Along the first street most buildings are low, so the eye sees over them; now and then a tall one
	// stands right there and fills the view.
	return lot.band === 0 && random() > 0.2
		? Math.max(3, Math.round(floors * 0.6))
		: floors;
}
function floorsBy(lot: Lot, random: () => number) {
	const dense = 0.6 + 0.6 * lot.u;
	const back = Math.min(1, -lot.front / 250);
	switch (lot.district) {
		case "office":
			if (random() < 0.62 - back * 0.25)
				return Math.round(between([4, 9], random) * (0.85 + 0.2 * lot.u));
			return Math.round(
				(between([7, 15], random) + back * between([0, 14], random)) * dense,
			);
		case "shopping":
			return Math.round(between([3, 7], random) * (0.85 + 0.2 * lot.u));
		case "dense":
			return Math.round(
				between([4, 9], random) + back * between([0, 6], random),
			);
		case "suburb":
			return Math.round(between([3, 6], random));
		default:
			return 3;
	}
}

/** What suits the plot, and its floors; those of four to six floors are chosen again (`midrise`). */
function suits(lot: Lot, w: number, random: () => number): [Type, number] {
	const tall = floorsFor(lot, random);
	const roll = random();
	const { era } = lot.style;
	switch (lot.district) {
		case "office":
			if (era === "new")
				return roll < 0.28 && tall >= 8
					? ["tower", tall + 5]
					: roll < 0.68
						? ["office", tall]
						: ["concrete", Math.min(tall, 8)];
			if (era === "mid")
				return roll < 0.55 ? ["office", tall] : ["concrete", Math.min(tall, 9)];
			return ["concrete", Math.min(tall, 8)];
		case "shopping":
			if (w < 12 && roll < 0.75) return ["tenants", Math.min(tall, 9)];
			return roll < 0.9 ? ["concrete", tall] : ["flats", tall + 2];
		case "dense":
			if (roll < 0.5) return ["house", random() < 0.5 ? 3 : 2];
			if (roll < 0.68) return ["apartment", random() < 0.6 ? 2 : 3];
			if (roll < 0.86) return ["flats", Math.max(4, tall)];
			return roll < 0.96 ? ["concrete", Math.min(tall, 5)] : ["vacant", 0];
		case "redevelop":
			return ["redevelopment", 28];
		case "suburb":
			if (roll < 0.74) return ["house", random() < 0.65 ? 2 : 1];
			if (roll < 0.88) return ["apartment", random() < 0.6 ? 2 : 3];
			return roll < 0.94 ? ["flats", Math.min(tall, 8)] : ["vacant", 0];
		case "country":
			return roll < 0.85 ? ["farmhouse", 1] : ["vacant", 0];
	}
}
const groundFloors: Record<Ground, number> = {
	school: 4,
	hospital: 5,
	hall: 4,
	estate: 5,
};

export type Asked = {
	/** Whether a plot's building gets its small things in geometry; without it none does. */
	near?: (lot: Lot) => boolean;
	/** Where the plot begins, if not where it was laid out to. */
	front?: (lot: Lot) => number;
	/** What an eye at z = 0 sees of it all; without it boards stand on the first row alone. */
	sight?: Sight;
};
/** What is built on each of the plots of one stretch (`layBlocks`), or null where one is too small. */
export function planTown(lots: readonly Lot[], asked: Asked = {}) {
	const plans = lots.map((lot) => footprint(lot, asked));
	plans.forEach((plan, i) => {
		if (!plan) return;
		const lot = lots[i]!;
		const random = createRandom(lot.seed ^ 0x2545f491);
		const before = lots[i - 1]?.row === lot.row ? plans[i - 1] : null;
		if (lot.ground) {
			plan.type = lot.ground;
			plan.floors = groundFloors[lot.ground];
		} else {
			[plan.type, plan.floors] = suits(lot, plan.w, random);
			plan.floors = Math.max(1, plan.floors);
			if (isMidrise(plan))
				plan.type = midrise(
					lot.district,
					plan.w,
					before && isMidrise(before) ? before.type : undefined,
					random,
				);
		}
		[plan.storey, plan.column] = measures(
			plan.type,
			plan.style,
			plan.w,
			random,
		);
	});
	signsOn(lots, plans, asked.sight);
	return plans;
}

/** Where on its plot the building stands. */
function footprint(lot: Lot, asked: Asked): Plan | null {
	const random = createRandom(lot.seed);
	const { gap, setback } = spacing[lot.district];
	const front = asked.front?.(lot) ?? lot.front;
	const left = between(gap, random) / 2;
	const right = between(gap, random) / 2;
	const back = between(setback, random);
	const w = lot.x1 - lot.x0 - left - right;
	const depth = front - lot.back - back;
	if (w < 3 || depth < 4) return null;
	// A plot in front stands back from the street before it; one behind, from its back street.
	const d =
		!lot.ground && (lot.district === "dense" || lot.district === "suburb")
			? Math.min(depth, 14)
			: depth;
	return {
		x: lot.x0 + left + w / 2,
		z: lot.rear ? lot.back + back + d / 2 : front - back - d / 2,
		w,
		d,
		type: "vacant",
		floors: 1,
		storey: 3,
		column: 3,
		style: lot.style,
		wall: shade(pick(lot.style.walls, random), random, 0.05),
		district: lot.district,
		shop:
			!lot.rear &&
			!lot.ground &&
			(lot.district === "shopping" ||
				(lot.district !== "suburb" &&
					lot.district !== "country" &&
					lot.band === 0 &&
					random() < 0.4)),
		near: asked.near?.(lot) ?? false,
		rear: lot.rear,
		hand: random() < 0.5 ? -1 : 1,
		signs: {},
	};
}
