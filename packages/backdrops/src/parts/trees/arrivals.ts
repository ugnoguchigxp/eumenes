import type { GrownTree, TreeStock } from "./stock";

/** How often one is asked for that cannot be made. */
const TRIES = 3;

/** Takes up a stock's models, those it has and those it is asked for on the way, with `take`: each once. */
export function createArrivals(
	stock: Pick<TreeStock, "grown" | "grow">,
	take: (model: number, own: GrownTree) => void,
) {
	const taken = new Set<number>();
	const awaited = new Set(stock.grown.keys());
	const failed = new Map<number, number>();
	let trouble: { why: unknown } | undefined;
	return {
		has: (model: number) => taken.has(model),
		/**
		 * Asks for models that the stock may not have yet: each is there after a later `come`. One that cannot be
		 * made is asked for again the next time it is wanted, a few times at most.
		 */
		want(models: Iterable<number>) {
			const lacking = [...models].filter(
				(m) => !awaited.has(m) && !taken.has(m) && (failed.get(m) ?? 0) < TRIES,
			);
			if (!lacking.length) return;
			for (const m of lacking) awaited.add(m);
			stock.grow(lacking).catch((why: unknown) => {
				// (Without the first there is no picture; without a later one its trees are left out.)
				if (!taken.size) trouble = { why };
				for (const m of lacking) {
					if (stock.grown.has(m)) continue;
					awaited.delete(m);
					failed.set(m, (failed.get(m) ?? 0) + 1);
				}
			});
		},
		/**
		 * Takes up those that have been made since, `most` of them at once. Returns whether none is still to come;
		 * throws if not even the first could be made.
		 */
		come(most = Number.POSITIVE_INFINITY) {
			if (trouble) throw trouble.why;
			let left = most;
			for (const m of awaited) {
				const own = stock.grown.get(m);
				if (!own || !left) continue;
				take(m, own);
				taken.add(m);
				awaited.delete(m);
				left--;
			}
			return !awaited.size;
		},
	};
}
