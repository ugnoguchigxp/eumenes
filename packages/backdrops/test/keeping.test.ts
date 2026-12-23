import { afterEach, beforeEach, expect, test } from "bun:test";
import { digest, keeping } from "../src/parts/keeping";

/** The browser's own keeping place, in memory; and the script the thread runs. */
const places = new Map<string, Map<string, Response>>();
let script = "one";
let room = true;
const before = {
	caches: globalThis.caches,
	fetch: globalThis.fetch,
	location: globalThis.location,
};
beforeEach(() => {
	places.clear();
	script = "one";
	room = true;
	Object.assign(globalThis, {
		location: { href: "http://127.0.0.1/a-worker.js" },
		fetch: async () => new Response(script),
		caches: {
			keys: async () => [...places.keys()],
			delete: async (name: string) => places.delete(name),
			async open(name: string) {
				const place = places.get(name) ?? new Map<string, Response>();
				places.set(name, place);
				return {
					match: async (at: string) => place.get(at)?.clone(),
					async put(at: string, answer: Response) {
						if (!room) throw new Error("QuotaExceededError");
						place.set(at, new Response(await answer.arrayBuffer()));
					},
				};
			},
		},
	});
});
afterEach(() => void Object.assign(globalThis, before));

/** What a thread started now gives for `key`, and whether it had to be made. */
async function ask(key: string, bytes = 12) {
	let made = false;
	const kept = await keeping("hills")(key, bytes, () => {
		made = true;
		return new Float32Array([1.5, -2.25, key.length]);
	});
	return { numbers: [...new Float32Array(kept)], made };
}

test("what one thread made the next one has, the same to the last bit", async () => {
	expect(await ask("a")).toEqual({ numbers: [1.5, -2.25, 1], made: true });
	expect(await ask("a")).toEqual({ numbers: [1.5, -2.25, 1], made: false });
	expect(await ask("bb")).toEqual({ numbers: [1.5, -2.25, 2], made: true });
});

test("another script makes all anew, and what the old one made goes; another part's stays", async () => {
	places.set("eumenes-backdrops/dunes/x", new Map());
	await ask("a");
	script = "two";
	expect((await ask("a")).made).toBe(true);
	expect([...places.keys()].sort()).toEqual([
		"eumenes-backdrops/dunes/x",
		`eumenes-backdrops/hills/${digest("two")}`,
	]);
});

test("with no room, no place, or only a part kept, it is made each time", async () => {
	room = false;
	expect((await ask("a")).made).toBe(true);
	expect((await ask("a")).made).toBe(true);
	room = true;
	await ask("a");
	expect((await ask("a", 16)).made).toBe(true);
	Object.assign(globalThis, { caches: undefined });
	expect(await ask("a")).toEqual({ numbers: [1.5, -2.25, 1], made: true });
});
