/**
 * How the figure and all that lies behind it are drawn: as they are, or all of it anew as lines, as
 * falling code or as fire.
 */
export const visions = ["none", "wireframe", "code", "flame"] as const;
export type Vision = (typeof visions)[number];

/** What a theme's last pass is told from outside: the layer writes it, the pass reads it each frame. */
export type Look = { vision: Vision };
