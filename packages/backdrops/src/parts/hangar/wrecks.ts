/** What lies in the scrapyard. The files are made by scripts/hangar/wrecks.py. */
export const wreckNames = [
	/** One machine that sits against the wall, in pieces that go to the same place: its back is at the wall. */
	"hulkbody",
	"hulkseat",
	"hulkarm",
	"hulkleft",
	"hulkright",
	/** Torn off others, as they came to lie: about their middles, the longest way across their front. */
	"wrecktorso",
	"wreckhead",
	"wreckarm",
	"wreckleg",
	/** Mounds of scrap, small bits flat on the floor, and what the press puts out. */
	"heapa",
	"heapb",
	"litter",
	"bale",
	/** Of the crane, down from where its rope ends. */
	"claw",
] as const;
export type WreckName = (typeof wreckNames)[number];
