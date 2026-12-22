import { grow } from "./grow";
import { buildTree, type TreeModel } from "./mesh";
import type { Species } from "./kinds";
import { species } from "./species";
import {
	paintSprays,
	VARIANTS,
	type SprayKind,
	type SprayPicture,
} from "./sprays";

/** Everything the trees are drawn from, made once for the page and kept: the models and their sprays' pictures. */
export type TreeStock = {
	models: readonly TreeModel[];
	sprays: Uint8Array<ArrayBuffer>;
	/** For each model, the first layer of its leaves' pictures and of its flowers' (-1 for none). */
	layers: readonly (readonly [leaves: number, flowers: number])[];
};

/** One model, grown and built. */
export const growTree = (s: Species) =>
	buildTree(grow(s.habit, s.seed), s.habit, s.foliage, s.falling, s.seed);

/** Lets the page draw and answer between two pieces of work. */
const pause = () => new Promise<void>((resolve) => setTimeout(resolve));

async function make(): Promise<TreeStock> {
	const models: TreeModel[] = [];
	for (const s of species) {
		models.push(growTree(s));
		await pause();
	}
	const kinds: SprayKind[] = [];
	const place = (picture: SprayPicture, s: Species) => {
		let at = kinds.findIndex((kind) => kind.picture === picture);
		if (at < 0)
			at =
				kinds.push({ picture, long: s.foliage.long, wide: s.foliage.wide }) - 1;
		return at * VARIANTS;
	};
	const layers = species.map(
		(s) => [place(s.spray, s), s.flowers ? place(s.flowers, s) : -1] as const,
	);
	return { models, layers, sprays: await paintSprays(kinds, pause) };
}

let stock: Promise<TreeStock> | undefined;
/** The trees, a model at a time so that the page is never held up; kept for the next scene. */
export function treeStock() {
	stock ??= make().catch((error: unknown) => {
		stock = undefined;
		throw error;
	});
	return stock;
}
