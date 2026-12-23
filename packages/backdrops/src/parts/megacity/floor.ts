import { BLOCK, LAP, sections, type Road } from "./kinds";

/** Corners across the road. */
const ACROSS = 9;

/**
 * The ground of one block of the road, from the houses on one side to those on the other, a row of
 * corners a metre: the walk, its kerb, and beyond that the carriageway or the water lower down.
 */
export function layFloor(road: Road, index: number) {
	const from = index * BLOCK;
	const start = road.at(from);
	const position: number[] = [];
	/** `s`, less whole laps, and `u`. */
	const path: number[] = [];
	const corners: number[] = [];
	for (let i = 0; i < BLOCK; i++) {
		const { district, open } = road.at(from + i + 0.5);
		const { closed, right, far, beyond } = sections[district];
		const low = beyond === "canal" ? -1.7 : -0.16;
		const inner = [-closed - 1, -closed / 2, 0, right / 2, right + 0.1];
		const outer = far
			? [right + 0.11, far / 2 + 2, far * 0.8, far + 1]
			: [0.3, 0.5, 0.7, 1].map((more) => right + more);
		const row = i * ACROSS * 2;
		for (const end of [0, 1]) {
			const at = road.at(from + i + end);
			const [c, t] = [Math.cos(at.heading), Math.sin(at.heading)];
			for (const across of [...inner, ...outer]) {
				const u = across * open;
				const drop = far && across > right + 0.105 ? low : 0;
				position.push(
					at.x - t * u - start.x,
					at.y + drop,
					at.z + c * u - start.z,
				);
				path.push((from % LAP) + i + end, u);
			}
		}
		for (let k = 0; k < ACROSS - 1; k++) {
			const a = row + k;
			const b = a + ACROSS;
			// Seen from above whichever way it runs across.
			if (open > 0) corners.push(a, a + 1, b, a + 1, b + 1, b);
			else corners.push(a, b, a + 1, a + 1, b, b + 1);
		}
	}
	return { position, path, corners };
}
