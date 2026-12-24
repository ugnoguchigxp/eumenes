/**
 * What an area that one can keep to (./environment.ts) is made of, where it is more than the one district it is
 * called by: these, over and over in this order.
 */
import type { District as HangarDistrict } from "../../parts/hangar/kinds";
import type { District as CityDistrict } from "../../parts/megacity/kinds";
import type { WalkArea } from "./environment";

/** Along the canal, and over it to the other bank. */
export const quayside: readonly CityDistrict[] = ["quay", "bridge"];
/** Nothing there comes right after itself: a passage lies between, and out of the command room the way goes down. */
export const hangarAreas: Readonly<
	Record<Exclude<WalkArea<"hangar">, "auto">, readonly HangarDistrict[]>
> = {
	gantry: ["gantry", "passage"],
	floor: ["floor", "passage"],
	guns: ["guns", "passage"],
	command: ["command", "descent", "passage"],
	scrap: ["scrap", "passage"],
};
