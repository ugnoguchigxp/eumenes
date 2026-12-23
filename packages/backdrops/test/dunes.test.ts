import { beforeAll, expect, test, vi } from "bun:test";
import { createCourse } from "../src/themes/flight/course";
import { smallDunes } from "../src/parts/dunes/kinds";
import { ROCK_CELL, acrossOf } from "../src/parts/dunes/outcrops";
import { picturesOf } from "../src/parts/dunes/pictures";
import { facesOf } from "../src/parts/dunes/edges";
import {
	RIPPLES,
	RIPPLE_CELLS,
	ripplePicture,
} from "../src/parts/dunes/ripples";
import { grow, type Dunes } from "../src/parts/dunes/sand";
import {
	FIELD,
	FIELDS,
	fieldAt,
	MEET,
	fieldsAround,
	greatNames,
	sandHeight,
	WIND,
} from "../src/parts/dunes/sea";
import { TILE } from "../src/parts/noise";
import {
	desertAt,
	desertLand,
	desertOasis,
	unseen,
} from "../src/themes/flight/ground";
import { sunOf } from "../src/themes/flight/sun";
import { SITES, sitesAround } from "../src/parts/mountains/layout";
import { half } from "../src/parts/mountains/maps";
import {
	OASES,
	OASIS_CELL,
	PALM,
	PALMS,
	oasesAround,
	palmsOf,
	shoreAt,
	type Oasis,
} from "../src/themes/flight/oasis";
import { COARSER, coarseDesert } from "./coarse-desert";

// Laying sand and flying over it takes a few seconds, more on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let great: Dunes[];
let small: Dunes;
beforeAll(() => {
	({ great, small } = coarseDesert());
}, 60_000);

/** The slope along x and z of each cell, the square running on over its edges. */
function slopes({ cells: n, metres, height: h }: Dunes) {
	const out: [number, number][] = [];
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++)
			out.push([
				(h[j * n + ((i + 1) % n)]! - h[j * n + ((i + n - 1) % n)]!) /
					(2 * metres),
				(h[((j + 1) % n) * n + i]! - h[((j + n - 1) % n) * n + i]!) /
					(2 * metres),
			]);
	return out;
}
/** How much of the ground's rise and fall is along the wind, 0 to 1: a half were it the same every way. */
function acrossTheWind(dunes: Dunes) {
	let xx = 0;
	let zz = 0;
	for (const [x, z] of slopes(dunes)) {
		xx += x * x;
		zz += z * z;
	}
	return xx / (xx + zz);
}
const top = (h: Float32Array) => h.reduce((a, b) => Math.max(a, b), 0);
const oases = (cells: number) => {
	const out: Oasis[] = [];
	for (let j = 0; j < cells; j++)
		for (let i = 0; i < cells; i++) {
			const oasis = desertOasis(20 + i, 20 + j);
			if (oasis) out.push(oasis);
		}
	return out;
};

test("the same seed grows the same dunes, another seed others", () => {
	expect(grow(smallDunes, 7, COARSER).height).toEqual(small.height);
	expect(grow(smallDunes, 8, COARSER).height).not.toEqual(small.height);
});

test("a square of dunes meets itself at its edges as smoothly as anywhere in it", () => {
	for (const { cells: n, height: h } of [...great, small]) {
		let inside = 0;
		let edge = 0;
		for (let j = 0; j < n; j++) {
			for (let i = 0; i < n - 1; i++)
				inside = Math.max(
					inside,
					Math.abs(h[j * n + i + 1]! - h[j * n + i]!),
					Math.abs(h[(i + 1) * n + j]! - h[i * n + j]!),
				);
			edge = Math.max(
				edge,
				Math.abs(h[j * n]! - h[j * n + n - 1]!),
				Math.abs(h[j]! - h[(n - 1) * n + j]!),
			);
		}
		expect(edge).toBeLessThanOrEqual(inside * 1.25);
	}
});

