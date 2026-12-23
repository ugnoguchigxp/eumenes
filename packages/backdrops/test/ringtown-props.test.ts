import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Box3, Vector3, type BufferGeometry } from "three";
import { expect, test } from "bun:test";
import { MOST, specs } from "../scripts/ringtown/specs";
import { BLOCK, LAP, STRIDE } from "../src/parts/megacity/kinds";
import { Stuff, readProp } from "../src/parts/megacity/load";
import { propFragment } from "../src/parts/megacity/prop-glsl";
import { drowned, unwoven } from "../src/parts/ringtown/bend";
import { buildRing } from "../src/parts/ringtown/block";
import { bubbleCards } from "../src/parts/ringtown/bubbles";
import {
	AREA,
	Kind,
	Leaf,
	Plant,
	RING,
	TANK,
	createRingRoad,
	districts,
	type District,
} from "../src/parts/ringtown/kinds";
import {
	CLUMP,
	GROWN,
	MODELLED,
	clumpsIn,
	crops,
	plantsNear,
	type RingProp,
} from "../src/parts/ringtown/props";
import { ringFragment } from "../src/parts/ringtown/wall-glsl";

const names = Object.keys(specs) as RingProp[];
const values = (shape: BufferGeometry, attribute: string) => [
	...shape.getAttribute(attribute)!.array,
];
const corners = (shape: BufferGeometry) => shape.getIndex()!.count;

test.each(names)(
	"%s is small, whole and as large as it is to be",
	async (name) => {
		const bytes = new Uint8Array(
			readFileSync(
				join(import.meta.dirname, `../src/parts/ringtown/assets/${name}.glb`),
			),
		).buffer;
		expect(bytes.byteLength).toBeLessThanOrEqual(MOST);
		const { near, mid, far } = await readProp(name, bytes);
		for (const shape of [near, mid, far]) {
			for (const attribute of ["position", "normal", "aPaint", "aLook"])
				expect(values(shape, attribute).every(Number.isFinite)).toBe(true);
			expect(
				values(shape, "aPaint").every((v) => v >= -0.001 && v <= 1.001),
			).toBe(true);
			const look = shape.getAttribute("aLook");
			// None has a picture, or goes brown with the year as a street's leaves do.
			for (let i = 0; i < look.count; i++)
				expect([Stuff.picture, Stuff.leaf] as number[]).not.toContain(
					Math.floor(look.getX(i)),
				);
		}
		const box = new Box3().setFromBufferAttribute(
			near.getAttribute("position") as never,
		);
		expect(Math.abs(box.min.y)).toBeLessThanOrEqual(0.03);
		const { size, loose = 0, wall } = specs[name];
		const over = box.getSize(new Vector3()).toArray();
		for (const [k, wanted] of size.entries())
			expect(Math.abs(over[k]! - wanted)).toBeLessThanOrEqual(
				Math.max(0.05, wanted * 0.05, loose),
			);
		const middle = box.getCenter(new Vector3());
		expect(Math.abs(middle.x)).toBeLessThanOrEqual(loose || 0.03);
		// (What hangs on a wall has its back there; the hanging shoots too, from their ledge.)
		if (wall || name === "trail")
			expect(Math.abs(box.min.z)).toBeLessThanOrEqual(0.02);
		else expect(Math.abs(middle.z)).toBeLessThanOrEqual(loose || 0.04);
		expect(corners(mid)).toBeLessThan(corners(near) * 0.4);
		expect(corners(far)).toBeLessThan(corners(mid) * 0.5);
		for (const shape of [near, mid, far]) shape.dispose();
	},
);

const blocksOf = (only: District, seed = 7, areas = 3) => {
	const road = createRingRoad(seed, only);
	return Array.from({ length: (areas * AREA) / BLOCK }, (_, i) =>
		buildRing(road, i, false),
	);
};
const growing = new Set<string>(crops.values());

const planted = ["farm", "view"] as const;

