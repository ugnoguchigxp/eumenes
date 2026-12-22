import { Vector3 } from "three";
import type { Sight } from "../dive";
import { heightAt } from "../ground";
import { Glow, hullWidth, Parts, type Part, type ShapeName } from "../parts";
import {
	between,
	depthBand,
	plant,
	sand,
	settlerFor,
	type Build,
	type Settler,
} from "../sight-kit";
import { Skin, stoneShapeNames, type StoneShape, type TuftForm } from "./kinds";
import { stoneTop } from "./stones";

/**
 * What has taken hold on a sight once it is built, by how deep it lies: a skin of growth drawn
 * on its parts, and on what faces up (decks, blocks, capitals, fallen drums, the heads of ribs
 * and posts) creatures of their own, thickest along the edges so that no outline stays ruled.
 * Nothing that was built is moved or taken away.
 */
export function encrust(build: Build, sight: Sight, next: () => number): void {
	const band = depthBand(sight.floorDepth);
	cover(build.parts, sight, band);
	// The reef lays out its own growth, the living city is tended, and a volcano has its vents.
	if (
		sight.kind === "reef" ||
		sight.kind === "city" ||
		sight.kind === "volcano"
	)
		return;
	settle(build, sight, band, next);
}

/** How thickly each thing is grown over in the bright water, the dusk and the deep. */
const thickness = {
	steel: [0.75, 0.5, 0.35],
	wood: [0.6, 0.45, 0.3],
	stone: [0.92, 0.45, 0.25],
	rock: [0.9, 0.5, 0.3],
} as const;
/** The most on a carved face, whose lines of light must still be made out. */
const CARVED = 0.7;
const skinOf = [Skin.shallow, Skin.sponge, Skin.deep] as const;
const rocks = new Set<ShapeName>([...stoneShapeNames, "mound", "stack"]);
/** Living things themselves: nothing grows a skin over them, and nothing settles on them. */
const living = new Set<ShapeName>([
	"glass",
	"lily",
	"fan",
	"tube",
	"urchin",
	"star",
	"brain",
	"starCoral",
	"knobs",
	"massive",
	"sprigs",
	"thicketA",
	"thicketB",
	"thicketC",
	"thicketFar",
	"table",
	"plates",
	"pillar",
	"barrel",
	"polyp",
	"bamboo",
	"slug",
	"worms",
	"barnacles",
	"mussels",
]);
/** A lamp or a lit window stays clean; carved stone that only glows along its lines does not. */
const lamp = ({ glow, pattern }: Part) => glow > 0 && pattern !== Glow.carvings;
/** A hole or a dark opening, which stays dark. */
const dark = ({ colour }: Part) => Math.max(...colour) < 0.12;

/** How far round a vent its white film spreads. */
const VENT = 10;

function cover(parts: readonly Part[], sight: Sight, band: number) {
	const vents = parts.filter((part) => part.shape === "chimney");
	for (const part of parts) {
		if (part.skin || part.glass || lamp(part)) continue;
		if (living.has(part.shape) || part.shape === "dome") continue;
		if (part.colour === sand || dark(part)) continue;
		const grow = (amount: number, skin: number) => {
			part.crust = amount;
			part.skin = skin;
		};
		if (sight.kind === "city") {
			// Only the stems the halls stand on; the halls are kept clean.
			const m = part.matrix;
			if (
				part.shape === "stick" &&
				m[5]! > 0.9 * Math.hypot(m[4]!, m[5]!, m[6]!)
			)
				grow(0.25, Skin.sponge);
		} else if (sight.kind === "alien") grow(0.12, Skin.deep);
		else if (sight.kind === "volcano") {
			// The new lava is bare: only the vents and what lies about them.
			const [x, z] = [part.matrix[12]!, part.matrix[14]!];
			if (
				vents.some(
					(v) => Math.hypot(v.matrix[12]! - x, v.matrix[14]! - z) < VENT,
				)
			)
				grow(part.shape === "chimney" ? 0.6 : 0.3, Skin.vent);
		} else {
			const kind =
				part.wear > 1
					? "wood"
					: part.wear > 0
						? "steel"
						: rocks.has(part.shape)
							? "rock"
							: "stone";
			const amount = thickness[kind][band]!;
			grow(part.glow > 0 ? Math.min(amount, CARVED) : amount, skinOf[band]!);
		}
	}
}

