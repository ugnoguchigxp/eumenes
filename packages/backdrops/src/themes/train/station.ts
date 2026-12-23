import { Kind, Wall, type Writer } from "../../parts/buildings/writer";
import { DECK, STATION } from "./parts";
import { mix, type Landscape, type LineEvent } from "./route";
import { SignType } from "./station-signs";

/** The platform's top, its edge by the train, and its back. */
const TOP = DECK + 1.05;
const EDGE = -2.6;
const BACK = -9.4;
const CEIL = DECK + 4.6;
const STATION_FLAG: [number, number, number, number] = [3, 3, 0, STATION];
const STEEL = [0.42, 0.45, 0.48] as const;
const DARK_STEEL = [0.22, 0.24, 0.27] as const;
const SIGN_CASE = [0.24, 0.27, 0.3] as const;

type Scope = {
	out: Writer;
	event: LineEvent;
	from: number;
	a: number;
	b: number;
	variant: number;
};

function inside(scope: Scope, worldX: number) {
	return worldX >= scope.a && worldX < scope.b;
}

function stationVariant(event: LineEvent, landscape?: Landscape) {
	if (landscape === "sea") return 2;
	if (landscape === "mountains" || landscape === "fields") return 3;
	return mix(Math.floor(event.start), 91) & 1;
}

function signBox(
	scope: Scope,
	worldX: number,
	y: number,
	z: number,
	w: number,
	h: number,
	d: number,
	type: number,
	variant: number,
	glow = 0.85,
	frame: readonly number[] = SIGN_CASE,
) {
	if (!inside(scope, worldX)) return;
	scope.out.put(
		"box",
		[worldX - scope.from, y, z, 0],
		[w, h, d, Kind.sign],
		frame,
		0,
		[type, variant, glow, STATION],
	);
}

function rods(
	scope: Scope,
	worldX: number,
	z: number,
	fromY: number,
	offsets: readonly number[],
) {
	if (!inside(scope, worldX)) return;
	const h = Math.max(0.1, CEIL - 0.04 - fromY);
	for (const dx of offsets)
		scope.out.put(
			"box",
			[worldX + dx - scope.from, fromY, z, 0],
			[0.04, h, 0.04, Kind.plain],
			STEEL,
			0,
			STATION_FLAG,
		);
}

/** Platform slab, paving strip, tactile lines, car door marks, windscreen and end fences. */
function platformAndWall(scope: Scope, mid: number, length: number) {
	const { out, event, from, a, b } = scope;
	// Main platform slab (tagged STATION for subtle terrazzo paving tiles).
	out.put(
		"box",
		[mid, DECK, (EDGE + BACK) / 2, 0],
		[length, 1.05, EDGE - BACK, Kind.plain],
		[0.58, 0.58, 0.56],
		0,
		STATION_FLAG,
	);
	// White edge safety line and outer yellow studded tactile strip.
	out.put(
		"box",
		[mid, TOP, EDGE - 0.12, 0],
		[length, 0.02, 0.2, Kind.plain],
		[0.84, 0.84, 0.82],
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[mid, TOP, EDGE - 0.9, 0],
		[length, 0.03, 0.3, Kind.plain],
		[0.78, 0.67, 0.32],
		0,
		STATION_FLAG,
	);
	// Inner yellow tactile guidance line visible from the stopped window.
	out.put(
		"box",
		[mid, TOP, -5.6, 0],
		[length, 0.025, 0.3, Kind.plain],
		[0.78, 0.67, 0.32],
		0,
		STATION_FLAG,
	);
	// Car door boarding marks every 20 metres.
	for (
		let x = Math.ceil((a - event.start - 4) / 20) * 20 + event.start + 4;
		x < b;
		x += 20
	)
		out.put(
			"box",
			[x - from, TOP, EDGE - 1.6, 0],
			[0.9, 0.02, 0.5, Kind.plain],
			[0.36, 0.54, 0.64],
			0,
			STATION_FLAG,
		);
	// Back low wall with baseboard curb and concrete coping ledge.
	out.put(
		"box",
		[mid, TOP, BACK + 0.15, 0],
		[length, 0.9, 0.2, Kind.plain],
		[0.62, 0.62, 0.6],
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[mid, TOP, BACK + 0.22, 0],
		[length, 0.11, 0.12, Kind.plain],
		[0.36, 0.37, 0.39],
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[mid, TOP + 0.86, BACK + 0.15, 0],
		[length, 0.08, 0.28, Kind.plain],
		[0.7, 0.7, 0.68],
		0,
		STATION_FLAG,
	);
	// Tempered glass windscreen and stainless horizontal transom bar.
	out.put(
		"box",
		[mid, TOP + 0.94, BACK + 0.15, 0],
		[length, 1.6, 0.06, Kind.glass],
		[0.58, 0.63, 0.66],
		0,
		[1.6, 2.2, 0, Wall.clear],
	);
	out.put(
		"box",
		[mid, TOP + 1.68, BACK + 0.21, 0],
		[length, 0.05, 0.05, Kind.plain],
		[0.66, 0.68, 0.7],
		0,
		STATION_FLAG,
	);
	for (const end of [event.start, event.end])
		if (end >= from && end < scope.b && end >= a)
			out.put(
				"box",
				[end - from, TOP, (EDGE + BACK) / 2 - 0.4, 0],
				[0.08, 1.2, EDGE - BACK - 1.8, Kind.fence],
				[0.66, 0.67, 0.66],
			);
}

