import { createRandom } from "../../parts/backdrop-gl";
import { building, mast } from "../../parts/buildings/build";
import {
	LENGTH,
	raise,
	type Unit,
	type Yard,
} from "../../parts/buildings/plant";
import type { Lot } from "../../parts/buildings/town";
import {
	Kind,
	Tree,
	createWriter,
	tree,
	type Writer,
} from "../../parts/buildings/writer";
import { works } from "../../parts/works/shape";
import { gate, shoreRocks } from "./coast";
import { countryside } from "./countryside";
import { createLayout, within, type Layout, type Site } from "./layout";
import { createLand, WATER, type Land } from "./land";
import { bridge, tunnel } from "./line";
import { seamarks } from "./seamarks";
import { station } from "./station";
import { DECK, type Chunk } from "./parts";
import { CHUNK, landscapeAt, mix, type LineEvent, type Route } from "./route";
import { CARDS, SHADES, trees } from "./trees";
import { verge } from "./verge";

const layouts = new WeakMap<Route, Layout>();
function layoutOf(route: Route) {
	let layout = layouts.get(route);
	if (!layout) {
		layout = createLayout(route);
		layouts.set(route, layout);
	}
	return layout;
}
const lands = new WeakMap<Route, Land>();
/** The land the route crosses, made once per route. */
export function landOf(route: Route) {
	let land = lands.get(route);
	if (!land) {
		land = createLand(route);
		lands.set(route, land);
	}
	return land;
}

/**
 * Whether a lot can be built on: level ground above the water. Among fields only a village's
 * lots are, so no house stands in a paddy.
 */
function buildable(land: Land, lot: Lot) {
	const x = (lot.x0 + lot.x1) / 2;
	const z = (lot.front + lot.back) / 2;
	const column = land.column(x);
	const corners = [lot.front, lot.back, z].map((at) =>
		land.height(x, at, column),
	);
	if (corners.some((h) => h < WATER + 0.3 || Math.abs(h) > 0.8)) return false;
	if (lot.district !== "country") return true;
	if (land.inValley(x, z)) return false;
	const cover = land.cover(x, z, corners[2]!, column);
	return cover.farm < 0.25 || cover.village > 0.4;
}
/** How much a lot lies in a hamlet or a farmstead's yard among the fields (none in the woods). */
function settledAt(land: Land, lot: Lot) {
	const x = (lot.x0 + lot.x1) / 2;
	const z = (lot.front + lot.back) / 2;
	return land.cover(x, z, land.height(x, z)).village;
}

/** Where the town makes way: rivers and their banks, and the hill round a tunnel near the line. */
function cleared(events: LineEvent[], lot: Pick<Lot, "x0" | "x1" | "front">) {
	return (
		within(events, "river", lot.x0, 14, lot.x1) ||
		(lot.front > -110 && within(events, "tunnel", lot.x0, 50, lot.x1))
	);
}

function plot(
	out: Writer,
	lot: Site,
	from: number,
	events: LineEvent[],
	land: Land,
) {
	if (cleared(events, lot) || !buildable(land, lot)) return;
	const random = createRandom(lot.seed);
	// Open land between towns: fewer plots built on as the land empties.
	if (lot.u < 0.12 && lot.district !== "country") return;
	// Out in the country most plots are empty, but in a hamlet or a farmstead's yard a farm stands.
	const settled = lot.district === "country" ? settledAt(land, lot) : 0;
	if (lot.district === "country" && random() > (settled > 0.4 ? 0.85 : 0.2)) {
		if (random() < 0.3)
			tree(
				out,
				(lot.x0 + lot.x1) / 2 - from,
				(lot.front + lot.back) / 2,
				random,
				1.2,
			);
		return;
	}
	if (lot.plan)
		building(out.turned({ at: [-from, 0, 0], yaw: 0 }), lot.plan, random);
}

