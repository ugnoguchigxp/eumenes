import type { Program } from "../../parts/backdrop-gl";
import { createDuneTextures, type DuneTextures } from "../../parts/dunes";
import { createRangeTextures, type RangeTextures } from "../../parts/mountains";
import { TILE } from "../../parts/noise";
import { createLavaTextures } from "../../parts/volcano";
import type { FlightPose } from "./course";
import type { FlightCountry } from "./environment";
import {
	desertLand,
	desertOasis,
	isles,
	isMountainous,
	needed,
	plans,
	setDesert,
	setIsle,
	setMassif,
	stock,
	volcanoesMade,
	volcanoOf,
} from "./ground";
import { isleStock } from "./isles";
import { oasesAround } from "./oasis";

/** What stands on each country's ground: its mountains, with the volcanoes' lava, its islands, or its dunes and oases. */
export function createStanding(
	gl: WebGL2RenderingContext,
	anisotropy: EXT_texture_filter_anisotropic | null,
) {
	const range = createRangeTextures(gl, stock, anisotropy, setMassif);
	const drowned = createRangeTextures(gl, isleStock, anisotropy, setIsle);
	const dunes = createDuneTextures(gl, anisotropy, setDesert);
	const lava = createLavaTextures(
		gl,
		volcanoOf.filter((which) => which >= 0).length,
		anisotropy,
	);
	const all = [range, drowned, dunes, lava];
	/** What a country's ground is made of, off the page's thread, before it can be drawn. */
	const under: Record<FlightCountry, RangeTextures | DuneTextures> = {
		clouds: range,
		glacier: range,
		volcano: range,
		ocean: drowned,
		desert: dunes,
	};
	return {
		/** Has the country's made, if it is not yet: some seconds' work, off the page's thread. */
		make(land: FlightCountry, done: () => void, failed: () => void) {
			if (land === "volcano") {
				const run = () => lava.make(volcanoesMade(), done, failed);
				// (With the mountains there already, it was the lava that failed before.)
				if (range.holds(needed[land])) run();
				else range.make(run, failed, needed[land]);
			} else if (isMountainous(land)) range.make(done, failed, needed[land]);
			else under[land].make(done, failed);
		},
		whole: (land: FlightCountry) =>
			isMountainous(land)
				? range.holds(needed[land]) && (land !== "volcano" || lava.whole)
				: under[land].whole,
		/** For a program that draws the country: mountains or islands on units 9 and 10, the volcanoes' lava on 5, the desert on 9 to 12. */
		set(at: Program["at"], land: FlightCountry, { tile, x, z }: FlightPose) {
			const from = [tile[0] * TILE, tile[1] * TILE] as const;
			if (land === "desert") {
				dunes.set(at, desertLand().standing, x, z, ...from, 9);
				gl.uniform4fv(
					at.uOases!,
					oasesAround(desertOasis, from[0] + x, from[1] + z, ...from).data,
				);
			} else if (land === "ocean") drowned.set(at, isles, x, z, ...from, 9);
			else range.set(at, plans[land], x, z, ...from, 9);
			if (land === "volcano")
				lava.set(
					at,
					plans[land],
					volcanoesMade().map(({ crater }) => crater),
					from[0] + x,
					from[1] + z,
					5,
				);
		},
		/** Leaves off what is still being made. */
		stop() {
			for (const one of all) one.stop();
		},
		dispose() {
			for (const one of all) one.dispose();
		},
	};
}
export type Standing = ReturnType<typeof createStanding>;
