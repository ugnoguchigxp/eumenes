import { expect, test } from "bun:test";
import { createArrivals } from "../src/parts/trees/arrivals";
import type { GrownTree } from "../src/parts/trees/stock";

/** A stock that makes a model when told to, or fails to. */
function stockOf(...there: number[]) {
	const make = (model: number) => ({ model }) as unknown as GrownTree;
	const grown = new Map(there.map((m) => [m, make(m)]));
	const asked: number[][] = [];
	const settle: ((why?: Error) => Promise<void>)[] = [];
	return {
		grown,
		asked,
		/** Ends the first of what was asked for and has not ended yet. */
		end: (why?: Error) => settle.shift()!(why),
		grow(models: Iterable<number>) {
			const own = [...models];
			asked.push(own);
			return new Promise<void>((done, fail) => {
				settle.push(async (why) => {
					if (why) fail(why);
					else {
						for (const m of own) grown.set(m, make(m));
						done();
					}
					await Promise.resolve();
					await Promise.resolve();
				});
			});
		},
	};
}

test("a kind of tree is asked for once, and taken up once it is there, so many at a time", async () => {
	const stock = stockOf(3);
	const taken: number[] = [];
	const { want, come, has } = createArrivals(stock, (m) => taken.push(m));
	expect(come()).toBe(true);
	want([3, 5, 7]);
	want([5, 7]);
	expect(stock.asked).toEqual([[5, 7]]);
	expect(come()).toBe(false);
	expect(has(5)).toBe(false);
	await stock.end();
	expect(come(1)).toBe(false);
	expect(come(1)).toBe(true);
	expect(taken).toEqual([3, 5, 7]);
	expect([3, 5, 7].every(has)).toBe(true);
	want([5]);
	expect(stock.asked).toHaveLength(1);
});

test("without the first kind there is no picture; a later one that fails is left out, and tried three times", async () => {
	const why = new Error("no worker");
	const none = stockOf();
	const first = createArrivals(none, () => {});
	first.want([1]);
	await none.end(why);
	expect(() => first.come()).toThrow(why);

	const stock = stockOf(3);
	const { want, come, has } = createArrivals(stock, () => {});
	come();
	for (let k = 0; k < 5; k++) {
		want([8]);
		if (k < 3) await stock.end(why);
		expect(come()).toBe(true);
		expect(has(8)).toBe(false);
	}
	expect(stock.asked).toHaveLength(3);
});
