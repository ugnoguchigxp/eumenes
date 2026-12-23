/**
 * The far towers: one to a cell of the world at most, kept clear of the road. A cell is decided
 * when it first comes in reach, far ahead, and is the same ever after.
 */
import { Kind, STRIDE, inks, type Road } from "./kinds";
import { randomOf, scale } from "./writer";

/** Metres to the furthest towers. */
export const REACH = 1300;
const CELL = 58;
/** Metres beyond which only every other cell has its tower. */
const THIN = 650;

export function createTowers(road: Road) {
	const known = new Map<string, { i: number; boxes: number[] }>();
	const decide = (i: number, j: number) => {
		const random = randomOf(road.seed, i, j, 13);
		const x = i * CELL + (random() * 0.5 - 0.25) * CELL;
		const z = j * CELL + (random() * 0.5 - 0.25) * CELL;
		const wide = 24 + random() * 20;
		const clear = wide * 0.75 + 40;
		if (road.near(x, z, clear) < clear || random() < 0.12) return [];
		const height = 90 + random() * random() * 150;
		const tint = scale(inks.concrete, 0.8 + random() * 0.4);
		const deep = wide * (0.7 + random() * 0.5);
		const seed = Math.floor(random() * 997);
		// Its foot is far below the road, wherever that goes.
		const tower = (
			x: number,
			y: number,
			width: number,
			height: number,
			depth: number,
			seed: number,
		) => [
			x,
			y,
			z,
			0,
			width,
			height,
			depth,
			Kind.tower,
			...tint,
			seed,
			// Nothing of the road's: no place along it, no bend.
			0,
			0,
			0,
			0,
			0,
			0,
			0,
		];
		const boxes = tower(x, -40, wide, height, deep, seed);
		if (random() < 0.6)
			boxes.push(
				...tower(
					x + 3,
					height - 40,
					wide * 0.55,
					14 + random() * 40,
					wide * 0.5,
					seed + 1,
				),
			);
		return boxes;
	};
	return {
		/** The towers to be seen from `here`, their places counted from `origin`. */
		near(here: number) {
			const eye = road.at(here);
			const origin: readonly [number, number] = [eye.x, eye.z];
			const cells = Math.ceil(REACH / CELL);
			const ci = Math.round(eye.x / CELL);
			const cj = Math.round(eye.z / CELL);
			// The way only goes on towards +x: what is behind is not asked for again.
			for (const [key, cell] of known) if (cell.i < ci - 2) known.delete(key);
			const boxes: number[] = [];
			for (let i = ci - 2; i <= ci + cells; i++)
				for (let j = cj - cells; j <= cj + cells; j++) {
					const away = Math.hypot(i * CELL - eye.x, j * CELL - eye.z);
					if (away > REACH || (away > THIN && (i + j) & 1)) continue;
					const key = `${i},${j}`;
					let cell = known.get(key);
					if (!cell) known.set(key, (cell = { i, boxes: decide(i, j) }));
					for (let k = 0; k < cell.boxes.length; k++) {
						const off = k % STRIDE;
						boxes.push(
							cell.boxes[k]! - (off === 0 ? eye.x : off === 2 ? eye.z : 0),
						);
					}
				}
			return { origin, boxes };
		},
	};
}
