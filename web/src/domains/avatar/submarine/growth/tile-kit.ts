import { Vector3, type Matrix4 } from "three";
import { Parts, type Options, type ShapeName } from "../parts";
import type { Rgb } from "../optics/kinds";
import { between } from "../sight-kit";
import { growthProportions } from "./forms";
import {
	Skin,
	type GrowthShape,
	type Site,
	type StoneShape,
	type Tuft,
	type TuftForm,
} from "./kinds";
import { FOOT, stoneTop } from "./stones";

/** What planting on the floor is done with, for the open ground (./tile.ts) and the gardens. */

/** Nothing that keeps still within this of the way, seen from above, comes this close under the craft. */
export const BESIDE = 6;
export const UNDER = 2.5;
/** A thing that would have to shrink below this share of itself to keep under is left out. */
const SMALLEST = 0.45;
/** Metres of height below which a tuft cannot reach the craft, near as this comes to the floor. */
const LOW = 0.7;

/** Ochre, olive, dull rose, grey violet, grey green and rust. */
export const corals: readonly Rgb[] = [
	[0.62, 0.5, 0.34],
	[0.46, 0.44, 0.28],
	[0.66, 0.44, 0.42],
	[0.5, 0.44, 0.56],
	[0.5, 0.58, 0.48],
	[0.68, 0.42, 0.28],
];
export const sponges: readonly Rgb[] = [
	[0.7, 0.55, 0.36],
	[0.54, 0.45, 0.58],
	[0.66, 0.46, 0.36],
];
export const fans: readonly Rgb[] = [
	[0.64, 0.36, 0.32],
	[0.66, 0.46, 0.3],
	[0.54, 0.36, 0.46],
	[0.7, 0.58, 0.36],
];
export const lilies: readonly Rgb[] = [
	[0.78, 0.74, 0.64],
	[0.76, 0.66, 0.48],
	[0.7, 0.52, 0.42],
	[0.66, 0.48, 0.5],
];
export const starfish: readonly Rgb[] = [
	[0.74, 0.46, 0.34],
	[0.68, 0.4, 0.44],
	[0.72, 0.62, 0.42],
];
export const urchinColour: Rgb = [0.3, 0.23, 0.31];
export const glassWhite: Rgb = [0.76, 0.74, 0.67];
export const shellGrey: Rgb = [0.62, 0.6, 0.54];
export const musselBlue: Rgb = [0.24, 0.26, 0.32];
export const bambooIvory: Rgb = [0.74, 0.68, 0.58];
export const slugPink: Rgb = [0.72, 0.56, 0.56];

export const pick = <T>(list: readonly T[], next: () => number) =>
	list[Math.floor(next() * list.length)]!;

/** Many small and few large: between `low` and `high`, by their ratio. */
export const sizeOf = (next: () => number, low: number, high: number) =>
	low * (high / low) ** (next() ** 2);

/** The size of a whole-box shape `across` metres wide, as it was shaped. */
export function boxOf(
	shape: GrowthShape,
	across: number,
): [number, number, number] {
	const [high, deep] = growthProportions[shape];
	return [across, across * high, across * deep];
}

/** The same for one `height` metres high. */
export const tallBox = (shape: GrowthShape, height: number) =>
	boxOf(shape, height / growthProportions[shape][0]);

/** The skin of rock at a depth: shells and lime in the bright water, sponge in the dusk, pale specks below. */
export const rockSkin = (depth: number) =>
	depth <= 45
		? { crust: 0.8, skin: Skin.shallow }
		: depth <= 200
			? { crust: 0.5, skin: Skin.sponge }
			: { crust: 0.3, skin: Skin.deep };

/** The surface of a colony: a brain coral's mazes, a branch's polyps, a sponge's pores. */
const colonySkin: Partial<Record<ShapeName, number>> = {
	massive: Skin.maze,
	thicketA: Skin.polyps,
	thicketB: Skin.polyps,
	thicketC: Skin.polyps,
	pillar: Skin.polyps,
	barrel: Skin.pores,
	tube: Skin.pores,
	glass: Skin.pores,
};

/** The turn that yaws an upright thing by `yaw` and tips it so that its up is `up`. */
export function tipped(yaw: number, up: readonly [number, number, number]) {
	const length = Math.hypot(...up);
	const [x, y, z] = [up[0] / length, up[1] / length, up[2] / length];
	const side = x * Math.cos(yaw) - z * Math.sin(yaw);
	const fore = x * Math.sin(yaw) + z * Math.cos(yaw);
	return [yaw, Math.atan2(fore, y), -Math.asin(side)] as const;
}

