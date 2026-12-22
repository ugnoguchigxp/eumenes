import { noise2, random } from "../noise";
import { Mesh, ROUND, unit, type V3 } from "./forms-mesh";
import { ringFaces } from "./outcrop";

/**
 * The corals and sponges that are one solid body or sheet: the massive boulder, the table, the
 * whorled plates, the pillars and the barrel sponge. Their skins are drawn by the shader; here only
 * the outline, which is never a plain ball, disc or cylinder.
 */

/** A boulder coral: rounded heads grown into one another, a dome sitting broad on the rock. */
export function massive() {
	const mesh = new Mesh();
	const next = random(2203);
	// The heads, as balls about a point at the foot.
	const heads = Array.from({ length: 9 }, (_, k) => {
		const yaw = k * 2.39996 + next() * 0.4;
		const up = k ? 0.2 + (k / 9) * 0.85 + next() * 0.15 : 1.5;
		const out = 0.24 + 0.06 * next();
		return {
			at: [
				Math.cos(yaw) * Math.cos(up) * out,
				Math.sin(up) * out,
				Math.sin(yaw) * Math.cos(up) * out,
			] as V3,
			r: 0.18 + 0.07 * next(),
		};
	});
	/**
	 * How far from that point the surface lies, the way `d` (the furthest of the heads), and how
	 * deep in the crease between two it is, 0 to 1.
	 */
	const reach = (d: V3) => {
		let far = 0.37;
		let second = 0;
		for (const head of heads) {
			const near = d[0] * head.at[0] + d[1] * head.at[1] + d[2] * head.at[2];
			const off = head.at[0] ** 2 + head.at[1] ** 2 + head.at[2] ** 2;
			const under = near * near - off + head.r * head.r;
			const to = under > 0 ? near + Math.sqrt(under) : 0;
			if (to > far) {
				second = far;
				far = to;
			} else second = Math.max(second, to);
		}
		return { far, crease: Math.max(0, 1 - (far - second) / 0.07) };
	};
	// Rows from the crown down to the rock, each four points more round than the one above.
	const rows = 12;
	for (let i = 0; i <= rows; i++) {
		const up = (1 - i / rows) * (Math.PI / 2);
		for (let k = 0; k < Math.max(1, 4 * i); k++) {
			const a = (k / Math.max(1, 4 * i)) * Math.PI * 2;
			const d: V3 = [
				Math.cos(a) * Math.cos(up),
				Math.sin(up),
				Math.sin(a) * Math.cos(up),
			];
			const { far, crease } = reach(d);
			const r = far * (0.99 + next() * 0.02) * (i < rows ? 1 : 1.06);
			// Dark in the creases and where it meets the rock, paler over the crowns.
			mesh.point(
				d[0] * r,
				d[1] * r,
				d[2] * r,
				-0.45 * crease -
					0.3 * Math.max(0, 1 - up / 0.45) +
					Math.max(0, far - 0.42) * 1.1,
			);
		}
	}
	discOf(mesh, ringFaces(rows, 4));
	return mesh.geometry({ crease: 1.6 });
}

/** Lays the faces of a disc over the first points of a mesh, made ring by ring. */
function discOf(mesh: Mesh, faces: readonly number[]) {
	for (let f = 0; f < faces.length; f += 3)
		mesh.face(faces[f]!, faces[f + 1]!, faces[f + 2]!);
}

/**
 * A table coral: a short thick stalk and a thin wide dish, its rim ragged and broken out in places,
 * its face crowded with short upright twigs.
 */
