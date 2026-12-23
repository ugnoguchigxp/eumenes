import { cherry, ginkgo, maple, oak } from "./broadleaves";
import { seated } from "./cards";
import { cedar, hinoki, pine } from "./conifers";
import { grow } from "./grow";
import type { Species } from "./kinds";
import type { SprigForms } from "./close";
import { buildTree, type TreeModel } from "./mesh";
import type { MipLevel } from "./mipmaps";
import { close } from "./nearness";
import { species } from "./species";
import { type SprayKind, type SprayPicture, sprigOn } from "./sprays";
import { type FormName, sprigForm } from "./sprig-forms";

/** What the trees' thread (./tree-worker.ts) is asked for: the bark's pictures, a tree, or a tile's picture or its sprig. */
export type TreeOrder =
	| { what: "bark" }
	| { what: "spray"; tile: number }
	| { what: "tree"; model: number }
	| { what: "sprig"; tile: number };
export type TreeMade =
	MipLevel[] | Uint8Array<ArrayBuffer> | TreeModel | SprigForms;

export const growTree = (s: Species) =>
	buildTree(grow(s.habit, s.seed), s.habit, s.foliage, s.falling, s.seed);

/** The 8 most prominent spray pictures receive a 3rd variation (8*3 + 3*2 = 30 <= 32 atlas tiles). */
const threeVariantPictures = new Set<SprayPicture>([
	oak.spray,
	cherry.spray,
	cherry.flowers!,
	cedar.spray,
	hinoki.spray,
	pine.spray,
	maple.spray,
	ginkgo.spray,
]);

/** The pictures the sprays' tiles hold, one after the other, each as often as it has variants. */
const pictures: SprayKind[] = [];
/** For each model: [leafTileStart, leafTileCount, flowerTileStart, flowerTileCount]. */
export const layers: (readonly [number, number, number, number])[] = [];
const offsets = new Map<SprayPicture, readonly [number, number]>();
let nextTile = 0;
function register(picture: SprayPicture, s: Species) {
	const existing = offsets.get(picture);
	if (existing) return existing;
	const variants = threeVariantPictures.has(picture) ? 3 : 2;
	const entry = [nextTile, variants] as const;
	offsets.set(picture, entry);
	pictures.push({ picture, room: seated(s.foliage), variants });
	nextTile += variants;
	return entry;
}
for (const s of species)
	layers.push([
		...register(s.spray, s),
		...(s.flowers ? register(s.flowers, s) : ([-1, 0] as const)),
	]);

/** The tiles that the leaves and flowers of a model show. */
export function tilesOf(model: number) {
	const [leaf, leaves, flower, flowers] = layers[model]!;
	return [
		...Array.from({ length: leaves }, (_, k) => leaf + k),
		...Array.from({ length: flowers }, (_, k) => flower + k),
	];
}

/** What is on tile `tile`. */
export function pictureOn(tile: number) {
	let first = 0;
	return pictures.find(({ variants }) => tile < (first += variants))!;
}

/** The sprig that tile `tile` is painted from, solid, in every fineness. */
export function sprigForms(tile: number): SprigForms {
	const { picture, room } = pictureOn(tile);
	const sprig = sprigOn(tile, picture, room);
	const names = Object.keys(close.forms) as FormName[];
	return Object.fromEntries(
		names.map((name) => [name, sprigForm(sprig, room.long, picture, name)]),
	) as SprigForms;
}
