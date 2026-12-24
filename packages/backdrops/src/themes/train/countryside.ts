import { createRandom } from "../../parts/backdrop-gl";
import { farmhouse } from "../../parts/buildings/farm";
import {
	Kind,
	seedOf,
	shade,
	Wall,
	type Writer,
} from "../../parts/buildings/writer";
import { COLUMN, fieldsOf, KINDS, ROADS, ROW, type Ground } from "./farmland";
import type { Land } from "./land";
import { mix } from "./route";
import { FARMS } from "./terraces";

/** What stands on the fields: poles along the roads, houses of film in the beds, a shed at a crossing. */
/** Metres back from the line that poles stand, that their wires are seen, and that the rest stands. */
const POLES = [35, 250] as const;
const WIRED = 70;
const THINGS = [62, 250] as const;
/** From one pole to the next, and from the road's middle: just off its edge. */
const SPAN = 35;
const BESIDE = 2.2;
const TALL = 9;

const steel = [0.55, 0.56, 0.55];
const concrete = [0.6, 0.59, 0.56];

/** Whether (x, z) is out in the fields: level, dry, and in no village or wood. */
function open(land: Land, x: number, z: number) {
	const column = land.column(x);
	const h = land.height(x, z, column);
	const { farm, village, town } = land.cover(x, z, h, column);
	return Math.abs(h) < 0.8 && farm > 0.3 && village < 0.2 && town < 0.2;
}

/** The poles beside the roads of [from, to), each with where its road goes on to. */
export function poles(land: Land, from: number, to: number) {
	const fields = fieldsOf(land.seed);
	const found: { at: Ground; next: Ground; seed: number }[] = [];
	const [near, far] = POLES;
	const corners = [from, to].flatMap((x) =>
		[-near, -far].map((z) => fields.inward([x, z])),
	);
	const range = (i: 0 | 1, step: number) => {
		const all = corners.map((corner) => corner[i] / step);
		return [
			Math.floor(Math.min(...all)) - 1,
			Math.ceil(Math.max(...all)) + 1,
		] as const;
	};
	const add = (here: Ground, there: Ground, seed: number) => {
		const at = fields.outward(here);
		const [x, z] = at;
		if (x < from || x >= to || z > -near || z < -far) return;
		if (open(land, x, z)) found.push({ at, next: fields.outward(there), seed });
	};
	/** Where a pole stands along a road that runs back from the line: not in one that crosses it. */
	const offRoad = (k: number) => {
		const v = (k + 0.5) * SPAN;
		const row = Math.round(v / ROW);
		return fields.roadAlong(row) && Math.abs(v - fields.rowLine(row)) < 2.6
			? fields.rowLine(row) + 2.9
			: v;
	};
	const [firstRow, lastRow] = range(1, ROW);
	const [firstU, lastU] = range(0, SPAN);
	for (let row = firstRow; row <= lastRow; row++) {
		if (!fields.roadAlong(row)) continue;
		const v = fields.rowLine(row) + BESIDE;
		for (let k = firstU; k <= lastU; k++)
			add([(k + 0.5) * SPAN, v], [(k + 1.5) * SPAN, v], mix(row, k));
	}
	// Along every other road that runs back from the line.
	const [firstColumn, lastColumn] = range(0, COLUMN);
	const [firstV, lastV] = range(1, SPAN);
	for (let column = firstColumn; column <= lastColumn; column++) {
		if (!fields.roadAcross(column) || (column / ROADS.columns) % 2) continue;
		const u = column * COLUMN - BESIDE;
		for (let k = firstV; k <= lastV; k++)
			add([u, offRoad(k)], [u, offRoad(k + 1)], mix(column, k + 7));
	}
	return found;
}

const headingOf = ([x0, z0]: Ground, [x1, z1]: Ground) =>
	Math.atan2(-(z1 - z0), x1 - x0);

function pole(out: Writer, at: Ground, yaw: number, random: () => number) {
	const own = out.turned({ at: [at[0], 0, at[1]], yaw });
	own.put(
		"cylinder",
		[0, -0.3, 0, 0],
		[0.32, TALL + 0.3, 0.32, Kind.plain],
		shade(concrete, random),
	);
	// The arms lie across the road, with their insulators.
	for (const [y, long] of [
		[TALL - 0.5, 1.7],
		[TALL - 1.5, 1.2],
	] as const) {
		own.put("box", [0, y, 0, 0], [0.1, 0.12, long, Kind.plain], steel);
		for (const side of [-0.45, 0, 0.45])
			own.put(
				"box",
				[0, y + 0.12, side * long, 0],
				[0.12, 0.2, 0.12, Kind.plain],
				[0.78, 0.77, 0.73],
			);
	}
	if (random() < 0.3)
		own.put(
			"cylinder",
			[0.36, TALL - 3.1, 0, 0],
			[0.5, 0.95, 0.5, Kind.plain],
			[0.6, 0.62, 0.61],
		);
}
/** Three wires to the next pole, hanging a little. */
function wires(out: Writer, a: Ground, b: Ground, yaw: number) {
	const own = out.turned({ at: [a[0], TALL - 0.18, a[1]], yaw });
	const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
	const parts = 4;
	const sag = (t: number) => -2.2 * t * (1 - t);
	for (const side of [-0.76, 0, 0.76])
		for (let i = 0; i < parts; i++) {
			const [t0, t1] = [i / parts, (i + 1) / parts];
			const [y0, y1] = [sag(t0), sag(t1)];
			const angle = Math.atan2(y1 - y0, (t1 - t0) * long);
			own.put(
				"box",
				[((t0 + t1) / 2) * long, (y0 + y1) / 2, side, angle],
				[
					Math.hypot(y1 - y0, (t1 - t0) * long) + 0.02,
					0.045,
					0.045,
					Kind.plain,
				],
				[0.3, 0.31, 0.32],
			);
		}
}

