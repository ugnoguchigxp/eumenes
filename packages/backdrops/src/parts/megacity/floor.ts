import { BLOCK, LAP, sectionOf, type Road, type Section } from "./kinds";

/** Metres from the walk down to what lies beyond it. */
const lower: Record<Section["beyond"], number> = {
	wall: 0,
	road: 0.16,
	canal: 1.7,
	track: 1.25,
	square: 0,
};

/**
 * The ground of one block of the road, from the houses on one side to those on the other, a row of
 * corners a metre: the walk, its kerb, and beyond that the carriageway or the water lower down.
 * Under a bridge the water goes on from bank to bank.
 */
export function layFloor(road: Road<string>, index: number) {
	const from = index * BLOCK;
	const start = road.at(from);
	const position: number[] = [];
	/** `s`, less whole laps, and `u`. */
	const path: number[] = [];
	const corners: number[] = [];
	for (let i = 0; i < BLOCK; i++) {
		const middle = road.at(from + i + 0.5);
		const { open } = middle;
		const { closed, right, far, beyond, both } = sectionOf(road, middle);
		const low = -lower[beyond];
		const edge = right + 0.1;
		/** Whether it is as low there as what lies beyond the walk. */
		const sunk = (across: number) => far > 0 && across > right + 0.105;
		const outer = far
			? [right + 0.11, far / 2 + 2, far * 0.8, far + 1]
			: [0.3, 0.5, 0.7, 1].map((more) => right + more);
		const wide = far + 1;
		const strips = both
			? [
					[-edge, -right / 2, 0, right / 2, edge],
					[-wide, -wide / 2, 0, wide / 2, wide],
				]
			: [[-closed - 1, -closed / 2, 0, right / 2, edge, ...outer]];
		for (const [which, strip] of strips.entries()) {
			const row = path.length / 2;
			for (const end of [0, 1]) {
				const at = road.at(from + i + end);
				const [c, t] = [Math.cos(at.heading), Math.sin(at.heading)];
				for (const across of strip) {
					const u = across * open;
					const drop = which
						? low - (at.lift ?? 0)
						: !both && sunk(across)
							? low
							: 0;
					position.push(
						at.x - t * u - start.x,
						at.y + drop,
						at.z + c * u - start.z,
					);
					path.push((from % LAP) + i + end, u);
				}
			}
			for (let k = 0; k < strip.length - 1; k++) {
				const a = row + k;
				const b = a + strip.length;
				// Seen from above whichever way it runs across.
				if (open > 0) corners.push(a, a + 1, b, a + 1, b + 1, b);
				else corners.push(a, b, a + 1, a + 1, b, b + 1);
			}
		}
	}
	return { position, path, corners };
}
