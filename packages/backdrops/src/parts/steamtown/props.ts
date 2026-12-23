/** Things modelled by hand (./assets, made by scripts/steamtown). */
import type { Tint } from "../megacity/kinds";

type Foot = {
	size: readonly [width: number, depth: number, height: number];
	tint: Tint;
};
/** Those that stand on the ground, about their middles: how much room each takes, and its colour from afar. */
export const onGround = {
	barrel: { size: [0.62, 0.62, 0.88], tint: [0.2, 0.135, 0.1] },
	chest: { size: [0.8, 0.62, 0.55], tint: [0.19, 0.13, 0.1] },
	topiary: { size: [0.72, 0.72, 1.55], tint: [0.18, 0.21, 0.15] },
	trough: { size: [1.3, 0.52, 0.7], tint: [0.14, 0.15, 0.11] },
	bench: { size: [1.6, 0.62, 0.85], tint: [0.18, 0.13, 0.1] },
	cafetable: { size: [0.65, 0.65, 0.74], tint: [0.26, 0.24, 0.2] },
	cafechair: { size: [0.42, 0.46, 0.88], tint: [0.17, 0.11, 0.08] },
	hydrant: { size: [0.42, 0.5, 1.25], tint: [0.18, 0.24, 0.21] },
	postbox: { size: [0.5, 0.5, 1.55], tint: [0.3, 0.17, 0.13] },
	pump: { size: [0.55, 0.9, 1.5], tint: [0.12, 0.11, 0.1] },
	balustrade: { size: [2, 0.32, 1], tint: [0.32, 0.305, 0.24] },
} as const satisfies Record<string, Foot>;
export type GroundProp = keyof typeof onGround;
/** And two that hang from a wall by their backs: a door in its frame, and the arm that airships are moored to. */
export type PropName = GroundProp | "entrance" | "mooring";
