/** How high the houses are: by how wide the street is, as the rules of Paris had it from 1784 to 1884. */

/** Metres of each storey, from the ground up. */
export const storeys = [4.4, 3.5, 3.2, 3.0, 2.9, 2.9] as const;

/** Metres to the floor over so many storeys. */
export function heightOf(count: number) {
	return storeys.slice(0, count).reduce((sum, high) => sum + high, 0);
}

/** The highest a wall may be over a street so many metres across, and the radius of the roof's arc over it. */
export function ruleFor(across: number) {
	const wall =
		across < 7.8 ? 11.7 : across < 9.75 ? 14.62 : across <= 20 ? 17.54 : 20;
	return { wall, arc: Math.min(across / 2, 8.5) };
}

/** As many storeys as such a wall has room for. */
export function storeysWithin(wall: number) {
	let count = 1;
	while (count < storeys.length && heightOf(count + 1) <= wall + 0.05) count++;
	return count;
}