/** The kinds that are counted as having settled, and how many of them a sight bears at most. */
const settlers = new Set<ShapeName>([
	"barnacles",
	"mussels",
	"polyp",
	"brain",
	"starCoral",
	"knobs",
	"massive",
	"thicketC",
	"barrel",
	"bamboo",
	"tube",
	"fan",
	"glass",
	"lily",
]);
const most = (down: number) => (down < 60 ? 320 : down <= 200 ? 160 : 60);
/** Those that sit close together in beds. */
const gregarious = new Set<Settler>(["barnacles", "mussels", "polyp"]);
const onTips: readonly Settler[] = ["barnacles", "mussels", "polyp"];
/** What stands round the foot of a column or a wall in the bright water. */
const atFeet: readonly Settler[] = [
	"barnacles",
	"mussels",
	"mussels",
	"tube",
	"massive",
	"barrel",
	"fan",
];

/** The most that stand on the silt at the feet of what stands there. */
const FOOTED = 90;

/** A face that looks up, or the head of a post: `u` and `v` run from -0.5 to 0.5 across it. */
type Face = {
	weight: number;
	/** Its sides in metres; a post's head has none to speak of. */
	wide: readonly [number, number];
	/** Metres of the part under it, and how upright its normal is. */
	thick: number;
	up: number;
	tip: boolean;
	at(u: number, v: number): Vector3;
	/** Whether a point is still inside the part the face is of. */
	holds(p: Vector3): boolean;
};

const centred = new Set<ShapeName>([
	"ball",
	"disc",
	"saucer",
	"spindle",
	"ring",
	"knob",
]);

const stones = new Set<ShapeName>(stoneShapeNames);
const isStone = (shape: ShapeName): shape is StoneShape => stones.has(shape);

/** Whether a point lies inside a part's unit shape, as it stands. */
function bounds(part: Part) {
	const m = part.matrix;
	const low = centred.has(part.shape) ? -0.5 : 0;
	const lengths = [0, 4, 8].map((i) => Math.hypot(m[i]!, m[i + 1]!, m[i + 2]!));
	const reach = Math.hypot(...lengths);
	return (p: Vector3) => {
		const [dx, dy, dz] = [p.x - m[12]!, p.y - m[13]!, p.z - m[14]!];
		if (dx * dx + dy * dy + dz * dz > reach * reach) return false;
		// The point in the part's own frame: its axes are square to one another.
		const [a, b, c] = lengths.map(
			(length, i) =>
				(dx * m[i * 4]! + dy * m[i * 4 + 1]! + dz * m[i * 4 + 2]!) /
				(length * length || 1),
		) as [number, number, number];
		if (Math.abs(a) >= 0.49 || Math.abs(c) >= 0.49 || b <= low) return false;
		return b < (isStone(part.shape) ? stoneTop(part.shape, a, c) : low + 1);
	};
}

