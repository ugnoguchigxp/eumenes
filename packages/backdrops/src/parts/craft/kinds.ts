/** Every facility and every ship there is: each is made by number, none is drawn by hand. */
export const craftKinds = [
	"Station",
	"Cruiser",
	"Colony",
	"Gate",
	"Swarm",
	"Shuttle",
	"Freighter",
	"Courier",
	"Tug",
] as const;
export type CraftKind = (typeof craftKinds)[number];

/**
 * Small things without a crew that lie moored round a facility: a relay buoy, a stack of containers,
 * a work platform, a bunch of tanks, an aerial and a mirror.
 */
export const mooredKinds = [
	"buoy",
	"stack",
	"scaffolding",
	"tanks",
	"mast",
	"mirror",
] as const;
export type MooredKind = (typeof mooredKinds)[number];
/** One of them: where it lies from the facility's middle and half its length, in half the facility's length. */
export type Moored = {
	kind: MooredKind;
	at: readonly [number, number, number];
	size: number;
	turn: readonly [number, number, number];
};