test("every kind lies across the wind, long backs up it and slip faces down it, with hardly any flat ground", () => {
	for (const dunes of [...great, small]) {
		expect(dunes.height.every((h) => Number.isFinite(h) && h >= 0)).toBe(true);
		expect(acrossTheWind(dunes)).toBeGreaterThan(0.75);
		// The wind blows toward +x: there the ground falls steeply, and nowhere does it rise so.
		const steep = slopes(dunes).filter(([x, z]) => Math.hypot(x, z) > 0.5);
		const lee = steep.filter(([x]) => x < 0).length;
		expect(steep.length).toBeGreaterThan(dunes.cells ** 2 * 0.01);
		expect(lee / steep.length).toBeGreaterThan(0.99);
		const ups = slopes(dunes).filter(([x]) => x > 0).length;
		expect(ups / dunes.cells ** 2).toBeGreaterThan(0.55);
		const flat = dunes.height.filter((h) => h < 0.3).length;
		expect(flat / dunes.cells ** 2).toBeLessThan(0.06);
	}
	for (const { height } of great) {
		expect(top(height)).toBeGreaterThan(90);
		expect(top(height)).toBeLessThan(170);
	}
	expect(top(small.height)).toBeGreaterThan(20);
	expect(top(small.height)).toBeLessThan(32);
});

test("the sun stands low, the same way off the wind whatever the hour or the flight's way", () => {
	const wind = [Math.sin(WIND), -Math.cos(WIND)] as const;
	for (const at of [
		[0.2, 0.95, 0.1],
		[-0.8, 0.3, 0.5],
		[0.6, 0.05, -0.8],
	])
		for (const centre of [0, 1.3, -2]) {
			const [x, y, z] = sunOf(at, centre, "desert");
			const flat = Math.hypot(x, z);
			// Off the line the wind blows along by 40 degrees: in its face, never with it or square to it.
			expect((x * wind[0] + z * wind[1]) / flat).toBeCloseTo(
				-Math.cos((40 * Math.PI) / 180),
				6,
			);
			expect(Math.asin(y)).toBeLessThan((21.1 * Math.PI) / 180);
			expect(Math.hypot(x, y, z)).toBeCloseTo(1, 6);
		}
});

test("grown to the finest grid, sand slides where it is too steep: slip faces at its own angle, none steeper", () => {
	const fine = grow(smallDunes, 7);
	expect(fine.cells).toBe(512);
	const angles = slopes(fine)
		.map(([x, z]) => (Math.atan(Math.hypot(x, z)) * 180) / Math.PI)
		.sort((a, b) => a - b);
	const at = (share: number) => angles[Math.floor(share * angles.length)]!;
	expect(at(0.98)).toBeGreaterThan(30);
	expect(at(0.999)).toBeLessThan(33.5);
	// Most of the ground is a gentle windward side.
	expect(at(0.5)).toBeLessThan(12);
});

test("the pictures hold the height and its slope, down to one cell, and keep small dunes off the steep", () => {
	const waves = great[0]!;
	const n = waves.cells;
	const { layers, height, room: free } = picturesOf(waves, true);
	expect(layers.length).toBe(2);
	for (const levels of layers) {
		expect(levels.length).toBe(Math.log2(n) + 1);
		levels.forEach((level, i) => expect(level.length).toBe((n >> i) ** 2 * 4));
	}
	const levels = layers[0]!;
	expect(free!.length).toBe((n / 2) ** 2);
	expect(height.length).toBe((n / 2) ** 2);
	const slope = slopes(waves);
	// Away from the crests the picture is the dunes themselves.
	const { open } = facesOf(waves);
	const plain = [...slope.keys()].filter(
		(k) => k % 997 === 0 && open.height[k] === waves.height[k],
	);
	expect(plain.length).toBeGreaterThan(20);
	for (const at of plain) {
		expect(levels[0]![at * 4]).toBe(half(waves.height[at]!));
		expect(levels[0]![at * 4 + 1]).toBe(half(slope[at]![0]));
		expect(levels[0]![at * 4 + 2]).toBe(half(slope[at]![1]));
	}
	const room = (k: number) => levels[0]![k * 4 + 3]!;
	const crest = waves.height.indexOf(top(waves.height));
	expect(room(crest)).toBeLessThan(half(0.3));
	expect(slope.some((_, k) => room(k) > half(0.9))).toBe(true);
});