/** The face of a part that looks most nearly up, if any does. */
function faceOf(part: Part): Face | undefined {
	const m = part.matrix;
	const x = new Vector3(m[0], m[1], m[2]);
	const y = new Vector3(m[4], m[5], m[6]);
	const z = new Vector3(m[8], m[9], m[10]);
	const foot = new Vector3(m[12], m[13], m[14]);
	const [sx, sy, sz] = [x.length(), y.length(), z.length()];
	const [ux, uy, uz] = [x.y / sx, y.y / sy, z.y / sz];
	const local = (a: number, b: number, c: number) =>
		foot
			.clone()
			.addScaledVector(x, a)
			.addScaledVector(y, b)
			.addScaledVector(z, c);
	const face = (
		wide: readonly [number, number],
		thick: number,
		up: number,
		at: Face["at"],
	): Face | undefined =>
		Math.max(...wide) >= 1.5 && Math.min(...wide) >= 0.25
			? {
					// By its side rather than its area: the many small tops get their share
					// beside a broad roof or deck.
					weight: Math.sqrt(wide[0] * wide[1]),
					wide,
					thick,
					up,
					at,
					holds: bounds(part),
					tip: false,
				}
			: undefined;
	const level = Math.abs(uy) >= 0.8;
	const { shape } = part;
	if (isStone(shape)) {
		// The broken top of a fallen stone, read off what is drawn.
		if (uy < 0.8) return undefined;
		return face([sx * 0.7, sz * 0.7], sy, uy, (u, v) =>
			local(u * 0.7, stoneTop(shape, u * 0.7, v * 0.7), v * 0.7),
		);
	}
	if (shape === "box") {
		if (level)
			return face([sx, sz], sy, Math.abs(uy), (u, v) =>
				local(u, uy > 0 ? 1 : 0, v),
			);
		if (Math.abs(ux) >= 0.8)
			return face([sy, sz], sx, Math.abs(ux), (u, v) =>
				local(ux > 0 ? 0.5 : -0.5, u + 0.5, v),
			);
		if (Math.abs(uz) >= 0.8)
			return face([sx, sy], sz, Math.abs(uz), (u, v) =>
				local(u, v + 0.5, uz > 0 ? 0.5 : -0.5),
			);
		return undefined;
	}
	if (shape === "cylinder" || shape === "stick" || shape === "fluted") {
		if (!level) {
			// Lying: along its upper side.
			if (Math.abs(uy) > 0.45) return undefined;
			const axis = y.clone().divideScalar(sy);
			const up = new Vector3(0, 1, 0).addScaledVector(axis, -uy).normalize();
			const across = new Vector3().crossVectors(axis, up);
			const r = Math.min(sx, sz) * (shape === "fluted" ? 0.45 : 0.5);
			return face([sy, r * 1.4], r * 2, up.y, (u, v) => {
				const off = v * r * 1.4;
				return local(0, u + 0.5, 0)
					.addScaledVector(across, off)
					.addScaledVector(up, Math.sqrt(r * r - off * off));
			});
		}
		// A thin upright rod: only its head takes anything.
		const head = () => local(0, uy > 0 ? 1 : 0, 0);
		if (Math.max(sx, sz) <= 0.8)
			return Math.abs(uy) >= 0.9 && sy >= 0.8 && sx >= 0.08
				? {
						weight: 0.7,
						wide: [sx, sz],
						thick: sy,
						up: Math.abs(uy),
						tip: true,
						at: head,
						holds: bounds(part),
					}
				: undefined;
	}
	if (
		level &&
		(shape === "cylinder" || shape === "fluted" || shape === "capital")
	) {
		const top = shape === "capital" ? 0.46 : 1;
		const r = shape === "fluted" ? 0.4 : 0.47;
		return face([sx * r * 2, sz * r * 2], sy * top, Math.abs(uy), (u, v) => {
			// The square of the face drawn in to its round.
			const k = Math.max(Math.abs(u), Math.abs(v)) / (Math.hypot(u, v) || 1);
			return local(u * k * r * 2, uy > 0 ? top : 0, v * k * r * 2);
		});
	}
	if (
		uy >= 0.8 &&
		(shape === "hull" || shape === "hullAft" || shape === "hullFore")
	)
		return face([sx * 0.9, sz * 0.7], sy, uy, (u, v) => {
			const along = u * 0.9 + 0.5;
			const t =
				shape === "hull"
					? along
					: shape === "hullAft"
						? along / 2
						: 0.5 + along / 2;
			return local(u * 0.9, 1, v * 1.8 * hullWidth(t));
		});
	if (uy >= 0.8 && shape === "ball")
		return face([sx * 0.6, sz * 0.6], sy / 2, uy, (u, v) =>
			local(
				u * 0.6,
				Math.sqrt(Math.max(0, 0.25 - 0.36 * (u * u + v * v))),
				v * 0.6,
			),
		);
	return undefined;
}

/** Whether a point lies inside some part: nothing grows where another thing covers the place. */
function insides(parts: readonly Part[]) {
	const solids = parts
		.filter((p) => !p.glass && p.sway === 0 && !living.has(p.shape))
		.map(bounds);
	return (p: Vector3) => solids.some((inside) => inside(p));
}

