import { makeAll } from "../making";
import type { SprigForms } from "./close";
import { createLease } from "./lease";
import type { TreeModel } from "./mesh";
import type { MipLevel } from "./mipmaps";
import { layers, tilesOf, type TreeMade, type TreeOrder } from "./orders";
import { species } from "./species";

/** One model of a tree, and what its leaves and flowers show. */
export type GrownTree = {
	model: TreeModel;
	/** Their pictures, by the tile each is on. */
	sprays: ReadonlyMap<number, MipLevel[]>;
	/** For scenes in which one comes close to trees: the solid sprig that each is painted from. */
	sprigs?: ReadonlyMap<number, SprigForms>;
};

/** Everything the trees are drawn from, each part made once per page, when first asked for, and reused across scenes. */
export type TreeStock = {
	bark: Uint8Array<ArrayBuffer>;
	/** For each model: [leafTileStart, leafTileCount, flowerTileStart, flowerTileCount]. */
	layers: readonly (readonly [number, number, number, number])[];
	/** The models made so far, by their place in ./species.ts. */
	grown: ReadonlyMap<number, GrownTree>;
	/** Has those of `models` made that are not there yet. */
	grow(models: Iterable<number>): Promise<void>;
	/** Keeps the sprigs for the next scene too, until what it returns is called. */
	hold?: () => () => void;
};

const open = () =>
	new Worker(new URL("./tree-worker.ts", import.meta.url), { type: "module" });

type Asked = {
	order: TreeOrder;
	done: (made: TreeMade) => void;
	failed: (why: Error) => void;
};
/** What is to be made next, while the workers are busy with what was asked for before it. */
let next: Asked[] = [];
let busy = false;
function begin() {
	if (busy || !next.length) return;
	busy = true;
	const now = next;
	next = [];
	let left = now.length;
	const over = () => {
		busy = false;
		begin();
	};
	makeAll<TreeOrder, TreeMade>(
		open,
		now.map(({ order }) => order),
		(index, made) => {
			now[index]!.done(made);
			if (--left === 0) over();
		},
		() => {
			for (const { failed } of now)
				failed(new Error("The trees could not be made"));
			over();
		},
	);
}
/** Has `order` carried out off the page's thread, together with all that is asked for at the same time. */
const have = (order: TreeOrder) =>
	new Promise<TreeMade>((done, failed) => {
		next.push({ order, done, failed });
		queueMicrotask(begin);
	});

/** `make` once for each number, however often it is asked for; again if it failed. */
function once<T>(make: (of: number) => Promise<unknown>) {
	const made = new Map<number, Promise<T>>();
	return (of: number) => {
		let own = made.get(of);
		if (own) return own;
		own = make(of) as Promise<T>;
		made.set(of, own);
		own.catch(() => made.delete(of));
		return own;
	};
}
const barkOf = once<Uint8Array<ArrayBuffer>>(() => have({ what: "bark" }));
const treeOf = once<TreeModel>((model) => have({ what: "tree", model }));
const sprayOf = once<MipLevel[]>((tile) => have({ what: "spray", tile }));

const all = species.map((_, model) => model);
/** `made` for each of the tiles. */
const each = async <T>(
	tiles: readonly number[],
	made: (tile: number) => Promise<T>,
) =>
	new Map(
		await Promise.all(
			tiles.map(async (tile) => [tile, await made(tile)] as const),
		),
	);

/** A stock with nothing in it yet; `sprigOf`: with solid sprigs too, those. */
async function createStock(
	sprigOf?: (tile: number) => Promise<SprigForms>,
): Promise<TreeStock> {
	const grown = new Map<number, GrownTree>();
	const growing = once<void>(async (m) => {
		const tiles = tilesOf(m);
		const [model, sprays, sprigs] = await Promise.all([
			treeOf(m),
			each(tiles, sprayOf),
			sprigOf && each(tiles, sprigOf),
		]);
		grown.set(m, { model, sprays, sprigs });
	});
	return {
		bark: await barkOf(0),
		layers,
		grown,
		async grow(models) {
			await Promise.all([...models].map(growing));
		},
	};
}

/** The trees without sprigs, all of them there. */
export async function treeStock() {
	const stock = await createStock();
	await stock.grow(all);
	return stock;
}

/** The same with the sprigs that are drawn close by: tens of megabytes, let go a minute after their last use. */
const sprigged = createLease(async (): Promise<TreeStock> => {
	const stock = await createStock(
		once<SprigForms>((tile) => have({ what: "sprig", tile })),
	);
	return { ...stock, hold: sprigged.hold };
}, 60_000);
/** With only `models` made at first, if not all: the others are, once one has them grown. */
export async function closeTreeStock(models: Iterable<number> = all) {
	const stock = await sprigged.get();
	await stock.grow(models);
	return stock;
}