/** What is planted: parts and tufts, none of the still ones in the way of the craft. */
export class Planting {
	readonly parts = new Parts();
	readonly tufts: Tuft[] = [];
	constructor(
		readonly site: Site,
		readonly next: () => number,
	) {}

	/** The highest a still thing reaching `reach` metres about (x, z) may stand, in the world. */
	ceiling(x: number, z: number, reach: number) {
		const { off, y } = this.site.way.near(x, z);
		return off - reach < BESIDE ? y - UNDER : Number.POSITIVE_INFINITY;
	}

	/**
	 * Puts a part down, made smaller where it would rise into the craft's way, or not at all:
	 * answers whether it was put.
	 */
	put(
		shape: ShapeName,
		at: readonly [number, number, number],
		size: readonly [number, number, number],
		options: Options = {},
	) {
		const reach = Math.max(size[0], size[2]) / 2;
		const [, pitch = 0, roll = 0] = options.turn ?? [];
		// What leans stands higher by its side's fall.
		const high =
			size[1] + reach * (Math.abs(Math.sin(pitch)) + Math.abs(Math.sin(roll)));
		const k = Math.min(1, (this.ceiling(at[0], at[2], reach) - at[1]) / high);
		if (k < SMALLEST) return false;
		const skin = colonySkin[shape];
		this.parts.put(shape, at, [size[0] * k, size[1] * k, size[2] * k], {
			...(skin !== undefined && { skin, crust: 1 }),
			...options,
		});
		return true;
	}

	/** Puts a tuft down; tall weed too is kept under the craft's way (kelp stands clear of it aside). */
	tuft(
		form: TuftForm,
		at: readonly [number, number, number],
		size: number,
		yaw = this.next() * Math.PI * 2,
	) {
		const high =
			size < LOW || form === "kelp"
				? size
				: Math.min(size, this.ceiling(at[0], at[2], size / 2) - at[1]);
		if (high < size * SMALLEST) return;
		this.tufts.push({
			form,
			at: [at[0], at[1], at[2]],
			size: high,
			yaw,
			look: Math.floor(this.next() * 4),
			tint: this.next() < 0.5 ? 0 : 1,
		});
	}
}

/** A boulder or a heap of them that has been laid down, for what grows on it and by it. */
export type Boulder = {
	shape: StoneShape;
	at: readonly [number, number, number];
	size: readonly [number, number, number];
	matrix: Matrix4;
};

/** Where in the world the face of a boulder is at (lx, lz) of its own square, from -0.5 to 0.5. */
export function onBoulder(
	{ shape, matrix }: Boulder,
	lx: number,
	lz: number,
): [number, number, number] {
	// Between the stones of a heap it is found nearer the middle.
	for (let k = 1; ; k *= 0.6) {
		const y = stoneTop(shape, lx * k, lz * k);
		if (y > FOOT + 0.05 || k < 0.1)
			return new Vector3(lx * k, y, lz * k).applyMatrix4(matrix).toArray();
	}
}

/** One of a bundle of glass sponges, or the barrel that grows among them: how far off and how it leans. */
export type Sponge = {
	shape: "glass" | "barrel";
	dx: number;
	dz: number;
	size: [number, number, number];
	lean: [number, number];
};

/** A sponge of the deep alone, or three to seven from one hold, most of them small. */
export function sponging(next: () => number): Sponge[] {
	const many = next() < 0.45 ? 3 + Math.floor(next() * 5) : 1;
	return Array.from({ length: many }, (_, i) => {
		const h = sizeOf(next, 0.2, many > 1 && i ? 1.1 : 1.8);
		const a = next() * Math.PI * 2;
		const away = i ? 0.15 + next() * 0.6 : 0;
		const [dx, dz] = [Math.cos(a) * away, Math.sin(a) * away];
		const barrel = i > 0 && next() < 0.15;
		return {
			shape: barrel ? ("barrel" as const) : ("glass" as const),
			dx,
			dz,
			size: barrel
				? tallBox("barrel", h * 0.6)
				: [h * between(next, 0.55, 0.85), h, h * between(next, 0.55, 0.85)],
			// Away from its neighbours, and every one a little off the upright.
			lean: [
				dx * 0.5 + (next() - 0.5) * 0.45,
				dz * 0.5 + (next() - 0.5) * 0.45,
			],
		};
	});
}
