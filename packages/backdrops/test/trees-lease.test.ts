import { expect, test } from "bun:test";
import { createLease } from "../src/parts/trees/lease";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function setUp(after: number) {
	let times = 0;
	const lease = createLease(async () => ({ made: ++times }), after);
	return { lease, times: () => times };
}

test("what is asked for again soon is not made anew, and what nobody has asked for in a while is", async () => {
	const { lease, times } = setUp(60);
	const first = await lease.get();
	await wait(5);
	expect(await lease.get()).toBe(first);
	await wait(150);
	expect(times()).toBe(1);
	expect(await lease.get()).toEqual({ made: 2 });
});

test("what is held stays however long, and goes a while after the last lets it go", async () => {
	const { lease } = setUp(30);
	const first = await lease.get();
	const [one, two] = [lease.hold(), lease.hold()];
	await wait(100);
	one();
	// (Twice from the same holder counts once.)
	one();
	await wait(100);
	expect(await lease.get()).toBe(first);
	two();
	expect(await lease.get()).toBe(first);
	await wait(120);
	expect(await lease.get()).not.toBe(first);
});

test("what could not be made is tried again", async () => {
	let times = 0;
	const lease = createLease(async () => {
		if (!times++) throw new Error("not yet");
		return times;
	}, 1000);
	await expect(lease.get()).rejects.toThrow("not yet");
	expect(await lease.get()).toBe(2);
});
