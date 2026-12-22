import { noise2, random } from "../noise";
import { cross, Mesh, ROUND, unit, type Shade, type V3 } from "./forms-mesh";

/**
 * The animals that sit on rock and ooze: an anemone, a deep-sea cucumber, tube worms, barnacles,
 * mussels, and the chimneys of the vents that such animals crowd round.
 */

/** An anemone: a squat column and a crown of curling tentacles, each its own way. */
export function polyp() {
	const mesh = new Mesh();
	const next = random(613);
	const column = (
		[
			[0.31, 0, -0.3],
			[0.23, 0.08, -0.12],
			[0.23, 0.22, -0.05],
			[0.29, 0.3, -0.2],
		] as const
	).map(([r, y, shade]) =>
		mesh.ring([0, y, 0], 12, (k) => [r * (k % 2 ? 0.9 : 1.08), 0], 0, shade),
	);
	for (let i = 1; i < column.length; i++) mesh.band(column[i - 1]!, column[i]!);
	mesh.fan(column.at(-1)!, mesh.point(0, 0.28, 0, -0.45));
	const count = 22;
	for (let k = 0; k < count; k++) {
		const a = (k / count) * Math.PI * 2 + (next() - 0.5) * 0.2;
		const inner = k % 2 === 0;
		const long = 0.3 + 0.16 * next();
		const from = inner ? 0.15 : 0.25;
		const rise = inner ? 1.1 : 0.42;
		const curl = (next() - 0.5) * 1.5;
		const mid = 0.3 + Math.sin(rise) * long * 0.8;
		// The inner ones reach up, the outer ones arch out and dip at their tips.
		const end = inner ? mid + long * 0.32 : mid - long * (0.02 + 0.2 * next());
		const far = from + Math.cos(rise) * long + 0.08;
		const bend = from + Math.cos(rise) * long * 0.66;
		// A curve from the disc through its bend to its tip.
		const at = (t: number): V3 => {
			const u = 1 - t;
			const out = u * u * from + 2 * u * t * bend + t * t * far;
			const turn = a + curl * (0.3 * u * t + 0.62 * t * t);
			return [
				Math.cos(turn) * out,
				u * u * 0.29 + 2 * u * t * mid + t * t * end,
				Math.sin(turn) * out,
			];
		};
		mesh.rod(
			[at(0), at(0.34), at(0.67), at(1)],
			[0.056, 0.047, 0.038, 0.03],
			3,
			1.1,
			[-0.38, -0.12, 0.08, 0.32, 0.4],
		);
	}
	return mesh.geometry({ crease: ROUND });
}

/**
 * A sea cucumber of the deep ooze (a sea pig): a swollen translucent body along x, on stumpy feet,
 * with two soft horns on its back.
 */
export function slug() {
	const mesh = new Mesh();
	const around = 8;
	// Along it: place, half its width and half its height, and how high its middle lies.
	const body: [x: number, wide: number, high: number, mid: number][] = [
		[-0.41, 0.1, 0.075, 0.13],
		[-0.25, 0.165, 0.118, 0.17],
		[-0.02, 0.178, 0.128, 0.18],
		[0.22, 0.162, 0.115, 0.185],
		[0.4, 0.11, 0.085, 0.165],
	];
	const loops = body.map(([x, wide, high, mid]) =>
		Array.from({ length: around }, (_, k) => {
			const a = (k / around) * Math.PI * 2;
			return mesh.point(
				x,
				mid + Math.sin(a) * high,
				Math.cos(a) * wide,
				// Pale along the back, shaded under the belly.
				Math.sin(a) > 0 ? 0.18 * Math.sin(a) : 0.3 * Math.sin(a),
			);
		}),
	);
	for (let i = 1; i < loops.length; i++) mesh.band(loops[i - 1]!, loops[i]!);
	mesh.fan(loops[0]!, mesh.point(-0.5, 0.11, 0, -0.2));
	mesh.fan(loops.at(-1)!, mesh.point(0.5, 0.12, 0, -0.1));
	// Eight stumps of feet.
	for (const x of [-0.31, -0.1, 0.12, 0.32])
		for (const side of [-1, 1])
			mesh.rod(
				[
					[x, 0.12, side * 0.09],
					[x + 0.02, 0.02, side * 0.175],
				],
				[0.048, 0.03],
				3,
				0.7,
				[-0.3, -0.05, 0],
			);
	for (const side of [-1, 1])
		mesh.rod(
			[
				[0.14, 0.26, side * 0.07],
				[0.2, 0.36, side * 0.115],
				[0.27, 0.41, side * 0.12],
			],
			[0.038, 0.026, 0.015],
			3,
			2,
			[0, 0.15, 0.3, 0.38],
		);
	return mesh.geometry({ crease: ROUND });
}