/** Creatures and soft growth of their own on the faces that look up. */
function settle(build: Build, sight: Sight, band: number, next: () => number) {
	const floor = (p: Vector3) =>
		sight.ground.base + heightAt(sight.ground, p.x, p.z);
	// Toward the side the boat goes by, where what grows is seen best.
	const toward = -sight.side;
	const [wx, wz] = [-sight.axis[1] * toward, sight.axis[0] * toward];
	const faces: Face[] = [];
	for (const part of build.parts) {
		if (part.glass || lamp(part) || part.sway !== 0) continue;
		if (living.has(part.shape) || dark(part)) continue;
		const face = faceOf(part);
		if (!face) continue;
		const middle = face.at(0, 0);
		const high = middle.y - floor(middle);
		const out =
			(middle.x - sight.centre[0]) * wx + (middle.z - sight.centre[1]) * wz;
		// Little on the paving underfoot; most on what stands up out of the silt, and more the
		// nearer it lies to the way the boat takes.
		const near = Math.max(0, 1 - Math.abs(sight.distance - out) / 30);
		face.weight *=
			(high < 0.6 ? 0.05 : 1 + Math.min(high, 6) / 4) *
			(1 + (band === 0 ? 4 : 2) * near);
		faces.push(face);
	}
	let whole = 0;
	const upTo = faces.map((face) => (whole += face.weight));
	if (!whole) return;
	const pickFace = () => {
		const roll = next() * whole;
		let [low, high] = [0, faces.length - 1];
		while (low < high) {
			const mid = (low + high) >> 1;
			if (upTo[mid]! < roll) low = mid + 1;
			else high = mid;
		}
		return faces[low]!;
	};
	const covered = insides(build.parts);
	const over = [new Vector3(0, 0.25, 0), new Vector3(0, 0.45, 0)];
	/** A place on a face: clear of the floor and of anything lying over it. */
	const place = (face: Face, u: number, v: number) => {
		const p = face.at(u, v);
		if (p.y < floor(p) + 0.1) return undefined;
		return over.some((up) => covered(p.clone().add(up))) ? undefined : p;
	};
	/** Mostly along the rim of a face, sometimes anywhere on it. */
	const spot = () => {
		const inner = () => (next() - 0.5) * 0.9;
		if (next() > 0.75) return [inner(), inner()] as const;
		const rim = (next() < 0.5 ? -1 : 1) * between(next, 0.4, 0.48);
		return next() < 0.5 ? ([rim, inner()] as const) : ([inner(), rim] as const);
	};

	if (band === 0) footing(build, sight, floor, next);
	const present = build.parts.filter((p) => settlers.has(p.shape)).length;
	const budget = most(sight.floorDepth) - present;
	const out = new Parts();
	const taken: Vector3[] = [];
	const settleAt = (face: Face, u: number, v: number, kind: Settler) => {
		const p = place(face, u, v);
		if (!p || taken.some((o) => o.distanceToSquared(p) < 0.05)) return;
		const scale = face.tip
			? 0.55
			: sight.kind === "warship"
				? 1.4
				: band === 0
					? 1.25
					: 1;
		// Sunk so that no edge of its foot stands clear of a tilted face, yet not through it.
		const tilt = Math.sqrt(1 - Math.min(1, face.up) ** 2) / face.up;
		const sink = Math.min(0.04 + tilt * 0.25 * scale, face.thick - 0.17);
		// Its foot must still be in the part, under a face that may slant away beneath it.
		if (sink < 0 || !face.holds(new Vector3(p.x, p.y - sink - 0.15, p.z)))
			return;
		taken.push(p);
		plant(out, kind, [p.x, p.y - sink, p.z], scale, band, next);
	};
	for (let tries = 0; tries < budget * 6 && out.list.length < budget; tries++) {
		const face = pickFace();
		if (face.tip) {
			settleAt(face, 0, 0, onTips[Math.floor(next() * onTips.length)]!);
			continue;
		}
		const kind = settlerFor(band, next);
		const [u, v] = spot();
		settleAt(face, u, v, kind);
		if (!gregarious.has(kind)) continue;
		// Others close beside it.
		for (let k = Math.floor(next() * (band === 0 ? 6 : 4)); k > 0; k--) {
			if (out.list.length >= budget) break;
			const beside = (at: number, size: number) =>
				Math.max(-0.48, Math.min(0.48, at + (next() - 0.5) * (1.2 / size)));
			settleAt(face, beside(u, face.wide[0]), beside(v, face.wide[1]), kind);
		}
	}
	build.parts.push(...out.list);

	// Turf, weed and whips along the edges, where there is light or a current to feed them.
	const soft: readonly (readonly [TuftForm, number, number, number])[] =
		band === 0
			? [
					["turf", 260, 0.12, 0.3],
					["ribbon", 50, 0.4, 1.2],
				]
			: band === 1
				? [["whips", 50, 0.5, 1.2]]
				: [];
	for (const [form, count, small, large] of soft)
		for (let i = 0; i < count; i++) {
			const face = pickFace();
			const [u, v] = spot();
			const p = face.tip ? place(face, 0, 0) : place(face, u, v);
			if (!p) continue;
			build.tufts.push({
				form,
				at: [p.x, p.y - 0.04, p.z],
				size: between(next, small, large) * (face.tip ? 0.6 : 1),
				yaw: next() * 6.3,
				look: Math.floor(next() * 4),
				tint: Math.floor(next() * 2),
			});
		}
}

