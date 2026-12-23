/**
 * The steampunk town's props: builds them in Blender, packs them and checks the files (../props.ts).
 *   bun packages/backdrops/scripts/steamtown/make.ts [name...] [--work <directory>]
 * ./look.ts takes their pictures.
 */
import { makeProps, type Spec } from "../props";

const specs = {
	barrel: { size: [0.62, 0.88, 0.62], share: 0.3 },
	chest: { size: [0.8, 0.55, 0.6], share: 0.28 },
	topiary: { size: [0.75, 1.55, 0.75], share: 0.26 },
	trough: { size: [1.3, 0.7, 0.5] },
	bench: { size: [1.6, 0.85, 0.62] },
	cafetable: { size: [0.65, 0.74, 0.65] },
	cafechair: { size: [0.42, 0.88, 0.46], share: 0.28 },
	hydrant: { size: [0.45, 1.25, 0.5] },
	postbox: { size: [0.5, 1.55, 0.5] },
	pump: { size: [0.55, 1.5, 0.9] },
	balustrade: { size: [2.0, 1.0, 0.32], ends: 0, share: 0.3 },
	entrance: { size: [1.0, 2.3, 0.14], wall: true, share: 0.3 },
	mooring: { size: [1.6, 2.6, 8.0], wall: true, share: 0.36 },
} satisfies Record<string, Spec>;

await makeProps("steamtown", specs, 40_000);