/** Canopy roof, fascia, gutter, transverse H-beams, longitudinal purlins and luminaire housings. */
function canopy(scope: Scope, mid: number, length: number) {
	const { out, from, a, b } = scope;
	out.put(
		"box",
		[mid, CEIL, -5.6, 0],
		[length, 0.25, 8.6, Kind.plain],
		[0.56, 0.57, 0.59],
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[mid, DECK + 4.3, EDGE - 0.6, 0],
		[length, 0.55, 0.14, Kind.plain],
		[0.64, 0.65, 0.66],
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[mid, DECK + 4.3, BACK + 0.6, 0],
		[length, 0.35, 0.3, Kind.plain],
		[0.44, 0.45, 0.47],
		0,
		STATION_FLAG,
	);
	// Longitudinal steel purlin beams for ceiling structural depth.
	for (const pz of [-4.0, -7.2])
		out.put(
			"box",
			[mid, DECK + 4.46, pz, 0],
			[length, 0.14, 0.16, Kind.plain],
			[0.39, 0.41, 0.44],
			0,
			STATION_FLAG,
		);
	// Transverse H-beams every 5 metres.
	for (let x = Math.ceil(a / 5) * 5; x < b; x += 5)
		out.put(
			"box",
			[x - from, DECK + 4.44, -5.6, 0],
			[0.24, 0.18, 8.1, Kind.plain],
			[0.42, 0.44, 0.47],
			0,
			STATION_FLAG,
		);
	// Twin luminaire fixtures with dark housing + warm-white diffuser every 10 m bay.
	for (
		let x =
			Math.ceil((a - scope.event.start - 5) / 10) * 10 + scope.event.start + 5;
		x < b;
		x += 10
	) {
		const lx = x + 5;
		if (!inside(scope, lx)) continue;
		for (const lz of [-4.4, -7.4]) {
			out.put(
				"box",
				[lx - from, DECK + 4.47, lz, 0],
				[1.76, 0.06, 0.34, Kind.plain],
				DARK_STEEL,
				0,
				STATION_FLAG,
			);
			out.put(
				"box",
				[lx - from, DECK + 4.41, lz, 0],
				[1.58, 0.05, 0.24, Kind.lamp],
				[0.86, 0.85, 0.78],
			);
		}
	}
}