/**
 * Round the feet of what stands on the floor in the bright water, the nearer the way first:
 * creatures on the silt against the stone, turf and weed between them.
 */
function footing(
	build: Build,
	sight: Sight,
	floor: (p: Vector3) => number,
	next: () => number,
) {
	const toward = -sight.side;
	const [wx, wz] = [-sight.axis[1] * toward, sight.axis[0] * toward];
	/** Metres a place lies toward the boat's side of the sight. */
	const out = (m: ArrayLike<number>) =>
		(m[12]! - sight.centre[0]) * wx + (m[14]! - sight.centre[1]) * wz;
	const standing = build.parts
		.filter((part) => {
			if (part.glass || lamp(part) || part.sway !== 0) return false;
			if (living.has(part.shape) || dark(part) || part.colour === sand)
				return false;
			const m = part.matrix;
			// Upright, its foot at the silt and well out of it.
			const tall = Math.hypot(m[4]!, m[5]!, m[6]!);
			if (m[5]! < 0.9 * tall) return false;
			const low = m[13]! - (centred.has(part.shape) ? tall / 2 : 0);
			const ground = floor(new Vector3(m[12], m[13], m[14]));
			return Math.abs(low - ground) < 0.8 && low + tall > ground + 0.6;
		})
		.sort((a, b) => out(b.matrix) - out(a.matrix));
	const covered = insides(build.parts);
	const growth = new Parts();
	/** A place on the silt just outside one side of a part. */
	const beside = ({ matrix: m, shape }: Part) => {
		const [sx, sz] = [
			Math.hypot(m[0]!, m[1]!, m[2]!),
			Math.hypot(m[8]!, m[9]!, m[10]!),
		];
		const round = shape !== "box";
		const a = next() * Math.PI * 2;
		const along = next() - 0.5;
		const side = next() < 0.5 ? -1 : 1;
		const gap = 0.15 + next() * 0.35;
		const [u, v] = round
			? [Math.cos(a) * (0.5 + gap / sx), Math.sin(a) * (0.5 + gap / sz)]
			: next() < sx / (sx + sz)
				? [along, side * (0.5 + gap / sz)]
				: [side * (0.5 + gap / sx), along];
		const p = new Vector3(
			m[12]! + m[0]! * u + m[8]! * v,
			0,
			m[14]! + m[2]! * u + m[10]! * v,
		);
		p.y = floor(p);
		return covered(p.clone().setY(p.y + 0.15)) ? undefined : p;
	};
	const nearest = standing.slice(0, 60);
	for (let i = 0; i < nearest.length * 6; i++) {
		const p = beside(nearest[i % nearest.length]!);
		if (!p) continue;
		if (i % 3 === 0 && growth.list.length < FOOTED) {
			const kind = atFeet[Math.floor(next() * atFeet.length)]!;
			plant(growth, kind, [p.x, p.y - 0.06, p.z], 1.1, 0, next);
		} else {
			const weed = next() < 0.25;
			build.tufts.push({
				form: weed ? "ribbon" : "turf",
				at: [p.x, p.y - 0.04, p.z],
				size: weed ? between(next, 0.35, 0.9) : between(next, 0.15, 0.35),
				yaw: next() * 6.3,
				look: Math.floor(next() * 4),
				tint: Math.floor(next() * 2),
			});
		}
	}
	build.parts.push(...growth.list);
}
