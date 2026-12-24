/** The machine that stands in the hangar: one model, whose armour comes off group by group. Its files are made by scripts/hangar. */

/** Files of its middle, and those of its left side, which are mirrored for the right: with the armour on, off, and the armour alone. */
const middles = [
	"head",
	"torso",
	"hatch",
	"belly",
	"hips",
	"pack",
	"bells",
	"cabin",
	"barehead",
	"baretorso",
	"barecabin",
	"barepack",
	"barebelly",
	"barehips",
	"platechest",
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
	"platearm",
	"platehand",
	"platethigh",
	"plateshin",
] as const;
type Middle = (typeof middles)[number];
type Sided = (typeof sides)[number];
export type PartName = Middle | Sided;
export const partNames: readonly PartName[] = [...middles, ...sides];

/** The armour alone, as it lies in the machine: the middle of its foot, aside and to the front, and from where to where it goes up. */
export const plates = {
	platechest: { x: 0, z: 0.82, low: 13.72, high: 16.85 },
	platearm: { x: 2.48, z: 0.4, low: 14.01, high: 16.83 },
	platehand: { x: 3.8, z: 0.36, low: 10.86, high: 14.11 },
	platethigh: { x: 1.83, z: 0.44, low: 6.16, high: 11.99 },
	plateshin: { x: 2.47, z: -0.32, low: 1.84, high: 5.8 },
} as const satisfies Partial<
	Record<PartName, { x: number; z: number; low: number; high: number }>
>;
type Plate = keyof typeof plates;

/** What is drawn: each file as it is, those of its right side, and the hatch as it hangs open. */
export type Piece = PartName | `${Sided}_right` | "hatchopen";
export const rightOf = (name: Sided) => `${name}_right` as const;

/** The hatch turns about this line across the machine, `TILT` radians to hang open; how far forward its edge is then, and how high what one steps on. */
export const HINGE = { y: 14.4089, z: 2.1724 } as const;
export const TILT = (104 * Math.PI) / 180;
export const LIP = { y: 14.54, z: 3.66 } as const;

type Group<N extends PartName> = {
	on: readonly N[];
	off: readonly N[];
	/** Its armour alone, where that is worth hanging up. */
	plate?: N & Plate;
};
/** What takes its armour off together. (The chest's hatch and what is behind it: `piecesOf`.) */
const single = {
	head: { on: ["head"], off: ["barehead"] },
	chest: {
		on: ["torso"],
		off: ["baretorso", "barecabin"],
		plate: "platechest",
	},
	belly: { on: ["belly"], off: ["barebelly"] },
	hips: { on: ["hips"], off: ["barehips"] },
	back: { on: ["pack", "bells"], off: ["barepack"] },
} as const satisfies Record<string, Group<Middle>>;
const paired = {
	arm: { on: ["shoulder", "upperarm"], off: ["barearm"], plate: "platearm" },
	hand: { on: ["forearm", "hand"], off: ["barehand"], plate: "platehand" },
	thigh: { on: ["thigh"], off: ["barethigh"], plate: "platethigh" },
	shin: { on: ["shin"], off: ["bareshin"], plate: "plateshin" },
	foot: { on: ["foot"], off: ["barefoot"] },
} as const satisfies Record<string, Group<Sided>>;
type Single = keyof typeof single;
type Paired = keyof typeof paired;
/** A group on its own side: 1 the machine's left, where the files lie (their x is over 0). */
export type Slot = Single | `${Paired}${"+" | "-"}`;
const signs = ["+", "-"] as const;
export const slots: readonly Slot[] = [
	...(Object.keys(single) as Single[]),
	...(Object.keys(paired) as Paired[]).flatMap((name) =>
		signs.map((sign) => `${name}${sign}` as const),
	),
];
/** Those that one sees from a gantry at the height of its chest. */
export const upper: readonly Slot[] = [
	"arm+",
	"arm-",
	"hand+",
	"hand-",
	"chest",
	"head",
];
export const lower: readonly Slot[] = [
	"thigh+",
	"thigh-",
	"shin+",
	"shin-",
	"foot+",
	"foot-",
	"belly",
	"hips",
];
const isSingle = (slot: Slot): slot is Single => slot in single;
const pairedOf = (slot: Exclude<Slot, Single>) =>
	[slot.slice(0, -1) as Paired, slot.endsWith("+") ? 1 : -1] as const;

/** How one stands there: what has its armour off, and whether its hatch hangs open. */
export type Machine = { off: ReadonlySet<Slot>; open: boolean };
/** The pieces that it is put up of. */
export function piecesOf({ off, open }: Machine): Piece[] {
	return slots.flatMap((slot): readonly Piece[] => {
		const bare = off.has(slot);
		if (!isSingle(slot)) {
			const [name, side] = pairedOf(slot);
			const files = paired[name][bare ? "off" : "on"] as readonly Sided[];
			return side > 0 ? files : files.map(rightOf);
		}
		const files = single[slot][bare ? "off" : "on"];
		if (slot !== "chest" || bare) return files;
		return [
			...files,
			...(open ? (["hatchopen", "cabin"] as const) : (["hatch"] as const)),
		];
	});
}
/** The armour of a slot by itself, if it is worth hanging up, and where the middle of its foot is in the machine. */
export function plateOf(slot: Slot) {
	if (isSingle(slot)) {
		const { plate }: Group<Middle> = single[slot];
		return plate && { piece: plate as Piece, ...plates[plate] };
	}
	const [name, side] = pairedOf(slot);
	const { plate }: Group<Sided> = paired[name];
	if (!plate) return undefined;
	const { x, ...rest } = plates[plate];
	return {
		piece: (side > 0 ? plate : rightOf(plate)) as Piece,
		x: x * side,
		...rest,
	};
}
