import type { V } from "../vector";

/**
 * One puff in the air: spray that drifts up from falling water, a jet that bursts out of the rocks now and
 * then, or a bank of fog that hardly stirs. `wide` in metres, `thick` from 0 to 1, `turn` a chance of its
 * own from 0 to 1, by which no two go alike.
 */
export type Puff = {
	at: V;
	wide: number;
	thick: number;
	how: "drift" | "burst" | "bank";
	turn: number;
};
export const ways = { drift: 0, burst: 1, bank: 2 } as const satisfies Record<
	Puff["how"],
	number
>;