/** A structural pillar with base plinth, top capital bracket, pillar name plate or emergency box. */
function pillar(scope: Scope, worldX: number, bay: number) {
	if (!inside(scope, worldX)) return;
	const { out, from, variant } = scope;
	const x = worldX - from;
	out.put(
		"box",
		[x, TOP, -6.8, 0],
		[0.32, 3.55, 0.32, Kind.plain],
		[0.48, 0.5, 0.53],
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[x, TOP, -6.8, 0],
		[0.46, 0.32, 0.46, Kind.plain],
		[0.34, 0.36, 0.39],
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[x, DECK + 4.36, -6.8, 0],
		[0.52, 0.16, 0.52, Kind.plain],
		[0.38, 0.4, 0.43],
		0,
		STATION_FLAG,
	);
	if (bay % 2 === 0) {
		signBox(
			scope,
			worldX,
			TOP + 1.12,
			-6.61,
			0.3,
			0.8,
			0.04,
			SignType.pillarPlate,
			variant,
			0.45,
			[0.32, 0.35, 0.38],
		);
	} else {
		// Red emergency stop / intercom box.
		out.put(
			"box",
			[x, TOP + 1.24, -6.61, 0],
			[0.2, 0.32, 0.08, Kind.plain],
			[0.68, 0.24, 0.22],
			0,
			STATION_FLAG,
		);
	}
}

/** A contoured 4-seat bench with twin open steel legs, slatted wood/resin seat, armrests and backrest. */
function bench(scope: Scope, worldX: number, z = -8.1) {
	if (!inside(scope, worldX)) return;
	const { out, from } = scope;
	const x = worldX - from;
	const seat = [0.56, 0.42, 0.3] as const;
	for (const dx of [-0.82, 0.82]) {
		out.put(
			"box",
			[x + dx, TOP, z, 0],
			[0.08, 0.42, 0.44, Kind.plain],
			DARK_STEEL,
			0,
			STATION_FLAG,
		);
		out.put(
			"box",
			[x + dx, TOP, z, 0],
			[0.14, 0.04, 0.52, Kind.plain],
			STEEL,
			0,
			STATION_FLAG,
		);
		out.put(
			"box",
			[x + dx, TOP + 0.42, z - 0.22, 0],
			[0.06, 0.44, 0.06, Kind.plain],
			DARK_STEEL,
			0,
			STATION_FLAG,
		);
	}
	// Twin horizontal seat slats and backrest.
	out.put(
		"box",
		[x, TOP + 0.42, z + 0.1, 0],
		[2.24, 0.07, 0.2, Kind.plain],
		seat,
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[x, TOP + 0.42, z - 0.12, 0],
		[2.24, 0.07, 0.2, Kind.plain],
		seat,
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[x, TOP + 0.58, z - 0.26, 0],
		[2.24, 0.34, 0.06, Kind.plain],
		seat,
		0,
		STATION_FLAG,
	);
	// Three slim metallic armrests dividing the four seats.
	for (const dx of [-0.56, 0, 0.56])
		out.put(
			"box",
			[x + dx, TOP + 0.49, z, 0],
			[0.04, 0.16, 0.42, Kind.plain],
			STEEL,
			0,
			STATION_FLAG,
		);
}

/** A vending machine with CanvasTexture drink showcase and a paired 2-bin recycling bin. */
function vendingArea(scope: Scope, worldX: number) {
	const { out, from } = scope;
	if (inside(scope, worldX)) {
		out.put(
			"box",
			[worldX - from, TOP, -8.65, 0],
			[1.16, 1.88, 0.72, Kind.plain],
			[0.74, 0.75, 0.73],
			0,
			STATION_FLAG,
		);
		signBox(
			scope,
			worldX,
			TOP + 0.06,
			-8.27,
			1.12,
			1.72,
			0.04,
			SignType.vending,
			0,
			0.9,
			[0.28, 0.3, 0.34],
		);
	}
	const binX = worldX + 1.1;
	if (inside(scope, binX)) {
		out.put(
			"box",
			[binX - from, TOP, -8.72, 0],
			[0.74, 0.84, 0.48, Kind.plain],
			[0.64, 0.66, 0.68],
			0,
			STATION_FLAG,
		);
		out.put(
			"box",
			[binX - 0.18 - from, TOP + 0.84, -8.72, 0],
			[0.34, 0.12, 0.48, Kind.plain],
			[0.26, 0.48, 0.66],
			0,
			STATION_FLAG,
		);
		out.put(
			"box",
			[binX + 0.18 - from, TOP + 0.84, -8.72, 0],
			[0.34, 0.12, 0.48, Kind.plain],
			[0.34, 0.56, 0.4],
			0,
			STATION_FLAG,
		);
	}
}

