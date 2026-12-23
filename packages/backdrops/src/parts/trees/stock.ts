import { makeAll } from "../making";
import type { SprigForms } from "./close";
import { createLease } from "./lease";
import type { TreeModel } from "./mesh";
import type { MipLevel } from "./mipmaps";
import { layers, pictures, type TreeMade, type TreeOrder } from "./orders";
import { species } from "./species";

/** Everything the trees are drawn from, made once per page and reused across scenes. */
export type TreeStock = {
	models: readonly TreeModel[];
	sprays: MipLevel[];
	bark: Uint8Array<ArrayBuffer>;
	/** For each model: [leafTileStart, leafTileCount, flowerTileStart, flowerTileCount]. */
	layers: readonly (readonly [number, number, number, number])[];
	/** For scenes in which one comes close to trees: the solid sprigs, by the tile painted from each. */
	sprigs?: ReadonlyMap<number, SprigForms>;
	/** Keeps the sprigs for the next scene too, until what it returns is called. */
	hold?: () => () => void;
};

const open = () =>
	new Worker(new URL("./tree-worker.ts", import.meta.url), { type: "module" });

/** Has all of `orders` carried out off the page's thread; what is made of each, in their order. */
const have = (orders: readonly TreeOrder[]) =>
	new Promise<TreeMade[]>((resolve, reject) => {
		const all: TreeMade[] = [];
		let left = orders.length;
		makeAll<TreeOrder, TreeMade>(
			open,
			orders,
			(index, made) => {
				all[index] = made;
				if (--left === 0) resolve(all);
			},
			() => reject(new Error("The trees could not be made")),
		);
	});

async function make(): Promise<TreeStock> {
	// (The pictures take the longest: first.)
	const [sprays, bark, ...models] = await have([
		{ what: "sprays" },
		{ what: "bark" },
		...species.map((_, model) => ({ what: "tree", model }) as const),
	]);
	return {
		models: models as TreeModel[],
		sprays: sprays as MipLevel[],
		bark: bark as Uint8Array<ArrayBuffer>,
		layers,
	};
}

let stock: Promise<TreeStock> | undefined;
export function treeStock() {
	stock ??= make().catch((error: unknown) => {
		stock = undefined;
		throw error;
	});
	return stock;
}

async function makeSprigs() {
	const orders: TreeOrder[] = [];
	for (const { variants } of pictures)
		for (let k = 0; k < variants; k++)
			orders.push({ what: "sprig", tile: orders.length });
	const forms = await have(orders);
	return new Map(forms.map((form, tile) => [tile, form as SprigForms]));
}

/** The same, with the sprigs that are drawn close by: tens of megabytes, let go a minute after their last use. */
const sprigged = createLease(async (): Promise<TreeStock> => {
	const [trees, sprigs] = await Promise.all([treeStock(), makeSprigs()]);
	return { ...trees, sprigs, hold: sprigged.hold };
}, 60_000);
export const closeTreeStock = sprigged.get;
