/**
 * How the figure and all that lies behind it are drawn: as they are, or all of it anew as lines, as
 * falling code, as fire, in the dots of an old game, in cubes or in ink on a printed page.
 */
export const visions = [
	"none",
	"wireframe",
	"code",
	"flame",
	"pixel",
	"voxel",
	"manga",
] as const;
export type Vision = (typeof visions)[number];

/** What a theme's last pass is told from outside: the layer writes it, the pass reads it each frame. */
export type Look = { vision: Vision };