/** A backlit hanging station name board on twin stainless suspension rods. */
function hangingNameBoard(scope: Scope, worldX: number, z = -5.8) {
	signBox(
		scope,
		worldX,
		DECK + 3.05,
		z,
		2.75,
		0.86,
		0.12,
		SignType.nameBoard,
		scope.variant,
		0.92,
	);
	rods(scope, worldX, z, DECK + 3.91, [-0.95, 0.95]);
}

/** A standing backlit station name board on twin steel posts. */
function standingNameBoard(scope: Scope, worldX: number, z = -7.2) {
	const { out, from, variant } = scope;
	signBox(
		scope,
		worldX,
		TOP + 1.18,
		z,
		2.75,
		0.86,
		0.14,
		SignType.nameBoard,
		variant,
		0.88,
	);
	if (!inside(scope, worldX)) return;
	for (const dx of [-1.05, 1.05])
		out.put(
			"box",
			[worldX + dx - from, TOP, z, 0],
			[0.1, 1.2, 0.1, Kind.plain],
			STEEL,
			0,
			STATION_FLAG,
		);
}

/** An overhead backlit wayfinding sign on twin rods. */
function wayfindingSign(scope: Scope, worldX: number, z = -5.4) {
	signBox(
		scope,
		worldX,
		DECK + 3.16,
		z,
		2.1,
		0.65,
		0.12,
		SignType.wayfinding,
		0,
		0.86,
	);
	rods(scope, worldX, z, DECK + 3.81, [-0.72, 0.72]);
}

/** Hero composition framed in the stopped window at the platform's center (`along = 90`). */
function heroBay(scope: Scope, start: number) {
	const { variant } = scope;
	hangingNameBoard(scope, start + 88.2, -5.8);
	signBox(
		scope,
		start + 91.6,
		DECK + 3.16,
		-5.4,
		2.05,
		0.64,
		0.14,
		SignType.departure,
		0,
		0.95,
	);
	rods(scope, start + 91.6, -5.4, DECK + 3.8, [-0.72, 0.72]);
	signBox(
		scope,
		start + 93.25,
		DECK + 3.2,
		-5.4,
		0.56,
		0.56,
		0.12,
		SignType.clock,
		0,
		0.72,
	);
	rods(scope, start + 93.25, -5.4, DECK + 3.76, [0]);
	bench(scope, start + 88.1, -8.1);
	vendingArea(scope, start + 92.3);
	signBox(
		scope,
		start + 86.2,
		TOP + 0.14,
		BACK + 0.28,
		0.98,
		0.7,
		0.04,
		SignType.poster,
		variant,
		0.25,
	);
	signBox(
		scope,
		start + 95.3,
		TOP + 0.14,
		BACK + 0.28,
		0.98,
		0.7,
		0.04,
		SignType.poster,
		(variant + 1) % 4,
		0.25,
	);
}

