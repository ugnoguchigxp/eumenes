import type { Dive } from "../dive";
import { floorAt } from "../ground";
import type { Part } from "../parts";
import type { Haunt } from "../sight-kit";
import { footprintOf } from "./footprint";
import { planGardens } from "./garden";
import type { Garden, GardenKind, Site } from "./kinds";
import { createWay } from "./way";

/** What decides the growth along one dive, worked out once when it is made ready. */
export function siteOf(dive: Dive, sightParts: readonly Part[]): Site {
	const way = createWay(dive);
	const footprint = footprintOf(sightParts, (x, z) =>
		floorAt(dive.floor, x, z),
	);
	return {
		dive,
		way,
		footprint,
		gardens: planGardens(dive, way, footprint),
	};
}

/** Who lives in each kind of garden: how many, how they keep there and how high over the floor. */
const homes: Record<
	GardenKind,
	Pick<Haunt, "fish" | "mood"> & {
		count: readonly [number, number];
		up: number;
		size?: number;
	}
> = {
	coral: { fish: "reef", mood: "reef", count: [40, 70], up: 2.6 },
	kelp: { fish: "bream", mood: "hover", count: [30, 30], up: 1.5 },
	grove: { fish: "bream", mood: "hover", count: [16, 16], up: 1.5 },
	cold: { fish: "rattail", mood: "hover", count: [6, 6], up: 1.2 },
	sponge: { fish: "rattail", mood: "hover", count: [3, 5], up: 1.2 },
};

/** The fish that live in its gardens. */
export function gardenHaunts(site: Site): Haunt[] {
	return site.gardens.map(({ kind, centre: [x, z], radius, seed }: Garden) => {
		const { fish, mood, count, up } = homes[kind];
		const [low, high] = count;
		return {
			at: [x, floorAt(site.dive.floor, x, z) + up, z],
			radius: radius * 0.6,
			count: low + (seed % (high - low + 1)),
			fish,
			mood,
		};
	});
}