/**
 * Tube worms: nine pale tubes crowded from one foot, each leaning its own way, a long red plume
 * swelling out of its mouth. The part's own colour is the tubes'; the plumes' corners turn it red.
 */
export function worms() {
	const mesh = new Mesh();
	const next = random(811);
	// The plume from the mouth outward: how red, over a pale part.
	const root: Shade = [-0.22, -0.8, -0.82];
	const belly: Shade = [0, -0.7, -0.72];
	const tip: Shade = [0.16, -0.58, -0.6];
	for (let k = 0; k < 9; k++) {
		const r = 0.3 * Math.sqrt((k + 0.3) / 9);
		const yaw = k * 2.39996;
		const foot: V3 = [Math.cos(yaw) * r * 0.6, 0, Math.sin(yaw) * r * 0.6];
		const mouth: V3 = [
			Math.cos(yaw) * r * 1.5 + (next() - 0.5) * 0.18,
			0.64 + 0.22 * next() - r * 0.45,
			Math.sin(yaw) * r * 1.5 + (next() - 0.5) * 0.18,
		];
		// Bent: it leaves the foot leaning and straightens up.
		const waist: V3 = [
			foot[0] + (mouth[0] - foot[0]) * 0.68,
			mouth[1] * 0.46,
			foot[2] + (mouth[2] - foot[2]) * 0.68,
		];
		// Open at its mouth, which the plume fills.
		const tube = (
			[
				[foot, 0.04, -0.45],
				[waist, 0.044, -0.16],
				[mouth, 0.052, 0.12],
			] as const
		).map(([at, wide, shade]) => mesh.ring(at, 3, () => [wide, 0], yaw, shade));
		mesh.band(tube[0]!, tube[1]!);
		mesh.band(tube[1]!, tube[2]!);
		const way = unit([
			mouth[0] - foot[0],
			mouth[1] - foot[1] + 0.4,
			mouth[2] - foot[2],
		]);
		const side = unit(cross(way, [0, 0, 1]));
		const long = 0.3 + 0.1 * next();
		const up = (t: number, lean = 0): V3 => [
			mouth[0] + way[0] * long * t + side[0] * lean,
			mouth[1] + way[1] * long * t + side[1] * lean,
			mouth[2] + way[2] * long * t + side[2] * lean,
		];
		const low = mesh.ring(up(0.28), 5, () => [0.078, 0], yaw, belly);
		const high = mesh.ring(
			up(0.72, 0.02),
			5,
			() => [0.064, 0],
			yaw + 0.6,
			belly,
		);
		mesh.fan(low, mesh.point(...up(-0.04), root));
		mesh.band(low, high);
		mesh.fan(high, mesh.point(...up(1, 0.04), tip));
	}
	return mesh.geometry({ crease: ROUND });
}