/** Whether a piece of plant stands there: where the ground is level and dry and no river or hill is in its way. */
function stands({ x, z, w, d }: Unit, events: LineEvent[], land: Land) {
	const [x0, x1, front] = [x - w / 2, x + w / 2, z + d / 2];
	if (cleared(events, { x0, x1, front })) return false;
	return [x0, x, x1].every((at) => {
		const column = land.column(at);
		return [front, z - d / 2].every((deep) => {
			const h = land.height(at, deep, column);
			return h >= WATER + 0.3 && Math.abs(h) <= 0.8;
		});
	});
}

/** The factories' plant of [from, to). */
function plant(
	yard: Yard,
	layout: Layout,
	from: number,
	to: number,
	events: LineEvent[],
	land: Land,
) {
	const units = layout
		.units(from - LENGTH, to + LENGTH)
		.filter((unit) => stands(unit, events, land));
	const joined = (x: number) =>
		units.some((unit) => unit.kind === "pipes" && Math.abs(unit.x - x) < 1);
	for (const unit of units) {
		const { kind, x, seed } = unit;
		if (x < from || x >= to) continue;
		const ends =
			kind === "pipes"
				? { left: !joined(x - LENGTH), right: !joined(x + LENGTH) }
				: undefined;
		raise(yard, { ...unit, x: x - from, ends }, createRandom(seed));
	}
}

/** Trees along the strip between the viaduct and the first street of town, their crowns at the window. */
function lineTrees(
	out: Writer,
	lots: Lot[],
	from: number,
	random: () => number,
	events: LineEvent[],
	land: Land,
) {
	for (let x = 4; x < CHUNK; x += 8 + random() * 4) {
		const at = from + x;
		const lot = lots.find((l) => l.band === 0 && l.x0 <= at && l.x1 > at);
		if (!lot || lot.front > -10.5) continue;
		// Not over a river, nor anywhere the ground is under water.
		if (within(events, "river", at, 6) || land.height(at, -9) < WATER + 0.4)
			continue;
		const share = {
			office: 0.5,
			redevelop: 0.7,
			suburb: 0.5,
			dense: 0.2,
			shopping: 0.1,
			country: 0.2,
		}[lot.district];
		if (random() < share) {
			const speciesPick = lot.seed % 10;
			const species =
				speciesPick < 4
					? Tree.ginkgo
					: speciesPick < 6
						? Tree.cherry
						: Tree.broad;
			tree(out, x, -9 + (random() - 0.5), random, 1.05, 0, species);
		}
	}
}

/** Clips [from, to) to the open intervals outside the given events. */
function openSpans(
	from: number,
	to: number,
	events: LineEvent[],
	kinds: LineEvent["kind"][],
): [number, number][] {
	const blocked = events
		.filter((e) => kinds.includes(e.kind) && e.end > from && e.start < to)
		.map((e) => [Math.max(from, e.start), Math.min(to, e.end)] as const)
		.sort((a, b) => a[0] - b[0]);
	const spans: [number, number][] = [];
	let cur = from;
	for (const [s, e] of blocked) {
		if (s > cur + 0.5) spans.push([cur, s]);
		cur = Math.max(cur, e);
	}
	if (to > cur + 0.5) spans.push([cur, to]);
	return spans;
}