export function table() {
	const mesh = new Mesh();
	const next = random(3301);
	const rows = 7;
	const around = rows * 6;
	const rim = Array.from({ length: around }, (_, k) => {
		const broken = k === 9 || k === 28 ? 0.72 : k === 10 ? 0.86 : 1;
		return 0.49 * broken * (0.87 + 0.13 * next() + (k % 2) * 0.05);
	});
	const sag = (k: number) => 0.035 * (noise2(k * 0.34, 0.5, 8) - 0.5);
	/** The place on the rim the way `a`. */
	const spoke = (a: number) =>
		(Math.round((a / (Math.PI * 2)) * around) + around) % around;
	// The face: one point in three of the disc stands up as a twig's tip among six low ones.
	const corners = [
		[1, 0],
		[0, 1],
		[-1, 1],
		[-1, 0],
		[0, -1],
		[1, -1],
	] as const;
	/** Which of the lattice's three kinds the k-th point of ring i is. */
	const kind = (i: number, k: number) => {
		const sector = i ? Math.floor(k / i) : 0;
		const [q, r] = corners[sector]!;
		const [q2, r2] = corners[(sector + 1) % 6]!;
		const step = k - sector * i;
		return (((i * (q - r) + step * (q2 - r2 - q + r)) % 3) + 3) % 3;
	};
	for (let i = 0; i <= rows; i++)
		for (let k = 0; k < Math.max(1, 6 * i); k++) {
			const loose = i > 0 && i < rows;
			const up = loose && kind(i, k) === 0;
			const a =
				((k + (loose ? (next() - 0.5) * 0.4 : 0)) / Math.max(1, 6 * i)) *
				Math.PI *
				2;
			const share = (i + (loose ? (next() - 0.5) * 0.3 : 0)) / rows;
			const r = rim[spoke(a)]! * share;
			mesh.point(
				Math.cos(a) * r,
				0.34 +
					0.028 * share +
					sag(spoke(a)) * share +
					(up ? 0.018 + 0.014 * next() : 0),
				Math.sin(a) * r,
				i === rows ? 0.2 : up ? 0.36 : -0.3,
			);
		}
	discOf(mesh, ringFaces(rows, 6));
	const first = 1 + 3 * rows * (rows - 1);
	const edge = Array.from({ length: around }, (_, k) => first + k);
	const lip = mesh.ring(
		[0, 0, 0],
		around,
		(k) => [rim[k]! * 0.975, 0.344 + sag(k)],
		0,
		0.02,
	);
	const under = mesh.ring([0, 0, 0], around, () => [0.11, 0.275], 0, -0.52);
	mesh.band(lip, edge);
	mesh.band(under, lip);
	// The stalk, off the middle, spreading where it takes hold and where it takes the dish.
	const foot = mesh.ring(
		[0.03, 0, -0.02],
		8,
		() => [0.13 + 0.05 * next(), 0],
		0,
		-0.3,
	);
	const waist = mesh.ring([0.02, 0.13, -0.01], 8, () => [0.07, 0], 0, -0.3);
	const top = mesh.ring([0, 0.3, 0], 8, () => [0.14, 0], 0, -0.5);
	mesh.band(foot, waist);
	mesh.band(waist, top);
	return mesh.geometry();
}

/**
 * Plate coral: thick-rimmed shelves of stone with ruffled edges, cupped and wound aslant about one
 * foot, each lapping over the one below.
 */
export function plates() {
	const mesh = new Mesh();
	const next = random(419);
	const across = 10;
	// Where each springs from, how far it reaches, and how steeply it cups.
	const shelves: [base: number, reach: number, rise: number][] = [
		[0, 0.5, 0.13],
		[0.05, 0.47, 0.19],
		[0.1, 0.42, 0.25],
		[0.15, 0.35, 0.31],
		[0.2, 0.25, 0.34],
		[0.02, 0.43, 0.16],
	];
	shelves.forEach(([base, reach, rise], shelf) => {
		const yaw = shelf * 2.39996 + next() * 0.4;
		const span = 2.5 + next() * 0.7;
		const phase = next() * 6;
		/** A point `t` of the way out, `k` across; `drop` below the upper face. */
		const at = (t: number, k: number, drop: number, shade: number) => {
			const s = k / across - 0.5;
			const a = yaw + s * span * (0.35 + 0.65 * t);
			// Scalloped, its ends drawn in round.
			const r =
				0.03 +
				reach *
					t *
					(1 - 0.5 * (2 * s) ** 4) *
					(1 + 0.12 * Math.sin(k * 1.9 + phase) * t);
			// Aslant, and ruffled toward the rim.
			const y =
				base +
				rise * t ** 1.6 +
				0.12 * s * t +
				0.055 * Math.sin(k * 1.5 + phase * 2) * t ** 2;
			return mesh.point(
				Math.cos(a) * r + Math.cos(yaw) * 0.04,
				y - drop,
				Math.sin(a) * r + Math.sin(yaw) * 0.04,
				shade,
			);
		};
		const row = (t: number, drop: number, shade: number) =>
			Array.from({ length: across + 1 }, (_, k) => at(t, k, drop, shade));
		const rows = [
			row(0, 0, -0.55),
			row(0.66, 0, -0.14),
			// The rim: rolled up a little, as thick as a finger.
			row(1, -0.022, 0.4),
			row(1.01, 0.03, 0.2),
			// The shaded underside.
			row(0.6, 0.065, -0.45),
			row(0, 0.06, -0.55),
		];
		for (let i = 1; i < rows.length; i++)
			for (let k = 0; k < across; k++) {
				const [a, b] = [rows[i - 1]!, rows[i]!];
				mesh.face(a[k]!, a[k + 1]!, b[k]!);
				mesh.face(a[k + 1]!, b[k + 1]!, b[k]!);
			}
	});
	return mesh.geometry({ crease: 1.2 });
}

