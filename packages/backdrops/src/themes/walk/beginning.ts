import { randomOf } from "../../parts/megacity/writer";

/** Once round the ring in space, and past several rounds of a town's districts and of a country's lands. */
const SPREAD = 5000;

/**
 * Metres along its road where a walk through the land of number `seed` begins: anywhere, so that no two
 * walks set out from the same place. (At 0 a town always begins with the first of its districts.)
 */
export const beginningOf = (seed: number) =>
	Math.floor(randomOf(seed, 401)() * SPREAD);
