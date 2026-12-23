import type { CreatureId } from "../creatures/kinds";

/** What fish they are: silver ones of the open water, dark ones of the deep, bright ones of a reef; middling deep-bodied ones; the rat-tails of the deep floor. */
export const shoalFish = [
	"sardine",
	"lantern",
	"reef",
	"bream",
	"rattail",
] as const;
export type ShoalFish = (typeof shoalFish)[number];

/** How long they are, metres. */
export const usualLength: Record<ShoalFish, number> = {
	sardine: 0.2,
	lantern: 0.12,
	reef: 0.17,
	bream: 0.34,
	rattail: 0.62,
};

/** The fish that are drawn: those of the shoals, and the tuna that hunt them. */
export const finned = [...shoalFish, "tuna"] as const;
export type Finned = (typeof finned)[number];

type Look = {
	/** Their files (../creatures): each fish keeps to one of them by its own number. */
	files: readonly CreatureId[];
	/** How much of a mirror the pale parts of their skin are, 0 to 1. */
	silver: number;
	/** How bright their skin is against the file's; as bright where nothing is said. */
	tone?: number;
	/** Those shorter than this, metres, are pale all over. */
	pale?: number;
};
export const looks: Readonly<Record<Finned, Look>> = {
	sardine: { files: ["sardine"], silver: 0.8 },
	// Dark, or lamps would bleach it until its own lights are lost on it.
	lantern: { files: ["lanternfish"], silver: 0.4, tone: 0.35 },
	reef: { files: ["reef-fish-1", "reef-fish-2", "reef-fish-3"], silver: 0.12 },
	bream: { files: ["bream"], silver: 0.42 },
	// The small ones about the vents are eelpouts.
	rattail: { files: ["rattail"], silver: 0.1, pale: 0.38 },
	tuna: { files: ["tuna"], silver: 0.55 },
};