/** Houses of clear film over hoops, side by side in one plot. */
function filmHouses(
	out: Writer,
	long: number,
	count: number,
	random: () => number,
) {
	for (let i = 0; i < count; i++) {
		const z = (i - (count - 1) / 2) * 6.9;
		const look = shade([0.79, 0.82, 0.81], random, 0.05);
		// A drum half sunk in the ground: its hoops stand every metre and a half.
		out.put(
			"cylinder",
			[-long / 2, 0.15, z, -Math.PI / 2],
			[6, long, 6, Kind.plain],
			look,
			seedOf(random),
			[3, 1.5, 0, Wall.sheet],
		);
		for (const end of [-1, 1])
			out.put(
				"box",
				[(end * long) / 2 + end * 0.03, 0, z, 0],
				[0.08, 2.1, 2.2, Kind.plain],
				[0.62, 0.65, 0.65],
			);
		out.put(
			"box",
			[0, 1.1, z + 2.92, 0],
			[long * 0.97, 0.12, 0.1, Kind.plain],
			[0.5, 0.53, 0.53],
		);
	}
}
/** A farmer's shed at a crossing: boards or sheet, under a lean roof. */
function toolShed(out: Writer, random: () => number) {
	const look = shade(
		random() < 0.5 ? [0.46, 0.39, 0.33] : [0.5, 0.53, 0.52],
		random,
	);
	const [w, d] = [3.4 + random() * 1.4, 2.6];
	out.put(
		"box",
		[0, 0, 0, 0],
		[w, 2.3, d, Kind.building],
		look,
		seedOf(random),
		[2.3, 4, 0, Wall.blind | Wall.sheet | Wall.free],
	);
	out.put(
		"prism",
		[0, 2.3, 0, 0],
		[w + 0.5, 0.75, d + 0.6, Kind.plain],
		shade([0.44, 0.42, 0.41], random),
		seedOf(random),
		[look[0]!, look[1]!, look[2]!, Wall.sheet],
	);
	out.put(
		"box",
		[w * 0.18, 0, d / 2 + 0.03, 0],
		[1.3, 1.9, 0.06, Kind.plain],
		[0.34, 0.33, 0.31],
	);
}

/** The few farmhouses before a hill's rice terraces, in a row on their yards. */
function farms(out: Writer, land: Land, from: number, to: number) {
	const own = land.terraces(from + (to - from) / 2);
	if (!own) return;
	const random = createRandom(mix(land.seed + 109, Math.round(own.farms)));
	const count = 2 + Math.floor(random() * 3);
	const apart = 25;
	for (let i = 0; i < count; i++) {
		const seed = Math.floor(random() * 1e9);
		const x = own.farms + (i - (count - 1) / 2) * apart + (random() - 0.5) * 3;
		const z = -FARMS.back + (random() - 0.5) * 9;
		if (x >= from && x < to)
			farmhouse(out, { x, z, w: 22, d: 17 }, createRandom(seed));
	}
}

/** Writes all that stands on the fields of [from, to), x counted from `from`. */
export function countryside(out: Writer, land: Land, from: number, to: number) {
	const fields = fieldsOf(land.seed);
	const local = out.turned({ at: [-from, 0, 0], yaw: 0 });
	for (const { at, next, seed } of poles(land, from, to)) {
		const yaw = headingOf(at, next);
		pole(local, at, yaw, createRandom(seed));
		if (
			at[1] > -WIRED &&
			next[1] > -WIRED &&
			next[1] < -POLES[0] &&
			open(land, ...next)
		)
			wires(local, at, next, yaw);
	}
	farms(local, land, from, to);
	const [near, far] = THINGS;
	const inside = ([x, z]: Ground, reach: number) =>
		x >= from &&
		x < to &&
		z <= -near &&
		z > -far &&
		[-1, 0, 1].every((side) => open(land, x + side * reach, z));
	const corners = [from, to].flatMap((x) =>
		[-near, -far].map((z) => fields.plotAt(fields.inward([x, z]))),
	);
	const spread = (i: 0 | 1) => {
		const all = corners.map((corner) => corner[i]);
		return [Math.min(...all) - 1, Math.max(...all) + 1] as const;
	};
	const [columns, rows] = [spread(0), spread(1)];
	for (let row = rows[0]; row <= rows[1]; row++)
		for (let column = columns[0]; column <= columns[1]; column++) {
			const [u0, u1] = [
				fields.columnLine(column, row),
				fields.columnLine(column + 1, row),
			];
			const [v0, v1] = [fields.rowLine(row), fields.rowLine(row + 1)];
			const random = createRandom(mix(mix(land.seed + 107, row), column));
			const kind = fields.chance(column, row);
			if (kind > KINDS[0] && kind < KINDS[1] && random() < 0.34) {
				const at = fields.outward([(u0 + u1) / 2 + 1, (v0 + v1) / 2]);
				const count = Math.min(
					2 + Math.floor(random() * 3),
					Math.floor((v1 - v0 - 2.6) / 6.9),
				);
				if (count > 1 && inside(at, 18))
					filmHouses(
						local.turned({ at: [at[0], 0, at[1]], yaw: -fields.askew }),
						Math.min(30, u1 - u0 - 7),
						count,
						random,
					);
			}
			if (
				fields.roadAlong(row) &&
				fields.roadAcross(column) &&
				random() < 0.6
			) {
				const at = fields.outward([u0 + 6.2, v0 + 4]);
				if (inside(at, 4))
					toolShed(
						local.turned({ at: [at[0], 0, at[1]], yaw: -fields.askew }),
						random,
					);
			}
		}
}
