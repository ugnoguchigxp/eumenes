/** The machines that stand in the hangar: one model, in three states. Their files are made by scripts/hangar. */

/** What stands in a bay: closed, its hatch open, or with its armour off. */
export const machines = ["closed", "open", "bare"] as const;
export type Machine = (typeof machines)[number];

/** Files of its middle, and those of its left side, which are mirrored for the right. With the armour on, and off. */
export const middles = [
	"head",
	"chest",
	"hatch",
	"belly",
	"hips",
	"pack",
	"bells",
	"cabin",
	"barehead",
	"barechest",
	"barecabin",
	"barepack",
	"barebelly",
	"barehips",
] as const;
export const sides = [
	"shoulder",
	"upperarm",
	"forearm",
	"hand",
	"thigh",
	"shin",
	"foot",
	"barearm",
	"barehand",
	"barethigh",
	"bareshin",
	"barefoot",
] as const;
export type PartName = (typeof middles)[number] | (typeof sides)[number];
export const partNames: readonly PartName[] = [...middles, ...sides];

/** The hatch turns about this line across the machine, `TILT` radians to hang open. */
export const HINGE = { y: 14.4089, z: 2.1724 } as const;
export const TILT = (104 * Math.PI) / 180;

/** The files that a machine is put together from. */
export function partsOf(machine: Machine): readonly PartName[] {
	return partNames.filter((name) =>
		name.startsWith("bare")
			? machine === "bare"
			: machine !== "bare" && (name !== "cabin" || machine === "open"),
	);
}