/** Acorn barnacles: nine cones of plates crowded together, each with its thick lip and dark mouth. */
export function barnacles() {
	const mesh = new Mesh();
	const next = random(227);
	const places: [x: number, z: number, r: number][] = [
		[0, 0.02, 0.21],
		[-0.3, 0.12, 0.17],
		[-0.1, -0.29, 0.18],
		[0.31, -0.06, 0.16],
		[0.1, 0.31, 0.13],
		[0.23, -0.28, 0.11],
		[-0.33, -0.15, 0.11],
		[0.29, 0.21, 0.11],
		[-0.17, 0.35, 0.1],
	];
	for (const [x, z, r] of places) {
		const high = r * (0.9 + 0.35 * next());
		const lean = [(next() - 0.5) * r * 0.5, (next() - 0.5) * r * 0.5] as const;
		const turn = next() * 6;
		const spread = Array.from({ length: 7 }, () => 1.1 + 0.25 * next());
		// Its plates show as ribs, every other corner standing out at the foot.
		const foot = mesh.ring(
			[x, 0, z],
			7,
			(k) => [r * spread[k]!, 0],
			turn,
			(k) => (k % 2 ? -0.34 : -0.16),
		);
		// The plates' points stand a little up round the mouth.
		const rim = (wide: number, sink: number, shade: number) =>
			mesh.ring(
				[x + lean[0], high - sink, z + lean[1]],
				7,
				(k) => [r * wide, (k % 2 ? -0.07 : 0.08) * r],
				turn,
				shade,
			);
		const outer = rim(0.66, 0, 0.24);
		mesh.band(foot, outer);
		mesh.band(outer, rim(0.42, 0.02 * r, -0.06));
		// A deep hole, dark at once, the plates that close it far down.
		mesh.fan(
			rim(0.42, 0.02 * r, -0.66),
			mesh.point(x + lean[0], high * 0.2, z + lean[1], -0.86),
		);
	}
	return mesh.geometry({ crease: 0.75 });
}

/** A mussel's outline, foot to far end: how far along, how far to the side, for a length of 1. */
const SHELL = [
	[0, 0],
	[0.36, 0.17],
	[0.7, 0.29],
	[0.92, 0.23],
	[1, 0.03],
	[0.9, -0.17],
	[0.64, -0.21],
	[0.32, -0.12],
] as const;
/** Half a shell's faces: the outline's corners, then the two (8, 9) along its swelling back. */
const VALVE = [
	[0, 1, 8],
	[1, 2, 8],
	[2, 9, 8],
	[2, 3, 9],
	[3, 4, 9],
	[4, 5, 9],
	[5, 6, 9],
	[6, 8, 9],
	[6, 7, 8],
	[7, 0, 8],
] as const;

/**
 * A clump of mussels: eighteen closed pairs of shells standing on their pointed ends, pale at
 * their edges, pressed against one another and leaning outward, each turned its own way.
 */
export function mussels() {
	const mesh = new Mesh();
	const next = random(1009);
	for (let k = 0; k < 18; k++) {
		// One in the middle, six about it, eleven round the outside.
		const ring = k === 0 ? 0 : k < 7 ? 1 : 2;
		const yaw =
			k * ((Math.PI * 2) / (ring === 2 ? 11 : 6)) + (next() - 0.5) * 0.4;
		const out = [0, 0.09, 0.19][ring]!;
		const lean = [0.1, 0.35, 0.72][ring]! + (next() - 0.5) * 0.35;
		const root: V3 = [
			Math.cos(yaw) * out * 0.7,
			ring === 2 ? 0.02 : 0.04,
			Math.sin(yaw) * out * 0.7,
		];
		const along: V3 = [
			Math.cos(yaw) * Math.sin(lean),
			Math.cos(lean),
			Math.sin(yaw) * Math.sin(lean),
		];
		// Its flat faces turned any way about its length.
		const side = unit(cross(along, [Math.sin(yaw), 0.2, -Math.cos(yaw)]));
		const flat = cross(side, along);
		const roll = (next() - 0.5) * 2.6;
		const wide: V3 = [
			side[0] * Math.cos(roll) + flat[0] * Math.sin(roll),
			side[1] * Math.cos(roll) + flat[1] * Math.sin(roll),
			side[2] * Math.cos(roll) + flat[2] * Math.sin(roll),
		];
		const thick = cross(wide, along);
		const long = 0.44 + 0.14 * next() + (ring ? 0 : 0.1);
		const at = (t: number, w: number, h: number, shade: number) =>
			mesh.point(
				root[0] + (along[0] * t + wide[0] * w + thick[0] * h) * long,
				Math.max(
					0,
					root[1] + (along[1] * t + wide[1] * w + thick[1] * h) * long,
				),
				root[2] + (along[2] * t + wide[2] * w + thick[2] * h) * long,
				shade,
			);
		// The seam where the two shells meet, pale toward the far end.
		const seam = SHELL.map(([t, w]) => at(t, w, 0, -0.65 + 1.05 * t));
		for (const half of [1, -1]) {
			const all = [
				...seam,
				at(0.4, 0.02, half * 0.16, -0.55),
				at(0.73, 0.04, half * 0.17, -0.4),
			];
			for (const [a, b, c] of VALVE)
				if (half > 0) mesh.face(all[a]!, all[b]!, all[c]!);
				else mesh.face(all[a]!, all[c]!, all[b]!);
		}
	}
	return mesh.geometry({ crease: 1.5 });
}