test.each(planted)(
	"what is modelled of the %s's crops stands where its card does, and is of the same sort",
	(only) => {
		let found = 0;
		for (const block of blocksOf(only)) {
			const plants = block.props.filter(({ name }) => growing.has(name));
			const cards = [];
			for (let i = 0; i < block.airy.length; i += STRIDE) {
				const row = block.airy.slice(i, i + STRIDE);
				if (row[7] === Kind.plant && row[17]! >= MODELLED) cards.push(row);
			}
			for (const { name, s, u, at } of plants) {
				found++;
				// A card in the same trough, as long as seven of them, shows it from afar.
				const card = cards.find(
					(row) =>
						Math.abs(row[12]! - s) < 3.5 * CLUMP &&
						Math.sign(row[13]!) === Math.sign(u) &&
						Math.abs(row[13]! - u) < 1 &&
						Math.abs(row[1]! - at[1]) < 0.12 &&
						crops.get(row[17]! - MODELLED) === name,
				);
				expect(card).toBeDefined();
			}
		}
		expect(found).toBeGreaterThan(200);
	},
);

test.each(planted)(
	"a card in the %s gives way piece by piece to what stands in that very place",
	(only) => {
		let found = 0;
		for (const block of blocksOf(only))
			for (let i = 0; i < block.airy.length; i += STRIDE) {
				const row = block.airy.slice(i, i + STRIDE);
				if (row[7] !== Kind.plant || row[17]! < MODELLED) continue;
				const [count, long] = [clumpsIn(row[4]!), row[4]!];
				for (let k = 0; k < count; k++) {
					const s = row[12]! - long / 2 + ((k + 0.5) / count) * long;
					found++;
					expect(
						block.props.some(
							(prop) =>
								prop.name === crops.get(row[17]! - MODELLED) &&
								Math.abs(prop.s - s) < 0.01 &&
								Math.abs(prop.u - row[13]!) < 1 &&
								Math.abs(prop.at[1] - row[1]!) < 0.12,
						),
					).toBe(true);
				}
			}
		expect(found).toBeGreaterThan(200);
	},
);

test("the end of a box goes with its last piece, not with one beyond it", () => {
	// (The very sum of ../src/parts/ringtown/wall-glsl.ts, `modelled`.)
	expect(ringFragment).toContain(
		"clamp(floor((vAt.x + from) / clump), 0.0, many - 1.0) + 0.5) * clump",
	);
});

test("no card gives way where nothing is modelled", () => {
	for (const only of districts) {
		if ((planted as readonly string[]).includes(only)) continue;
		for (const { airy } of blocksOf(only))
			for (let i = 0; i < airy.length; i += STRIDE)
				if (airy[i + 7] === Kind.plant)
					expect(airy[i + 17]!).toBeLessThan(MODELLED);
	}
	expect(Math.max(...Object.values(Plant))).toBeLessThan(MODELLED);
});

test("a bush gives way to the heap it is from afar, in that very place and as wide", () => {
	let [bushes, flowering] = [0, 0];
	for (const only of districts)
		for (const block of blocksOf(only)) {
			const standing = block.props.filter(({ name }) => name === "shrub");
			const blossoms = block.props.filter(({ name }) => name === "blossom");
			let own = 0;
			for (let i = 0; i < block.airy.length; i += STRIDE) {
				const row = block.airy.slice(i, i + STRIDE);
				if (row[7] !== Kind.crop || row[17]! < MODELLED) continue;
				// (One piece of a card: ../src/parts/ringtown/wall-glsl.ts.)
				expect(row[4]!).toBeLessThan(2 * CLUMP);
				const here = (prop: { s: number; u: number }) =>
					Math.abs(prop.s - row[12]!) < 0.01 &&
					Math.abs(prop.u - row[13]!) < 0.01;
				const bush = standing.find(here);
				expect(bush).toBeDefined();
				expect(bush!.size[0] * 1.05).toBeCloseTo(row[4]!, 5);
				const flowers = row[17]! - MODELLED === Leaf.blossom;
				expect(blossoms.some(here)).toBe(flowers);
				if (flowers) own++;
				bushes++;
			}
			expect(blossoms.length).toBe(own);
			flowering += own;
		}
	expect(bushes).toBeGreaterThan(100);
	expect(flowering).toBeGreaterThan(20);
});

test("in every tank there are stones on its sand, behind its glass and before its back", () => {
	const stones = blocksOf("aquaria").flatMap(({ props }) =>
		props.filter(({ name }) => name === "rockery"),
	);
	expect(stones.length).toBe((3 * AREA * 2) / 12);
	for (const { u, at, size } of stones) {
		expect(Math.abs(u) - 0.8 * size[2]).toBeGreaterThan(TANK.glass + 0.5);
		expect(Math.abs(u) + 1.4).toBeLessThan(TANK.glass + TANK.deep);
		expect(at[1]).toBeCloseTo(TANK.low, 1);
	}
});