test("a crest is where the open sand and the slip face cross: the lower of the two is the ground", () => {
	const fine = grow(smallDunes, 7);
	const { cells: n, metres, height: h } = fine;
	const { open, slip } = facesOf(fine);
	let apart = 0;
	let sharp = 0;
	let crossings = 0;
	let highest = 0;
	for (let k = 0; k < n * n; k++) {
		const lower = Math.min(open.height[k]!, slip.height[k]!);
		apart = Math.max(apart, Math.abs(lower - h[k]!));
		highest = Math.max(highest, open.height[k]!, slip.height[k]!);
		// Between two cells the one side passes under the other: there the slope changes at once.
		const next = k % n === n - 1 ? k - n + 1 : k + 1;
		const here = slip.height[k]! - open.height[k]!;
		const there = slip.height[next]! - open.height[next]!;
		if (here * there >= 0) continue;
		crossings++;
		sharp += Math.hypot(
			slip.across[k]! - open.across[k]!,
			slip.down[k]! - open.down[k]!,
		);
	}
	// Never off the sand as it was grown by more than a crest is blunted by its cells.
	expect(apart).toBeLessThan(metres);
	expect(highest).toBeLessThan(top(h) + 8);
	expect(crossings).toBeGreaterThan(500);
	expect(sharp / crossings).toBeGreaterThan(0.45);
});

test("the ripples run across the wind a metre or two apart, and their square repeats without a seam", () => {
	const levels = ripplePicture(3);
	const n = RIPPLE_CELLS;
	expect(levels.length).toBe(Math.log2(n) + 1);
	expect(ripplePicture(3)[0]).toEqual(levels[0]);
	const number = (v: number) => {
		const e = (v >> 10) & 31;
		const m = v & 1023;
		return (
			(v & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -24 * m)
		);
	};
	const h = Float32Array.from({ length: n * n }, (_, k) =>
		number(levels[0]![k * 4]!),
	);
	let rises = 0;
	let along = 0;
	let across = 0;
	let seam = 0;
	let inside = 0;
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			const k = j * n + i;
			const east = h[j * n + ((i + 1) % n)]!;
			if (h[k]! < 0 && east >= 0) rises++;
			along += (east - h[k]!) ** 2;
			across += (h[((j + 1) % n) * n + i]! - h[k]!) ** 2;
			if (i === n - 1) seam = Math.max(seam, Math.abs(east - h[k]!));
			else inside = Math.max(inside, Math.abs(east - h[k]!));
		}
	const apart = (RIPPLES * n) / rises;
	expect(apart).toBeGreaterThan(1);
	expect(apart).toBeLessThan(2);
	expect(along).toBeGreaterThan(across * 3);
	expect(seam).toBeLessThanOrEqual(inside);
});

test("fields of every kind lie side by side and run into each other without a step", () => {
	const seen = new Set<number>();
	for (let i = -6; i < 6; i++)
		for (let j = -6; j < 6; j++) seen.add(fieldAt(i, j).which);
	expect(seen.size).toBe(greatNames.length);
	// Walked a metre at a time from well inside one field into the next, both ways: never more
	// than the steepest sand rises in a metre, the small dunes on the great ones and all.
	const heights = {
		great: great.map((dunes) => dunes.height),
		room: great.map((dunes) => picturesOf(dunes, true).room!),
		small: small.height,
	};
	const at = (x: number, z: number) => sandHeight(heights, x, z, x, z);
	let step = 0;
	for (let k = 0; k < 24; k++) {
		const edge = FIELD * (20 + (k % 6));
		const along = FIELD * 21 + k * 911.3;
		let across = at(edge - MEET, along);
		let down = at(along, edge - MEET);
		for (let d = 1 - MEET; d <= MEET; d++) {
			const next = at(edge + d, along);
			const below = at(along, edge + d);
			step = Math.max(step, Math.abs(next - across), Math.abs(below - down));
			across = next;
			down = below;
		}
	}
	expect(step).toBeLessThan(0.8);
	// The shaders are given the same fields, counted from the eye's tile.
	const [x, z, fromX, fromZ] = [350_000, -90_000, 348_160, -90_112];
	const { data, first } = fieldsAround(x, z, fromX, fromZ);
	const i0 = Math.round((first[0] + fromX) / FIELD - 0.5);
	const j0 = Math.round((first[1] + fromZ) / FIELD - 0.5);
	expect(i0).toBeLessThan(Math.floor(x / FIELD));
	expect(i0 + FIELDS - 1).toBeGreaterThan(Math.floor(x / FIELD));
	for (let j = 0; j < FIELDS; j++)
		for (let i = 0; i < FIELDS; i++) {
			const { flip, u, v, which } = fieldAt(i0 + i, j0 + j);
			const told = data.slice((j * FIELDS + i) * 8, (j * FIELDS + i + 1) * 8);
			[
				(i0 + i + 0.5) * FIELD - fromX,
				(j0 + j + 0.5) * FIELD - fromZ,
				u,
				v,
				flip,
				which,
				0,
				0,
			].forEach((value, n) => expect(told[n]).toBeCloseTo(value, 4));
		}
});

