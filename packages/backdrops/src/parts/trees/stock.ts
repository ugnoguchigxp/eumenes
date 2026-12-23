import { buildBarkData } from "./bark";
import { cherry, ginkgo, maple, oak } from "./broadleaves";
import { cedar, hinoki, pine } from "./conifers";
import { grow } from "./grow";
import type { Species } from "./kinds";
import { buildTree, type TreeModel } from "./mesh";
import type { SprigForms } from "./close";
import { species } from "./species";
import {
	paintSprays,
	type MipLevel,
	type SprayKind,
	type SprayPicture,
	sprigOn,
} from "./sprays";
import { type FormName, sprigForm } from "./sprig-forms";

/** Everything the trees are drawn from, made once per page and reused across scenes. */
export type TreeStock = {
	models: readonly TreeModel[];
	sprays: MipLevel[];
	bark: Uint8Array<ArrayBuffer>;
	/** For each model: [leafTileStart, leafTileCount, flowerTileStart, flowerTileCount]. */
	layers: readonly (readonly [number, number, number, number])[];
	/** For scenes in which one comes close to trees: the solid sprigs, by the tile painted from each. */
	sprigs?: ReadonlyMap<number, SprigForms>;
};

export const growTree = (s: Species) =>
	buildTree(grow(s.habit, s.seed), s.habit, s.foliage, s.falling, s.seed);

const pause = () => new Promise<void>((resolve) => setTimeout(resolve));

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

async function make(): Promise<TreeStock> {
	const models: TreeModel[] = [];
	for (const s of species) {
		models.push(growTree(s));
		await pause();
	}
	const bark = buildBarkData();
	await pause();

	const kinds: SprayKind[] = [];
	const offsets = new Map<SprayPicture, readonly [number, number]>();
	let nextTile = 0;
	const register = (picture: SprayPicture, s: Species) => {
		const existing = offsets.get(picture);
		if (existing) return existing;
		const variants = threeVariantPictures.has(picture) ? 3 : 2;
		const entry = [nextTile, variants] as const;
		offsets.set(picture, entry);
		kinds.push({
			picture,
			long: s.foliage.long,
			wide: s.foliage.wide,
			variants,
		});
		nextTile += variants;
		return entry;
	};
	const layers = species.map((s) => {
		const [lStart, lCount] = register(s.spray, s);
		const [fStart, fCount] = s.flowers ? register(s.flowers, s) : [-1, 0];
		return [lStart, lCount, fStart, fCount] as const;
	});
	const sprays = await paintSprays(kinds, pause);
	return { models, sprays, bark, layers };
}

let stock: Promise<TreeStock> | undefined;
export function treeStock() {
	stock ??= make().catch((error: unknown) => {
		stock = undefined;
		throw error;
	});
	return stock;
}

async function makeSprigs({ layers }: TreeStock) {
	const forms = new Map<number, SprigForms>();
	for (const [m, { foliage, spray, flowers }] of species.entries()) {
		const [leaf, leaves, flower, many] = layers[m]!;
		for (const [picture, first, count] of [
			[spray, leaf, leaves],
			[flowers, flower, many],
		] as const) {
			if (picture?.layout !== "sprig") continue;
			const blade = "leaf" in picture ? picture.wide : 0;
			for (let tile = first; tile < first + count; tile++) {
				if (forms.has(tile)) continue;
				const sprig = sprigOn(tile, picture, foliage.long);
				const form = (name: FormName) =>
					sprigForm(sprig, foliage.long, blade, name);
				forms.set(tile, {
					fine: form("fine"),
					plain: form("plain"),
					coarse: form("coarse"),
				});
				await pause();
			}
		}
	}
	return forms;
}

let closeStock: Promise<TreeStock> | undefined;
/** The same, with the sprigs that are drawn close by. */
export function closeTreeStock() {
	closeStock ??= treeStock()
		.then(async (trees) => ({ ...trees, sprigs: await makeSprigs(trees) }))
		.catch((error: unknown) => {
			closeStock = undefined;
			throw error;
		});
	return closeStock;
}
