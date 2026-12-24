import { Mesh, type Material, type Object3D, type Texture } from "three";
import { colony } from "./colony";
import { cruiser } from "./cruiser";
import { gate } from "./gate";
import { freighter, tug } from "./haulers";
import { dice, type Dice } from "./dice";
import type { CraftKind, Moored } from "./kinds";
import { Kit } from "./kit";
import { moorings } from "./moorings";
import { palette } from "./palette";
import { courier, shuttle } from "./ships";
import { station } from "./station";
import { swarm } from "./swarm";

export { SWARM_INNER } from "./swarm";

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

/**
 * What lies moored round a facility, as one model measured in half the facility's length. Of the
 * facility's own number it has the facility's own colours.
 */
export function buildMoorings(design: number, things: readonly Moored[]) {
	const roll = dice(design);
	const look = palette(roll);
	const kit = new Kit();
	moorings(kit, roll, things);
	const craft = kit.build(look, roll, "own");
	craft.name = "Moorings";
	return craft;
}

/** Lets go of what buildCraft made: its shapes, its materials and the pictures on them. */
export function disposeCraft(craft: Object3D): void {
	craft.traverse((part) => {
		if (!(part instanceof Mesh)) return;
		part.geometry.dispose();
		for (const material of [part.material].flat() as Material[]) {
			for (const value of Object.values(material))
				if ((value as Texture | null)?.isTexture) (value as Texture).dispose();
			material.dispose();
		}
	});
}