test("about a third of the cells hold one rock, which stands out of the sand and ends inside its cell", () => {
	let held = 0;
	const cells = 24;
	for (let j = 0; j < cells; j++)
		for (let i = 0; i < cells; i++) {
			const rock = desertLand().rockAt(100 + i, 100 + j);
			if (!rock) continue;
			held++;
			const across = acrossOf(rock);
			let highest = -Infinity;
			for (let v = -9; v <= 9; v++)
				for (let u = -9; u <= 9; u++)
					highest = Math.max(
						highest,
						desertAt(rock.x + (u / 20) * across, rock.z + (v / 20) * across),
					);
			let round = 0;
			for (let k = 0; k < 16; k++)
				round +=
					desertAt(
						rock.x + 0.5 * across * Math.cos((k * Math.PI) / 8),
						rock.z + 0.5 * across * Math.sin((k * Math.PI) / 8),
					) / 16;
			expect(highest - round).toBeGreaterThan(20);
			expect(Math.abs(rock.x / ROCK_CELL - 100.5 - i)).toBeLessThan(0.5);
			expect(Math.abs(rock.z / ROCK_CELL - 100.5 - j)).toBeLessThan(0.5);
		}
	expect(held / cells ** 2).toBeGreaterThan(0.27);
	expect(held / cells ** 2).toBeLessThan(0.43);
	// No step where two cells meet.
	for (let k = 0; k < 2000; k++) {
		const [edge, along] = [ROCK_CELL * (100 + (k % 20)), 330_000 + k * 31.7];
		expect(
			Math.abs(desertAt(edge - 0.005, along) - desertAt(edge + 0.005, along)),
		).toBeLessThan(0.1);
		expect(
			Math.abs(desertAt(along, edge - 0.005) - desertAt(along, edge + 0.005)),
		).toBeLessThan(0.1);
	}
});

test("the shaders get the same rocks and oases, counted from the eye's tile", () => {
	const [x, z] = [335_000, 338_000];
	const [fromX, fromZ] = [
		Math.floor(x / TILE) * TILE,
		Math.floor(z / TILE) * TILE,
	];
	const { data } = sitesAround(desertLand().standing, x, z, fromX, fromZ);
	const i0 = Math.floor(x / ROCK_CELL) - SITES / 2;
	const j0 = Math.floor(z / ROCK_CELL) - SITES / 2;
	let seen = 0;
	for (let j = 0; j < SITES; j++)
		for (let i = 0; i < SITES; i++) {
			const rock = desertLand().rockAt(i0 + i, j0 + j);
			const at = (j * SITES + i) * 8;
			if (!rock) {
				expect(data[at + 5]).toBe(-1);
				continue;
			}
			seen++;
			expect(data[at]).toBeCloseTo(rock.x - fromX, 1);
			expect(data[at + 1]).toBeCloseTo(rock.z - fromZ, 1);
			expect(data[at + 5]).toBe(rock.which);
		}
	expect(seen).toBeGreaterThan(20);
	const water = oasesAround(desertOasis, x, z, fromX, fromZ);
	expect(water.data.length).toBe(OASES * 8);
	water.near.forEach((oasis, n) => {
		expect(water.data[n * 8]).toBeCloseTo(oasis.x - fromX, 1);
		expect(water.data[n * 8 + 4]).toBeCloseTo(oasis.radius, 3);
		expect(water.data[n * 8 + 5]).toBeCloseTo(oasis.level, 3);
	});
});

