/**
 * How far along in its life a volcano is, so that no two side by side are alike: throwing fire;
 * a lake of lava lying open; the lava skinning over; only steam left; asleep, green, with water in
 * its crater. (A volcano worn down is another kind of mountain, and has no stage.)
 */
export const stages = [
	"erupting",
	"lake",
	"cooling",
	"steaming",
	"asleep",
] as const;
export type Stage = (typeof stages)[number];
/** Those with lava still hot, the first ones of `stages`. */
export const molten: readonly Stage[] = ["erupting", "lake", "cooling"];

/**
 * Cell by cell, along the rows and two on for each row: none of a cell's eight neighbours is at its
 * own stage, and all five are met equally often.
 */
const order = [0, 2, 4, 1, 3] as const;
const turn = (i: number, j: number) => (((i + 2 * j) % 5) + 5) % 5;

/** The stage of the volcano in a cell of its layout (../mountains/layout.ts). */
export const stageAt = (i: number, j: number): Stage =>
	stages[order[turn(i, j)]!]!;

/** A volcano's own number, 0 to 1: so that no two side by side beat together or drift alike. */
export const ownAt = (i: number, j: number) =>
	((((i * 7 + j * 13) % 16) + 16) % 16) / 16;

/** So many cells on both come round again. */
const ROUND = 5 * 16;
/** For the shaders, which count the cells from the first one they are given, `i`, `j`: what `uFirstCell` is. */
export const firstCell = (i: number, j: number) =>
	[((i % ROUND) + ROUND) % ROUND, ((j % ROUND) + ROUND) % ROUND] as const;
/**
 * Of the volcano in cell k of those handed over: `int stageIn(ivec2 k)`, its stage as numbered in
 * `stages`, and `float ownIn(ivec2 k)`, its own number.
 */
export const stageGlsl = /* glsl */ `
uniform ivec2 uFirstCell;
const int STAGES[5] = int[5](${order.join(", ")});
int stageIn(ivec2 k) {
	k += uFirstCell;
	return STAGES[(k.x + 2 * k.y) % 5];
}
float ownIn(ivec2 k) {
	k += uFirstCell;
	return float((k.x * 7 + k.y * 13) % 16) / 16.0;
}
`;