/** A stair down from the platform with clean railings, glass head and overhead wayfinding sign. */
function stair(scope: Scope, worldX: number) {
	if (!inside(scope, worldX)) return;
	const { out, from } = scope;
	const x = worldX - from;
	const long = 14;
	const z = -6.4;
	out.put(
		"box",
		[x, TOP, z, 0],
		[long, 0.012, 3.6, Kind.plain],
		[0.16, 0.16, 0.17],
	);
	for (let step = 0; step < 12; step++)
		out.put(
			"box",
			[x - long / 2 + 0.8 + step * 1.05, TOP, z + 0.75, 0],
			[0.12, 0.016, 1.8, Kind.plain],
			[0.62 - step * 0.035, 0.62 - step * 0.035, 0.6 - step * 0.035],
		);
	for (const side of [-1.55, -0.45])
		out.put(
			"box",
			[x, TOP, z + side, 0],
			[long, 0.02, 0.12, Kind.plain],
			[0.08, 0.08, 0.09],
		);
	for (const side of [-1.9, 1.9]) {
		out.put(
			"box",
			[x, TOP, z + side, 0],
			[long, 1.05, 0.12, Kind.plain],
			[0.68, 0.68, 0.66],
			0,
			STATION_FLAG,
		);
		out.put(
			"box",
			[x, TOP + 1.05, z + side, 0],
			[long, 0.06, 0.18, Kind.plain],
			STEEL,
			0,
			STATION_FLAG,
		);
	}
	out.put(
		"box",
		[x - long / 2, TOP, z, 0],
		[0.12, 1.05, 3.8, Kind.plain],
		[0.68, 0.68, 0.66],
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[x + 1, TOP + 2.6, z, 0],
		[long + 2, 0.18, 4.2, Kind.plain],
		[0.54, 0.56, 0.59],
		0,
		STATION_FLAG,
	);
	out.put(
		"box",
		[x - long / 2 - 0.1, TOP + 1.05, z, 0],
		[0.08, 1.55, 3.8, Kind.glass],
		[0.6, 0.65, 0.68],
		0,
		[1.55, 1.9, 0, Wall.clear],
	);
	wayfindingSign(scope, worldX - 9.6, -5.4);
}

/**
 * A Japanese elevated station seen from a train stopping at its middle: ribbed canopy ceiling,
 * structural purlins and luminaires, terrazzo platform paving and tactile lines, real CanvasTexture
 * signage (station name boards, vertical pillar plates, LED departure board, wayfinding signs, clock,
 * vending showcase, framed ad posters), benches, recycling bins and a stair down.
 */
export function station(
	out: Writer,
	event: LineEvent,
	from: number,
	to: number,
	landscape?: Landscape,
) {
	const a = Math.max(event.start, from);
	const b = Math.min(event.end, to);
	if (b <= a) return;
	const mid = (a + b) / 2 - from;
	const length = b - a;
	const scope: Scope = {
		out,
		event,
		from,
		a,
		b,
		variant: stationVariant(event, landscape),
	};
	platformAndWall(scope, mid, length);
	canopy(scope, mid, length);

	const stairAt = event.start + 68;
	for (let bay = 0; bay < 18; bay++) {
		const px = event.start + 5 + bay * 10;
		const inStair = px >= stairAt - 7.5 && px <= stairAt + 9.5;
		if (!inStair) pillar(scope, px, bay);
		if (bay === 8) {
			heroBay(scope, event.start);
			continue;
		}
		const center = px + 5;
		if (Math.abs(center - stairAt) < 9.5) continue;
		if (bay % 5 === 2) standingNameBoard(scope, center);
		else if (bay % 5 === 4) hangingNameBoard(scope, center);
		else if (bay % 4 === 1) wayfindingSign(scope, center);
		if (bay % 5 === 0) {
			bench(scope, px + 3.2);
			vendingArea(scope, px + 7.2);
		} else {
			signBox(
				scope,
				px + 3.2,
				TOP + 0.14,
				BACK + 0.28,
				0.98,
				0.7,
				0.04,
				SignType.poster,
				(bay + scope.variant) % 4,
				0.25,
			);
			signBox(
				scope,
				px + 6.4,
				TOP + 0.14,
				BACK + 0.28,
				0.98,
				0.7,
				0.04,
				SignType.poster,
				(bay + scope.variant + 2) % 4,
				0.25,
			);
		}
	}
	stair(scope, stairAt);
}
