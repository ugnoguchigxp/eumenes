/** All that stands in the hangar besides the machines. Their files are made by scripts/hangar/goods.py. */
export const goodNames = [
	/** On the hull before the corridor's windows: what turns, and what turns it. */
	"gunfoot",
	"gunhouse",
	"gunbarrels",
	/** In the corridor's walls: a heavy door, what is mounted between two of them, and what stands between two windows. */
	"bulkhead",
	"rack",
	"windowpost",
	/** In the command room. */
	"desk",
	"chair",
	/** On the hall's floor, and from its cranes. */
	"clamp",
	"hoses",
	"trolley",
	"toolbox",
	"workbench",
	"scaffold",
	"hook",
	"trestle",
] as const;
export type GoodName = (typeof goodNames)[number];
