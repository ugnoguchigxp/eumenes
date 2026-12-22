import { expect, test } from "vitest";
import {
	drawPictures,
	tuftColours,
	tuftGeometry,
} from "../submarine/growth/cards";
import { growthGeometries, growthProportions } from "../submarine/growth/forms";
import {
	growthShapeNames,
	stoneShapeNames,
	tuftForms,
	type GrowthShape,
	type StoneShape,
	type TuftForm,
} from "../submarine/growth/kinds";
import { outcropHeight } from "../submarine/growth/outcrop";
import { Brush, HEIGHT, pictures, WIDTH } from "../submarine/growth/pictures";

type Shape = Exclude<GrowthShape, StoneShape>;
/** The shapes made here: the stones of the sea floor have their own. */
const own = growthShapeNames.filter(
	(name): name is Shape =>
		!(stoneShapeNames as readonly string[]).includes(name),
);

/** The most triangles each shape may have. */
const MOST: Record<Shape, number> = {
	mound: 1200,
	stack: 900,
	lump: 48,
	brain: 96,
	starCoral: 96,
	knobs: 210,
	massive: 640,
	sprigs: 192,
	thicketA: 900,
	thicketB: 900,
	thicketC: 900,
	thicketFar: 120,
	table: 560,
	plates: 640,
	pillar: 560,
	barrel: 560,
	polyp: 600,
	bamboo: 288,
	slug: 200,
	worms: 300,
	barnacles: 360,
	mussels: 360,
	chimney: 900,
};

const shapes = growthGeometries();

test("every shape keeps to its triangles, stands on the floor in the unit box, with unit normals", () => {
	for (const name of own) {
		const geometry = shapes[name];
		const position = geometry.getAttribute("position");
		const normal = geometry.getAttribute("normal");
		expect(geometry.getIndex()!.count / 3, name).toBeLessThanOrEqual(
			MOST[name],
		);
		expect(normal.count, name).toBe(position.count);
		let low = Infinity;
		let high = -Infinity;
		let wide = 0;
		let off = 0;
		for (let i = 0; i < position.count; i++) {
			const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
			low = Math.min(low, y);
			high = Math.max(high, y);
			wide = Math.max(wide, Math.abs(x), Math.abs(z));
			const long = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
			off = Math.max(
				off,
				Math.abs(long - 1),
				Number.isFinite(x + y + z) ? 0 : 1,
			);
		}
		expect(off, name).toBeLessThan(1e-4);
		expect(low, name).toBeCloseTo(0, 6);
		expect(high, name).toBeCloseTo(1, 6);
		expect(wide, name).toBeLessThanOrEqual(0.5 + 1e-6);
		expect(wide, name).toBeGreaterThan(0.4);
	}
});

test("every corner says how much darker or paler than its part it is", () => {
	for (const name of own) {
		const shade = shapes[name].getAttribute("aShade");
		expect([shade.itemSize, shade.count], name).toEqual([
			3,
			shapes[name].getAttribute("position").count,
		]);
		expect(
			shade.array.every((v) => v >= -1 && v <= 1),
			name,
		).toBe(true);
	}
});

test("the same shapes are made every time, and each has its proportions", () => {
	const again = growthGeometries();
	for (const name of own) {
		for (const attribute of ["position", "normal", "aShade"])
			expect(again[name].getAttribute(attribute).array, name).toEqual(
				shapes[name].getAttribute(attribute).array,
			);
		const [height, depth] = growthProportions[name];
		expect(height > 0 && depth > 0, name).toBe(true);
	}
});