/**
 * A vent's chimney: a crooked spire of sinter, knobbed all over, with shelves standing out to one
 * side and another, banded dark and ochre, narrowing to an open throat.
 */
export function chimney() {
	const mesh = new Mesh();
	// Height and radius up it, for a width of about one; `shelf` is how far a ledge stands out,
	// its sign telling to which side. The last two rows go down into the throat.
	const profile: [y: number, r: number, shelf: number][] = [
		[0, 0.5, 0],
		[0.09, 0.42, 0],
		[0.2, 0.34, 0],
		[0.36, 0.31, 0],
		[0.52, 0.3, 0],
		[0.66, 0.28, 0],
		[0.71, 0.3, 0.36],
		[0.79, 0.29, 0.3],
		[0.88, 0.26, 0.1],
		[1.06, 0.245, 0],
		[1.24, 0.25, 0],
		[1.42, 0.22, 0],
		[1.55, 0.2, 0],
		[1.59, 0.22, -0.3],
		[1.72, 0.19, -0.14],
		[1.9, 0.165, 0],
		[2.12, 0.17, 0],
		[2.34, 0.14, 0],
		[2.6, 0.135, 0],
		[2.55, 0.075, 0],
		[2.34, 0.05, 0],
	];
	const around = 22;
	const loops = profile.map(([y, r, shelf], i) => {
		const throat = i >= profile.length - 2;
		// A shelf's underside is the row below where it first stands out.
		const under = profile[i + 1]?.[2] && !shelf;
		const centre: V3 = [
			0.13 * Math.sin(y * 2.1),
			y * 1.3,
			0.09 * Math.sin(y * 3.3 + 1),
		];
		const out = (a: number) =>
			Math.max(0, Math.cos(a - (shelf > 0 ? 0.7 : 3.7))) ** 2;
		return mesh.ring(
			centre,
			around,
			(k, a) => {
				const knob = noise2(k * 0.55 + 0.3, y * 5, 41) - 0.5;
				const lumpy = throat ? 1 : 1 + knob * 0.6;
				return [
					r * lumpy + Math.abs(shelf) * out(a),
					(noise2(k * 0.8, y * 4, 43) - 0.5) * (i ? 0.11 : 0),
				];
			},
			0,
			(k): Shade => {
				if (throat) return -0.75;
				if (under) return -0.45;
				const band = noise2(y * 4.5, k * 0.16, 47);
				if (band > 0.56) return [0.34, 0.08, -0.3];
				return (noise2(k * 0.7, y * 7, 49) - 0.62) * 0.7 - (i ? 0 : 0.2);
			},
		);
	});
	for (let i = 1; i < loops.length; i++) mesh.band(loops[i - 1]!, loops[i]!);
	return mesh.geometry();
}