/** Pillar coral: seven knobbed fingers of uneven height standing close from one crust. */
export function pillar() {
	const mesh = new Mesh();
	const next = random(907);
	const fingers: [x: number, z: number, high: number, thick: number][] = [
		[0.01, 0, 1.1, 0.115],
		[0.22, 0.05, 0.76, 0.1],
		[0.08, 0.22, 0.6, 0.095],
		[-0.18, 0.15, 0.93, 0.1],
		[-0.24, -0.06, 0.48, 0.09],
		[-0.07, -0.22, 0.82, 0.1],
		[0.17, -0.17, 0.4, 0.095],
	];
	for (const [x, z, high, thick] of fingers) {
		const lean: V3 = unit([
			x + (next() - 0.5) * 0.2,
			1.8,
			z + (next() - 0.5) * 0.2,
		]);
		const up = (t: number): V3 => [
			x + lean[0] * high * t * 0.35,
			high * t,
			z + lean[2] * high * t * 0.35,
		];
		// Spread into the crust at its foot, swollen under a rounded head.
		const loops = (
			[
				[0, 1.38, -0.5],
				[0.28, 0.94, -0.3],
				[0.55, 0.84, -0.08],
				[0.81, 1.14, 0.06],
				[0.95, 0.76, 0.14],
			] as const
		).map(([t, knob, shade], i) =>
			mesh.ring(
				up(t),
				8,
				() => [
					thick * knob * (0.86 + 0.28 * next()),
					(next() - 0.5) * 0.045 * Math.min(1, i),
				],
				next() * 0.5,
				shade,
			),
		);
		for (let i = 1; i < loops.length; i++) mesh.band(loops[i - 1]!, loops[i]!);
		mesh.fan(loops.at(-1)!, mesh.point(...up(1.01), 0.2));
	}
	return mesh.geometry({ crease: ROUND * 0.7 });
}

/** A barrel sponge: a deeply ridged urn with a torn lip round a wide dark mouth. */
export function barrel() {
	const mesh = new Mesh();
	const next = random(1543);
	const around = 30;
	const torn = Array.from({ length: around }, () => next() - 0.5);
	// Up the outside, over the lip and down the inside: radius, height, depth of ridges, tear, and
	// the shade on a ridge and in the furrow beside it.
	const profile: [
		r: number,
		y: number,
		ridge: number,
		tear: number,
		crest: number,
		furrow: number,
	][] = [
		[0.3, 0, 0.05, 0, -0.3, -0.4],
		[0.4, 0.16, 0.11, 0, -0.08, -0.32],
		[0.47, 0.38, 0.14, 0, 0.04, -0.3],
		[0.5, 0.63, 0.15, 0, 0.06, -0.28],
		[0.49, 0.9, 0.13, 0.02, 0.1, -0.22],
		[0.44, 1.07, 0.09, 0.07, 0.3, 0.12],
		[0.37, 1.09, 0.05, 0.07, 0.26, 0.1],
		[0.31, 0.95, 0.04, 0.05, -0.38, -0.46],
		[0.23, 0.55, 0.05, 0, -0.64, -0.7],
	];
	// The ridges wander as they climb, and the skin between them is lumpy.
	const loops = profile.map(([r, y, ridge, tear, crest, furrow], i) =>
		mesh.ring(
			[0, y, 0],
			around,
			(k) => [
				r *
					(1 +
						(k % 2 ? -ridge : ridge) +
						(noise2(k * 0.9, i * 1.3, 5) - 0.5) * 0.3),
				torn[k]! * tear + (noise2(k * 1.3, i * 2.1, 6) - 0.5) * 0.08,
			],
			0.09 * Math.sin(i * 1.6),
			(k) => (k % 2 ? furrow : crest),
		),
	);
	for (let i = 1; i < loops.length; i++) mesh.band(loops[i - 1]!, loops[i]!);
	mesh.fan(loops.at(-1)!, mesh.point(0, 0.34, 0, -0.78));
	return mesh.geometry({ crease: 1.3 });
}
