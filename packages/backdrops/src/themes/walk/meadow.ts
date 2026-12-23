import type { GroundUnder } from "../../parts/grass/three";
import { edgeOf } from "./road";
import type { Tile } from "./terrain";

/** Grass grows up to here from the road's middle: to the lip of the ditch, and to the pavement's edging. */
const CLEAR_RIGHT = edgeOf(1) + 0.25;
const CLEAR_LEFT = edgeOf(-1) + 0.4;

/** The ground of the nearest tiles, `size` metres each, as the meadow wants to know it (../../parts/grass). */
export const meadowUnder =
	(
		tileAt: (i: number, j: number) => Tile | undefined,
		size: number,
	): GroundUnder =>
	(x, z, into) => {
		const i = Math.floor(x / size);
		const j = Math.floor(z / size);
		const tile = tileAt(i, j);
		if (!tile) return false;
		const cells = Math.round(Math.sqrt(tile.position.length / 3)) - 1;
		const step = size / cells;
		const fa = (x - i * size) / step;
		const fb = (z - j * size) / step;
		const ca = Math.min(cells - 1, Math.floor(fa));
		const cb = Math.min(cells - 1, Math.floor(fb));
		const ta = fa - ca;
		const tb = fb - cb;
		const v = cb * (cells + 1) + ca;
		const w00 = (1 - ta) * (1 - tb);
		const w10 = ta * (1 - tb);
		const w01 = (1 - ta) * tb;
		const w11 = ta * tb;
		const v10 = v + 1;
		const v01 = v + cells + 1;
		const v11 = v + cells + 2;
		const { position, normal, info } = tile;
		const h =
			position[v * 3 + 1]! * w00 +
			position[v10 * 3 + 1]! * w10 +
			position[v01 * 3 + 1]! * w01 +
			position[v11 * 3 + 1]! * w11;
		const up =
			normal[v * 3 + 1]! * w00 +
			normal[v10 * 3 + 1]! * w10 +
			normal[v01 * 3 + 1]! * w01 +
			normal[v11 * 3 + 1]! * w11;
		const mean = (o: number) =>
			info[v * 4 + o]! * w00 +
			info[v10 * 4 + o]! * w10 +
			info[v01 * 4 + o]! * w01 +
			info[v11 * 4 + o]! * w11;
		const road = mean(0);
		const woods = mean(1);
		const cut = mean(2);
		const sea = mean(3);
		const right =
			tile.side[v]! * w00 +
				tile.side[v10]! * w10 +
				tile.side[v01]! * w01 +
				tile.side[v11]! * w11 >=
			0;
		const clear = right ? CLEAR_RIGHT : CLEAR_LEFT;
		const grows =
			road > clear &&
			up > 0.78 &&
			!(Math.abs(cut) > 0.6 && up < 0.88 && road < 26) &&
			h > 1.6 &&
			sea < 0.5
				? 1
				: 0;
		into[0] = h;
		into[1] = road;
		into[2] = Math.min(1, woods);
		into[3] = grows;
		return true;
	};
