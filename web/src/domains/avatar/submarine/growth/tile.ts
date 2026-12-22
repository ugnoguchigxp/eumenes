import { random } from "../noise";
import type { Part } from "../parts";
import { growGarden } from "./garden-grow";
import type { Site, Tile, Tuft } from "./kinds";
import { readTile } from "./tile-ground";
import { Planting } from "./tile-kit";
import { people } from "./tile-life";
import { strew } from "./tile-stones";

/** What lies and grows along the way over the floor, by tiles of this many metres a side. */
export const TILE = 32;

/** No more of either than this to a tile. */
const PARTS = 400;
const TUFTS = 3000;

/** Stones, weed, corals, sponges and small remains on one tile of floor, and its share of the gardens. */
export function buildTile(site: Site, ix: number, iz: number): Tile {
	const { floor } = site.dive;
	const next = random(
		(floor.to.seed ^
			Math.imul(ix + 4096, 73856093) ^
			Math.imul(iz + 4096, 19349663)) >>>
			0,
	);
	const [west, north] = [ix * TILE, iz * TILE];
	const [east, south] = [west + TILE, north + TILE];
	// The gardens that reach into it, and what of theirs stands on it.
	const gardens = site.gardens.filter(({ centre: [x, z], radius }) => {
		const dx = Math.max(west - x, 0, x - east);
		const dz = Math.max(north - z, 0, z - south);
		return Math.hypot(dx, dz) < radius * 1.6 + 2;
	});
	const within = (x: number, z: number) =>
		x >= west && x < east && z >= north && z < south;
	const gardenParts: Part[] = [];
	const gardenTufts: Tuft[] = [];
	for (const garden of gardens) {
		const grown = growGarden(site, garden);
		gardenParts.push(
			...grown.parts.filter((p) => within(p.matrix[12]!, p.matrix[14]!)),
		);
		gardenTufts.push(...grown.tufts.filter((t) => within(t.at[0], t.at[2])));
	}

	// The ground is taken by the gardens' outcrops, not by all the sand about them; under a kelp
	// forest no sea grass grows.
	const outcrops = gardens.flatMap((garden) =>
		growGarden(site, garden).parts.filter(
			({ shape }) =>
				shape === "mound" || shape === "stack" || shape.startsWith("heap"),
		),
	);
	const open = (x: number, z: number, margin: number) =>
		!site.footprint.covers(x, z, margin) &&
		!outcrops.some(
			({ matrix: m }) =>
				Math.hypot(x - m[12]!, z - m[14]!) <
				Math.hypot(m[0]!, m[2]!) * 0.45 + margin,
		);
	const plant = new Planting(site, next);
	const stones = strew(plant, west, north, TILE, open);
	people({
		plant,
		stones,
		ground: readTile(floor, west, north, TILE),
		west,
		north,
		size: TILE,
		open,
		grassy: (x, z) =>
			!gardens.some(
				({ kind, centre, radius }) =>
					kind === "kelp" &&
					Math.hypot(x - centre[0], z - centre[1]) < radius * 0.8,
			),
	});
	const parts = [...gardenParts, ...plant.parts.list];
	const tufts = [...gardenTufts, ...plant.tufts];
	return {
		// Where there is too much, pebbles go first, then blades of grass, evenly over the tile.
		parts: thinned(parts, PARTS, (p) => p.shape.startsWith("pebble")),
		tufts: thinned(tufts, TUFTS, (t) => t.form === "blades"),
	};
}

/** The list cut to `most` by leaving out, at even steps, some of those that may be spared. */
function thinned<T>(list: T[], most: number, spare: (item: T) => boolean): T[] {
	const over = list.length - most;
	if (over <= 0) return list;
	const spared = list.reduce((n, item) => n + (spare(item) ? 1 : 0), 0);
	const keep = Math.max(0, 1 - over / spared);
	let seen = 0;
	return list
		.filter(
			(item) =>
				!spare(item) ||
				Math.floor(++seen * keep) > Math.floor((seen - 1) * keep),
		)
		.slice(0, most);
}