test("a stone's bubbles are spread over all of their way up", () => {
	const cards = bubbleCards();
	const chance = cards.getAttribute("normal");
	const ways = Array.from({ length: chance.count / 4 }, (_, k) =>
		chance.getY(k * 4),
	).sort((a, b) => a - b);
	for (const [k, way] of ways.entries())
		expect(way - (ways[k - 1] ?? 0)).toBeLessThan(2.01 / ways.length);
	expect(cards.getIndex()!.count).toBe(ways.length * 6);
	cards.dispose();
});

test("beyond some metres the cards show the crops, also where the way's count begins anew", () => {
	const near = (s: number, here: number) =>
		plantsNear({ props: [{ name: "bean", s }] } as never, here) as unknown as {
			props: unknown[];
		};
	for (const here of [100, LAP - 5, 3 * LAP + 100, 0]) {
		const at = (off: number) => (((here + off) % LAP) + LAP) % LAP;
		expect(near(at(GROWN.ahead - 1), here).props.length).toBe(1);
		expect(near(at(GROWN.ahead + 1), here).props.length).toBe(0);
		expect(near(at(1 - GROWN.behind), here).props.length).toBe(1);
		expect(near(at(-1 - GROWN.behind), here).props.length).toBe(0);
	}
	// What does not grow there is always kept.
	const block = blocksOf("water")[0]!;
	expect(plantsNear(block, 5000).props).toEqual(block.props);
});

test("none has the name of another town's file", () => {
	// (Test pages are given a file by its name alone: ../browser/files.ts.)
	for (const town of ["megacity", "steamtown"]) {
		const theirs = readdirSync(
			join(import.meta.dirname, `../src/parts/${town}/assets`),
		);
		for (const name of names) expect(theirs).not.toContain(`${name}.glb`);
	}
});

test("each of them stands somewhere on the ring", () => {
	const there = new Set<string>();
	// (What lies across from the windows is another thing every few areas.)
	for (const only of districts)
		for (const { props } of blocksOf(
			only,
			7,
			only === "view" ? RING / AREA : 3,
		))
			for (const { name } of props) there.add(name);
	for (const name of names) expect(there).toContain(name);
});

test.each([...planted, "homes", "lift", "aquaria"] as const)(
	"no more of a thing stands near one in the %s than there is room to draw",
	(only) => {
		for (const seed of [1, 7, 42]) {
			const blocks = blocksOf(only, seed);
			const all = {
				...blocks[0]!,
				props: blocks.flatMap(({ props }) => props),
			};
			for (let here = 14; here < 3 * AREA - 42; here += 8) {
				const count = new Map<string, number>();
				for (const { name } of plantsNear(all, here).props)
					count.set(name, (count.get(name) ?? 0) + 1);
				for (const many of count.values())
					expect(many).toBeLessThanOrEqual(480);
			}
		}
	},
);

test("every pipe of green water stands in its own holder", () => {
	const blocks = blocksOf("water");
	const holders = blocks.flatMap(({ props }) =>
		props.filter(({ name }) => name === "reactor"),
	);
	let pipes = 0;
	for (const { rounds } of blocks)
		for (let i = 0; i < rounds.length; i += STRIDE) {
			if (rounds[i + 7] !== Kind.algae) continue;
			pipes++;
			expect(
				holders.some(
					({ s, u }) =>
						Math.abs(s - rounds[i + 12]!) < 0.01 &&
						Math.abs(u - rounds[i + 13]!) < 0.01,
				),
			).toBe(true);
		}
	expect(pipes).toBe(holders.length);
	expect(pipes).toBeGreaterThan(50);
});

test("what stands in a tank is seen through its water, and nothing else is", () => {
	const shader = drowned(propFragment);
	expect(shader).toContain(
		`districtOf(sectionAt(s).w) == ${districts.indexOf("aquaria")}`,
	);
	expect(shader).toContain(
		"else gl_FragColor = vec4(hazed(colour, dist), 1.0);",
	);
	const inside = new Set(
		blocksOf("aquaria").flatMap(({ props }) =>
			props
				.filter(
					({ u, at }) => Math.abs(u) > TANK.glass + 0.06 && at[1] < TANK.high,
				)
				.map(({ name }) => name),
		),
	);
	expect([...inside]).toEqual(["rockery"]);
});

test("leaves have no threads", () => {
	expect(propFragment).toContain("sin(thread.x)");
	expect(unwoven(propFragment)).not.toContain("sin(thread.x)");
});
