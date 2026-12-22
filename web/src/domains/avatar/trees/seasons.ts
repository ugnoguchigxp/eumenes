import type { Year } from "./kinds";
import { clamp } from "../vector";

/** How a kind's foliage stands at a time of the year, each from 0 to 1. */
export type Foliaged = {
	/** The share of the leaves that are down, or not out yet. */
	bare: number;
	/** How far they have turned: 0 green, 1 through all the autumn's colours. */
	turned: number;
	/** How new they are. */
	fresh: number;
	/** The share of the flowers that are open. */
	bloom: number;
};

/** How far along `span` the time is; the year goes round, and a span may run over its end. */
function through(season: number, span: readonly [number, number]) {
	return clamp((season - span[0]) / (span[1] - span[0]));
}

const eased = (t: number) => t * t * (3 - 2 * t);

/**
 * A kind's foliage at `season` (0 to 4 from the start of March). Its leaves come out, stay, turn
 * and fall by its own year; without a `fall` they stay, turning only as bronze as its winters make
 * them.
 */
export function foliageAt(year: Year, season: number): Foliaged {
	const s = ((season % 4) + 4) % 4;
	const thin = year.bare ?? 0;
	const winter = Math.max(0, Math.cos((Math.PI / 2) * (s - 3.5)));
	const fresh = year.flush
		? 1 - eased(through(s, [year.flush[0], year.flush[1] + 0.35]))
		: 0;
	const out = year.flush && year.fall ? eased(through(s, year.flush)) : 1;
	const down = year.fall ? eased(through(s, year.fall)) : 0;
	const { bloom } = year;
	return {
		bare: Math.max(1 - out, down, thin),
		turned: year.turn
			? through(s, year.turn)
			: winter * (year.bronze ?? 0) * 0.45,
		fresh: s < 2 ? fresh : 0,
		bloom: bloom
			? eased(through(s, [bloom[0], bloom[1]])) *
				(1 - eased(through(s, [bloom[2], bloom[3]])))
			: 0,
	};
}