test("an oasis is a rare thing: still water in a hollow of the sand, away from rock, palms on its dry shore", () => {
	const found = oases(9);
	expect(found.length / 81).toBeGreaterThan(0.12);
	expect(found.length / 81).toBeLessThan(0.34);
	for (const oasis of found) {
		// Flat water over the whole lake, and the land above it all round.
		expect(desertAt(oasis.x, oasis.z)).toBeCloseTo(oasis.level, 6);
		for (let k = 0; k < 48; k++) {
			const angle = (k * Math.PI) / 24;
			let last = 0;
			for (let d = 0; d < 330; d += 5) {
				const x = oasis.x + d * Math.cos(angle);
				const z = oasis.z + d * Math.sin(angle);
				const shore = shoreAt(oasis, x, z);
				const h = desertAt(x, z) - oasis.level;
				if (shore < 0) expect(h).toBeCloseTo(0, 6);
				else if (shore < 60) expect(h).toBeGreaterThan(0);
				if (d > 0) expect(Math.abs(h - last)).toBeLessThan(6);
				last = h;
			}
		}
		// Well inside its cell, so its hollow is never cut off at the edge.
		expect(Math.abs(oasis.x / OASIS_CELL - 0.5 - oasis.cell[0])).toBeLessThan(
			0.3,
		);
		expect(Math.abs(oasis.z / OASIS_CELL - 0.5 - oasis.cell[1])).toBeLessThan(
			0.3,
		);
		for (let b = -1; b <= 1; b++)
			for (let a = -1; a <= 1; a++) {
				const rock = desertLand().rockAt(
					Math.floor(oasis.x / ROCK_CELL) + a,
					Math.floor(oasis.z / ROCK_CELL) + b,
				);
				if (rock)
					expect(
						Math.hypot(rock.x - oasis.x, rock.z - oasis.z),
					).toBeGreaterThan(900);
			}
	}
	for (const oasis of found.slice(0, 6)) {
		const palms = palmsOf(oasis, desertAt);
		expect(palms.length % PALM).toBe(0);
		expect(palms.length / PALM).toBeGreaterThan(150);
		expect(palms.length / PALM).toBeLessThanOrEqual(PALMS);
		for (let k = 0; k < palms.length; k += PALM) {
			const [x, y, z, tall] = [0, 1, 2, 3].map((n) => palms[k + n]!) as [
				number,
				number,
				number,
				number,
			];
			expect(shoreAt(oasis, oasis.x + x, oasis.z + z)).toBeGreaterThan(2);
			expect(y).toBeCloseTo(desertAt(oasis.x + x, oasis.z + z) - 0.2, 2);
			expect(tall).toBeLessThan(20);
		}
	}
});

test("an oasis ahead draws the flight by it, a few hundred metres to its side", () => {
	let flights = 0;
	for (let seed = 0; seed < 600 && flights < 5; seed++) {
		const course = createCourse("desert", seed);
		const { tile, x, z, yaw } = course.pose();
		const [ax, az] = [tile[0] * TILE + x, tile[1] * TILE + z];
		const oasis = desertOasis(
			Math.floor(ax / OASIS_CELL),
			Math.floor(az / OASIS_CELL),
		);
		if (!oasis) continue;
		const on = (oasis.x - ax) * Math.sin(yaw) - (oasis.z - az) * Math.cos(yaw);
		const side =
			(oasis.x - ax) * Math.cos(yaw) + (oasis.z - az) * Math.sin(yaw);
		if (on < 4000 || on > 6000 || Math.abs(side) > 1500) continue;
		flights++;
		let nearest = Infinity;
		for (let t = 0; t < 110; t += 0.25) {
			course.step(0.25);
			const pose = course.pose();
			const [px, pz] = [
				pose.tile[0] * TILE + pose.x,
				pose.tile[1] * TILE + pose.z,
			];
			nearest = Math.min(nearest, Math.hypot(oasis.x - px, oasis.z - pz));
			expect(pose.y - desertAt(px, pz)).toBeGreaterThan(unseen.desert + 10);
		}
		expect(nearest, `seed ${seed}`).toBeLessThan(900);
		expect(nearest, `seed ${seed}`).toBeGreaterThan(200);
	}
	expect(flights).toBe(5);
});
