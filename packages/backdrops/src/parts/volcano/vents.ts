import { siteIn, type Layout } from "../mountains/layout";
import { FILLED, type Crater } from "./crater";
import { ownAt, stageAt, type Stage } from "./stages";

/** A crater as it stands in the land, absolute metres. */
export type Vent = {
	/** The same number for the same crater, whenever it is met: its cell. */
	key: string;
	x: number;
	z: number;
	/** How high the lava or water in it stands, or its bare floor lies, as the layout counts heights. */
	y: number;
	/** How large its mountain is against the one in stock. */
	size: number;
	stage: Stage;
	/** 0 to 1, its own: so that no two beat together. */
	own: number;
	/** Metres off, along the ground. */
	off: number;
};

/** The craters within `reach` cells of absolute metres `x`, `z`, the nearest first; `craters` by number in the stock. */
export function ventsNear(
	layout: Layout,
	craters: readonly (Crater | undefined)[],
	x: number,
	z: number,
	reach: number,
) {
	const { cell } = layout;
	const ci = Math.floor(x / cell);
	const cj = Math.floor(z / cell);
	const found: Vent[] = [];
	for (let j = cj - reach; j <= cj + reach; j++)
		for (let i = ci - reach; i <= ci + reach; i++) {
			const site = siteIn(layout, i, j);
			const crater = site && craters[site.which];
			if (!crater) continue;
			const { c, s, flip, tall, foot } = site;
			// (c and s are the turn over the size: turned back and made as large again.)
			const size = 1 / Math.hypot(c, s);
			const u = flip * crater.u * size * size;
			const v = crater.v * size * size;
			const vx = site.x + u * c + v * s;
			const vz = site.z - u * s + v * c;
			const stage = stageAt(i, j);
			const filled = stage === "steaming" ? 0 : FILLED;
			found.push({
				key: `${i},${j}`,
				x: vx,
				z: vz,
				y: (crater.floor + filled) * tall + foot,
				size,
				stage,
				own: ownAt(i, j),
				off: Math.hypot(vx - x, vz - z),
			});
		}
	return found.sort((a, b) => a.off - b.off);
}
