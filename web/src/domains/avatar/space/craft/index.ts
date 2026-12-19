import { colony } from "./colony";
import { cruiser } from "./cruiser";
import { gate } from "./gate";
import { freighter, tug } from "./haulers";
import { Kit, dice, palette, type Dice } from "./kit";
import { courier, shuttle } from "./ships";
import { station } from "./station";
import { swarm } from "./swarm";

export { SWARM_INNER } from "./swarm";

/** Every facility and every ship of the voyage: each is made by number, none is drawn by hand. */
export const craftKinds = [
	"Station",
	"Cruiser",
	"Colony",
	"Gate",
	"Swarm",
	"Shuttle",
	"Freighter",
	"Courier",
	"Tug",
] as const;
export type CraftKind = (typeof craftKinds)[number];

/** Each builds its craft into the kit and names the style it chose. */
const designs: Record<CraftKind, (kit: Kit, roll: Dice) => string> = {
	Station: station,
	Cruiser: cruiser,
	Colony: colony,
	Gate: gate,
	Swarm: swarm,
	Shuttle: shuttle,
	Freighter: freighter,
	Courier: courier,
	Tug: tug,
};

/**
 * One craft of this kind, the same for the same number and different for another: its build, its
 * proportions, its colours and the pictures on its plating all come from the number. Its middle is
 * at the origin, its longest side is 2, +Y is up and −Z forward. A swarm keeps its star's place at
 * the origin instead, and a gate the middle of its opening, and their farthest part is 1 away.
 * `userData.style` names the build.
 */
export function buildCraft(kind: CraftKind, design: number) {
	const roll = dice(design);
	const look = palette(roll);
	const kit = new Kit();
	const style = designs[kind](kit, roll);
	// A swarm keeps its star, and a gate its opening, at the origin, however uneven its parts.
	const about = kind === "Swarm" || kind === "Gate" ? "origin" : "box";
	const craft = kit.build(look, roll, about);
	craft.name = kind;
	craft.userData.style = style;
	return craft;
}
