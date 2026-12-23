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
