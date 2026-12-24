/**
 * How a picture is drawn: as it is, or all of it anew as a cel of an animated film, in ink on a printed
 * page, as a projection of light, as lines, as falling code, as fire, in the dots of an old game, in cubes
 * or as iron gone to rust.
 */
export const visions = [
	"none",
	"anime",
	"manga",
	"hologram",
	"wireframe",
	"code",
	"flame",
	"pixel",
	"voxel",
	"rust",
] as const;
export type Vision = (typeof visions)[number];

/** What a theme's last pass is told from outside: the layer writes it, the pass reads it each frame. */
export type Look = { vision: Vision };