test("what is planted by outcropHeight sits on the outcrop that is drawn", () => {
	for (const name of ["mound", "stack"] as const) {
		const position = shapes[name].getAttribute("position");
		const index = shapes[name].getIndex()!;
		let worst = 0;
		for (let f = 0; f < index.count; f += 3) {
			const corners = [0, 1, 2].map((k) => {
				const i = index.getX(f + k);
				return [position.getX(i), position.getY(i), position.getZ(i)] as const;
			});
			const mean = [0, 1, 2].map(
				(k) => (corners[0]![k]! + corners[1]![k]! + corners[2]![k]!) / 3,
			);
			for (const [x, y, z] of [...corners, mean])
				worst = Math.max(worst, Math.abs(outcropHeight(name, x!, z!) - y!));
		}
		expect(worst, name).toBeLessThan(0.01);
		expect(outcropHeight(name, 0.49, 0.49)).toBe(0);
	}
});

test("each tuft's cards keep to their triangles and hold what the shader reads", () => {
	const most: Record<TuftForm, number> = {
		blades: 12,
		turf: 12,
		ribbon: 16,
		whips: 12,
		pen: 8,
		brittle: 2,
		kelp: 240,
		kelpFar: 96,
	};
	for (const form of tuftForms) {
		const geometry = tuftGeometry(form);
		const position = geometry.getAttribute("position");
		const card = geometry.getAttribute("aCard");
		expect(geometry.getIndex()!.count / 3, form).toBeLessThanOrEqual(
			most[form],
		);
		expect([position.itemSize, card.itemSize, card.count]).toEqual([
			3,
			4,
			position.count,
		]);
		expect(card.array.every(Number.isFinite), form).toBe(true);
		// The picture's u, the place up the spine and the picture's v.
		expect(
			position.array.every((v) => v >= 0 && v <= 1),
			form,
		).toBe(true);
	}
	// A kelp keeps its colours when the far one takes its place.
	expect(tuftColours.kelpFar).toEqual(tuftColours.kelp);
});

const paint = () => {
	const drawing = drawPictures();
	let slices = 1;
	let step = drawing.next();
	for (; !step.done; step = drawing.next()) slices++;
	return { stock: step.value, slices };
};

test("the sixteen pictures are each partly covered, and the same every time", () => {
	const { stock, slices } = paint();
	expect(slices).toBeGreaterThan(1);
	expect(stock.layers).toBe(16);
	expect(stock.data.length).toBe(stock.width * stock.height * 4 * 16);
	for (let layer = 0; layer < stock.layers; layer++) {
		const pixels = stock.width * stock.height;
		let covered = 0;
		for (let i = 0; i < pixels; i++)
			if (stock.data[(layer * pixels + i) * 4 + 3]! > 127) covered++;
		expect(covered / pixels, `layer ${layer}`).toBeGreaterThan(0.08);
		expect(covered / pixels, `layer ${layer}`).toBeLessThan(0.6);
	}
	for (const form of tuftForms) {
		expect(stock.layerOf[form].length, form).toBeGreaterThan(0);
		for (const layer of stock.layerOf[form])
			expect(layer).toBeLessThan(stock.layers);
	}
	// (Byte by byte: a deep comparison of eight million values takes many seconds.)
	expect(Buffer.from(paint().stock.data).equals(Buffer.from(stock.data))).toBe(
		true,
	);
}, 60_000);

/**
 * The painting stops between ribbons once it has gone on 3 ms, so no one spell is longer than 8 ms
 * while no one ribbon takes 5. Each is timed at its quickest of several goes, which a busy machine
 * does not stretch.
 */
test("no ribbon of a picture takes so long that a spell of painting could pass 8 ms", () => {
	const brush = new Brush();
	const data = new Uint8Array(WIDTH * HEIGHT * 4);
	const drawn = Object.values(pictures).flatMap((looks) =>
		looks.map((look) => look()),
	);
	const quickest: number[] = [];
	for (let go = 0; go < 5; go++) {
		let k = 0;
		for (const { card, strokes } of drawn)
			for (const stroke of strokes) {
				const from = performance.now();
				brush.paint(data, 0, card, stroke);
				const took = performance.now() - from;
				quickest[k] = Math.min(quickest[k] ?? Infinity, took);
				k++;
			}
	}
	expect(Math.max(...quickest)).toBeLessThan(5);
}, 60_000);