/** Foreground viaduct parapet, catenary poles with brackets/insulators, and overhead wires. */
function lineFurniture(
	out: Writer,
	events: LineEvent[],
	from: number,
	to: number,
) {
	// Low concrete parapet + handrail along open viaduct sections (well below seated eye height).
	for (const [a, b] of openSpans(from, to, events, [
		"tunnel",
		"river",
		"station",
	])) {
		const mid = (a + b) / 2 - from;
		const len = b - a;
		out.put(
			"box",
			[mid, DECK, -3.75, 0],
			[len, 0.85, 0.26, Kind.plain],
			[0.56, 0.56, 0.54],
		);
		out.put(
			"box",
			[mid, DECK + 0.86, -3.75, 0],
			[len, 0.08, 0.14, Kind.plain],
			[0.42, 0.44, 0.46],
		);
	}
	// Contact wire and messenger wire across non-tunnel, non-station spans.
	for (const [a, b] of openSpans(from, to, events, ["tunnel", "station"])) {
		const mid = (a + b) / 2 - from;
		const len = b - a;
		out.put(
			"box",
			[mid, DECK + 5.05, -3.1, 0],
			[len, 0.045, 0.045, Kind.plain],
			[0.24, 0.25, 0.27],
		);
		out.put(
			"box",
			[mid, DECK + 5.65, -3.1, 0],
			[len, 0.04, 0.04, Kind.plain],
			[0.28, 0.29, 0.31],
		);
	}
	// Catenary mast, upper bracket arm, lower steady arm, and ceramic insulator every 50 metres.
	for (let x = Math.ceil(from / 50) * 50; x < to; x += 50)
		if (
			!within(events, "tunnel", x, 2) &&
			!within(events, "river", x, 2) &&
			!within(events, "station", x, 2)
		) {
			const px = x - from;
			out.put(
				"box",
				[px, DECK, -4.6, 0],
				[0.24, 7, 0.24, Kind.plain],
				[0.45, 0.46, 0.48],
			);
			out.put(
				"box",
				[px, DECK + 5.62, -3.85, 0],
				[0.12, 0.12, 1.55, Kind.plain],
				[0.42, 0.44, 0.47],
			);
			out.put(
				"box",
				[px, DECK + 5.05, -3.85, 0],
				[0.08, 0.08, 1.45, Kind.plain],
				[0.44, 0.46, 0.48],
			);
			out.put(
				"box",
				[px, DECK + 5.56, -4.25, 0],
				[0.18, 0.18, 0.22, Kind.plain],
				[0.78, 0.78, 0.75],
			);
		}
}

/** The scenery of chunk `index`: the same route and index always give the same town. */
export function buildChunk(route: Route, index: number): Chunk {
	const from = index * CHUNK;
	const to = from + CHUNK;
	const random = createRandom(mix(route.seed, index + 1000003));
	const out = createWriter();
	const shades: number[] = [];
	const events = route.between(from - 200, to + 200);
	const layout = layoutOf(route);
	const lots = layout.lots(from, to);
	const land = landOf(route);
	for (const lot of lots) plot(out, lot, from, events, land);
	const yard: Yard = { out, works: works(), vents: [] };
	plant(yard, layout, from, to, events, land);
	countryside(out, land, from, to);
	lineTrees(out, layout.lots(from - 60, to + 60), from, random, events, land);
	// Woods near the line, built whole; further back they are cards on the ground (see ground.ts).
	for (const t of trees(land, from, to, 0, SHADES))
		(-t.z < CARDS ? out.trees : shades).push(
			t.x - from,
			t.y - 0.2,
			t.z,
			t.tall,
			t.turn,
			t.seed,
			t.species,
			t.shade,
		);
	gate(out, land, from, to, random);
	const sea = seamarks(land, from, to, yard.works);
	// Now and then a radio tower stands over the far town.
	const middle = from + CHUNK / 2;
	if (
		route.urbanity(middle) > 0.45 &&
		route.works(middle) < 0.5 &&
		random() < 0.05 &&
		!within(events, "river", middle, 14) &&
		Math.abs(land.height(middle, -310)) < 0.8
	)
		mast(out, CHUNK / 2, -300 - random() * 40, random);

	// The line itself: parapet, poles with arms and wires, and whatever the train is passing.
	lineFurniture(out, events, from, to);
	for (const event of route.between(from - 80, to + 80)) {
		if (event.kind === "tunnel") tunnel(out, event, from, to);
		else if (event.kind === "river") bridge(out, event, from, to);
		else
			station(
				out,
				event,
				from,
				to,
				landscapeAt(route.seed, (event.start + event.end) / 2, route.landscape)
					.kind,
			);
	}
	return {
		index,
		box: Float32Array.from(out.values.box),
		prism: Float32Array.from(out.values.prism),
		cylinder: Float32Array.from(out.values.cylinder),
		trees: Float32Array.from(out.trees),
		shades: Float32Array.from(shades),
		rocks: shoreRocks(land, from, to),
		blocks: Float32Array.from(sea.blocks),
		lamps: Float32Array.from(sea.lamps),
		works: yard.works,
		vents: Float32Array.from(yard.vents),
		verge: verge(land, from, to),
	};
}
