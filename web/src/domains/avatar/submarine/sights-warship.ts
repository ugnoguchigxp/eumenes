import { hullHalfAt, hullWidth, vary, type Options } from "./parts";
import { heightAt } from "./ground";
import type { Rgb } from "./optics/kinds";
import {
	iron,
	steel,
	rust,
	between,
	dwell,
	fromWay,
	lowOver,
	overgrow,
	type Point,
	type Context,
} from "./sight-kit";

/** A warship's numbers, and how its parts are made: rusted steel of slightly varied tones. */
type Hulk = {
	length: number;
	beam: number;
	depth: number;
	/** A rusted steel part's options. */
	metal: () => Options;
	/** A rusted iron part's options: guns, masts, rails. */
	iron: () => Options;
	/** The x of a share of its length (stern 0, bow 1). */
	x: (share: number) => number;
	/** Its hull's half width at a share of its length, at the deck. */
	half: (share: number) => number;
	/** Its hull's half width at a share of its length and a share of its depth up from the keel. */
	halfAt: (share: number, height: number) => number;
};
const hole: Rgb = [0.05, 0.05, 0.05];

/**
 * A steel ship of the Second World War: a battleship, a destroyer or a transport, standing,
 * on its side or broken in two, eighty years under. Its steel is rust from end to end, holes
 * are torn in its sides with the plates bent out round them, rust hangs from its edges, its
 * rails are bent or gone and its upper works have slumped. Only the type's outline: no real
 * ship is meant.
 */
export function warship(c: Context) {
	const { out, next, floor, sight } = c;
	const length = [150, 100, 120][sight.variant]!;
	const beam = [26, 11, 17][sight.variant]!;
	const depth = [12, 8, 11][sight.variant]!;
	const pose = sight.pose;
	const eaten = between(next, 0.75, 0.95);
	const tone = (): Rgb =>
		next() < 0.35 ? vary(rust, next) : vary(steel, next);
	const m: Hulk = {
		length,
		beam,
		depth,
		metal: () => ({ colour: tone(), rust: eaten }),
		iron: () => ({ colour: vary(iron, next), rust: eaten }),
		x: (share) => (share - 0.5) * length,
		half: (share) => hullWidth(Math.min(1, Math.max(0, share))) * beam,
		halfAt: (share, height) =>
			hullHalfAt(Math.min(1, Math.max(0, share)), height) * beam,
	};
	const ship = (from: number, to: number) => {
		// One section of the ship (from and to as shares of its length, stern 0, bow 1). A
		// broken ship's halves are each the hull's half stretched to its length, so the hull's
		// width along it is read from that half.
		const middle = ((from + to) / 2 - 0.5) * length;
		const span = (to - from) * length;
		const [shape, a, b] =
			from > 0
				? (["hullFore", 0.5, 1] as const)
				: to < 1
					? (["hullAft", 0, 0.5] as const)
					: (["hull", 0, 1] as const);
		out.put(shape, [middle, 0, 0], [span, depth, beam], m.metal());
		const along = (share: number) =>
			Math.min(1, Math.max(0, a + ((share - from) / (to - from)) * (b - a)));
		const section: Hulk = {
			...m,
			half: (share) => hullWidth(along(share)) * beam,
			halfAt: (share, height) => hullHalfAt(along(share), height) * beam,
		};
		const has = (share: number) => share >= from && share <= to;
		upperWorks(c, section, has);
		hullSides(c, section, from, to);
		deckFittings(c, section, from, to);
		growth(c, section, from, to);
		if (from > 0) tornEnd(c, section, from, -1);
		if (to < 1) tornEnd(c, section, to, 1);
	};
	const y = floor(0, 0);
	if (pose === 2) {
		// Broken in two: the bow lies apart and askew, torn plates where it parted.
		const cut = between(next, 0.42, 0.58);
		out.within(
			[0, y - 2.5, 0],
			[between(next, -0.05, 0.05), 0.02, between(next, -0.12, 0.12)],
			() => ship(0, cut),
		);
		const gap = between(next, 6, 14);
		const bend = between(next, 0.18, 0.4) * (next() < 0.5 ? 1 : -1);
		const pivot = (cut - 0.5) * length;
		out.within(
			[pivot + gap, y - 2, Math.sin(bend) * 8],
			[bend, -0.05, between(next, 0.15, 0.3)],
			() => out.within([-pivot, 0, 0], [0, 0, 0], () => ship(cut, 1)),
		);
		for (let k = 0; k < 14; k++) {
			const px = pivot + between(next, -2, gap + 2);
			const pz = between(next, -beam, beam);
			out.put(
				"box",
				[px, floor(px, pz) + 0.3, pz],
				[between(next, 2, 6), 0.3, between(next, 1.5, 4)],
				{
					turn: [next() * 6, next() - 0.5, next() - 0.5],
					...m.metal(),
				},
			);
		}
	} else if (pose === 1) {
		out.within(
			[0, y + beam * 0.3, 0],
			// Over on its side: turned along its length.
			[
				between(next, -0.05, 0.05),
				(next() < 0.5 ? 1 : -1) * between(next, 1.35, 1.5),
				0,
			],
			() => ship(0, 1),
		);
	} else {
		out.within([0, y - 2.2, 0], [0, 0.01, between(next, -0.12, 0.12)], () =>
			ship(0, 1),
		);
	}
	// Fish of the dark, most where the boat's lamps reach: rattails on the floor by its way
	// and at the stern's foot, lanternfish beside the way and over the deck.
	const way = -sight.side;
	dwell(c, lowOver(c, -7, fromWay(c, 7), 4), 5, 11, "rattail", "hover");
	const stern = lowOver(c, length * 0.4, way * (beam * 0.5 + 4), 4);
	dwell(c, stern, 6, 11, "rattail", "hover");
	const beside = fromWay(c, 12);
	dwell(
		c,
		[length * 0.1, floor(length * 0.1, beside) + 6, beside],
		7,
		50,
		"lantern",
		"reef",
	);
	dwell(c, [0, y + depth + 2, way * beam * 0.3], 10, 30, "lantern", "reef");
	// Silt banked against its sides, and growth over it.
	for (let k = 0; k < 10; k++) {
		const px = between(next, -length * 0.42, length * 0.42);
		const pz = (k % 2 ? 1 : -1) * (beam * 0.5 + between(next, 0, 2));
		const s = between(next, 3, 6);
		out.put("dome", [px, floor(px, pz) - 0.4, pz], [s * 2.2, s * 0.32, s], {
			turn: [next() * 0.4, 0, 0],
			colour: [0.32, 0.3, 0.27],
		});
	}
}

/**
 * Growth on the faces of a section that look up, as the ship lies: its deck, or the side that
 * lies uppermost when it is over on its side. Each stands upright on its face.
 */
function growth(c: Context, m: Hulk, from: number, to: number) {
	const { out, next } = c;
	const { length, depth, x, half, halfAt } = m;
	const tries = Math.round(60 * (to - from));
	let left = Math.round(24 * (to - from));
	for (let k = 0; k < tries && left > 0; k++) {
		const px = between(next, x(from) + 2, x(to) - 2);
		const t = px / length + 0.5;
		if (t < 0.05 || t > 0.95) continue;
		const face = Math.floor(next() * 3);
		const height = between(next, 0.3, 0.85);
		const at: Point =
			face === 0
				? [px, depth, between(next, -0.8, 0.8) * half(t)]
				: [px, depth * height, (face === 1 ? 1 : -1) * halfAt(t, height)];
		// Off the narrow ends a side comes to nothing.
		if (face !== 0 && Math.abs(at[2]) < 0.5) continue;
		const normal: Point = face === 0 ? [0, 1, 0] : [0, 0, face === 1 ? 1 : -1];
		const a = out.world(at);
		// Nothing grows where the hull lies under the floor.
		if (a[1] < c.sight.ground.base + heightAt(c.sight.ground, a[0], a[2]) + 0.1)
			continue;
		const b = out.world([
			at[0] + normal[0],
			at[1] + normal[1],
			at[2] + normal[2],
		]);
		if (b[1] - a[1] < 0.6) continue;
		out.upright(at, () => overgrow(c, 0, 0, 0, 0, 1));
		left--;
	}
}

/** A gun turret on the deck, its barrels drooping at odd angles and one of them snapped short. */
function turret(
	c: Context,
	m: Hulk,
	x: number,
	d: number,
	forward: number,
	guns: number,
) {
	const { out, next } = c;
	const deck = m.depth;
	out.put("cylinder", [x, deck, 0], [d * 1.05, d * 0.12, d * 1.05], m.iron());
	out.put("cylinder", [x, deck + d * 0.1, 0], [d, d * 0.24, d], m.metal());
	// The armoured house, sloped in front, with a dark slot for its sights.
	out.put(
		"box",
		[x + forward * d * 0.08, deck + d * 0.12, 0],
		[d * 0.78, d * 0.3, d * 0.82],
		{ turn: [0, 0, forward * 0.06], ...m.metal() },
	);
	out.put(
		"box",
		[x + forward * d * 0.47, deck + d * 0.3, 0],
		[0.2, d * 0.05, d * 0.5],
		{ colour: hole },
	);
	for (let g = 0; g < guns; g++) {
		const z = (g - (guns - 1) / 2) * d * 0.22;
		const droop = between(c.next, -0.12, 0.16);
		const snapped = next() < 0.2;
		const reach = d * (snapped ? 0.5 : 1.45);
		const root: Point = [x + forward * d * 0.45, deck + d * 0.24, z];
		const tip: Point = [
			root[0] + forward * reach * Math.cos(droop),
			root[1] + reach * Math.sin(droop),
			z + between(next, -0.3, 0.3),
		];
		out.rod(root, tip, d * 0.08, m.iron());
		// The barrel thickens to its breech.
		out.rod(
			root,
			[root[0] + forward * d * 0.35, root[1] + d * 0.35 * Math.sin(droop), z],
			d * 0.12,
			m.iron(),
		);
		// Rust hangs from it.
		for (let k = 0; k < 3; k++) {
			const f = between(next, 0.2, 0.9);
			icicle(c, [
				root[0] + (tip[0] - root[0]) * f,
				root[1] + (tip[1] - root[1]) * f - d * 0.03,
				z,
			]);
		}
	}
}

/** A rusticle: a brittle cone of rust hanging from an edge. */
function icicle(c: Context, at: Point, scale = 1) {
	const { out, next } = c;
	const h = between(next, 0.5, 1.8) * scale;
	const w = h * between(next, 0.08, 0.14);
	out.put("cone", at, [w, h, w], {
		turn: [next() * 6, Math.PI + (next() - 0.5) * 0.15, 0],
		colour: vary([0.44, 0.3, 0.21], next),
		rust: 1,
	});
}

/** Windows along a face: some still dark glass, the rest just holes. */
function windows(
	c: Context,
	at: Point,
	along: number,
	count: number,
	spacing: number,
	size: [number, number],
) {
	for (let k = 0; k < count; k++) {
		if (c.next() < 0.12) continue;
		c.out.put(
			"box",
			[at[0] + (k - (count - 1) / 2) * spacing * along, at[1], at[2]],
			[along ? size[0] : 0.3, size[1], along ? 0.3 : size[0]],
			{ colour: hole },
		);
	}
}

/** The decks and towers of the ship's middle, slumped and broken. */
function upperWorks(c: Context, m: Hulk, has: (share: number) => boolean) {
	const { out, next, sight } = c;
	const { x, depth: deck, beam } = m;
	const slump = () =>
		[
			(next() - 0.5) * 0.06,
			(next() - 0.5) * 0.08,
			(next() - 0.5) * 0.1,
		] as const;
	/** A level of a tower, with a row of windows round it. */
	const level = (at: Point, size: Point, lit = true) => {
		out.put("box", at, size, { turn: slump(), ...m.metal() });
		if (!lit) return;
		const wy = at[1] + size[1] * 0.62;
		for (const side of [-1, 1]) {
			windows(
				c,
				[at[0], wy, at[2] + side * (size[2] / 2 + 0.05)],
				1,
				Math.floor(size[0] / 1.6),
				1.6,
				[0.8, 0.7],
			);
			windows(c, [at[0] + side * (size[0] / 2 + 0.05), wy, at[2]], 0, 1, 0, [
				Math.min(size[2] * 0.6, 3),
				0.7,
			]);
		}
	};
	/** A mast snapped partway up, its top fallen across the deck. */
	const mast = (mx: number, base: number, height: number, width: number) => {
		const stand = height * between(next, 0.35, 0.6);
		out.rod([mx, base, 0], [mx, base + stand, 0], width, m.iron());
		const fall = next() * 6;
		const top: Point = [mx, base + stand, 0];
		const lie: Point = [
			mx + Math.cos(fall) * (height - stand),
			deck + 0.4,
			Math.max(
				-beam * 0.45,
				Math.min(beam * 0.45, Math.sin(fall) * (height - stand)),
			),
		];
		out.rod(top, lie, width * 0.8, m.iron());
		out.rod(
			[mx, base + stand * 0.8, 0],
			[mx + 0.4, base + stand * 0.8, beam * 0.3],
			width * 0.3,
			m.iron(),
		);
	};
	/** A funnel leaning over, its top caved in and dark. */
	const funnel = (fx: number, w: number, h: number, lean: number) => {
		out.put("cylinder", [fx, deck, 0], [w, h, w * 1.15], {
			turn: [0, 0, lean],
			...m.metal(),
		});
		const topX = fx - Math.sin(lean) * h;
		const topY = deck + Math.cos(lean) * h;
		out.put("cylinder", [topX, topY - 0.3, 0], [w * 0.85, 0.35, w * 0.95], {
			turn: [0, 0, lean],
			colour: hole,
		});
		out.put("ring", [topX, topY - 0.1, 0], [w * 1.05, 6, w * 1.2], {
			turn: [0, 0, lean],
			...m.iron(),
		});
	};
	if (sight.variant === 0) {
		for (const s of [0.78, 0.69]) if (has(s)) turret(c, m, x(s), 11, 1, 3);
		for (const s of [0.24, 0.15]) if (has(s)) turret(c, m, x(s), 11, -1, 3);
		if (has(0.58)) {
			const bx = x(0.58);
			level([bx, deck, 0], [16, 6, 13]);
			level([bx - 1, deck + 6, 0], [11, 6, 9]);
			level([bx - 1.5, deck + 12, 0], [7, 8, 6]);
			level([bx - 1.5, deck + 20, 0], [5, 3, 5]);
			// The wings of the bridge, one hanging.
			out.put("box", [bx + 2, deck + 17.5, 4.2], [3, 0.4, 3], { ...m.metal() });
			out.put("box", [bx + 2, deck + 16.4, -4.4], [3, 0.4, 3], {
				turn: [0, 0.6, 0],
				...m.metal(),
			});
			mast(bx - 1.5, deck + 23, 14, 0.8);
		}
		if (has(0.45)) funnel(x(0.45), 6, 11, 0.12);
		for (let k = 0; k < 6; k++) {
			const s = 0.32 + k * 0.05;
			if (!has(s)) continue;
			for (const z of [-1, 1]) {
				out.put(
					"cylinder",
					[x(s), deck, z * beam * 0.36],
					[3, 1.2, 3],
					m.metal(),
				);
				out.rod(
					[x(s), deck + 0.8, z * beam * 0.36],
					[x(s) + 5, deck + 1 + between(next, -0.6, 0.4), z * beam * 0.45],
					0.4,
					m.iron(),
				);
			}
		}
	} else if (sight.variant === 1) {
		for (const s of [0.84, 0.75]) if (has(s)) turret(c, m, x(s), 5, 1, 1);
		for (const s of [0.16, 0.08]) if (has(s)) turret(c, m, x(s), 5, -1, 1);
		if (has(0.66)) {
			level([x(0.66), deck, 0], [11, 4, 8]);
			level([x(0.66) + 1, deck + 4, 0], [6, 3, 6]);
			mast(x(0.66), deck + 7, 10, 0.5);
		}
		for (const s of [0.52, 0.42]) if (has(s)) funnel(x(s), 3.2, 7, 0.15);
		if (has(0.3))
			for (let k = 0; k < 4; k++)
				out.rod(
					[x(0.3) - 3, deck + 1, (k - 1.5) * 0.9],
					[x(0.3) + 4, deck + 1 + between(next, -0.3, 0.3), (k - 1.5) * 0.9],
					0.7,
					m.iron(),
				);
	} else {
		if (has(0.18)) {
			level([x(0.18), deck, 0], [20, 8, 15]);
			level([x(0.16), deck + 8, 0], [12, 5, 12]);
			funnel(x(0.12), 5, 9, 0.05);
		}
		// The hatches over the holds, their covers gone: dark openings with a raised rim.
		for (const s of [0.34, 0.5, 0.66, 0.8])
			if (has(s)) {
				out.put("box", [x(s), deck, 0], [11, 1.6, 9], m.metal());
				out.put("box", [x(s), deck + 1.55, 0], [9.6, 0.1, 7.6], {
					colour: hole,
				});
			}
		for (const s of [0.42, 0.73]) {
			if (!has(s)) continue;
			out.put("cylinder", [x(s), deck, 0], [1.2, 18, 1.2], m.iron());
			out.rod([x(s), deck + 4, 0], [x(s) + 12, deck + 10, 2], 0.5, m.iron());
			out.rod([x(s), deck + 4, 0], [x(s) - 4, deck + 0.6, -3], 0.5, m.iron());
		}
	}
}

/**
 * The hull's sides: a row of portholes and an armour belt, holes torn in them with the plates
 * bent out round their edges, patches where the plating is gone and the frames show, and rust
 * hanging from the deck's edge.
 */
function hullSides(c: Context, m: Hulk, from: number, to: number) {
	const { out, next } = c;
	const { length, depth, x, half, halfAt } = m;
	const share = (px: number) => px / length + 0.5;
	const x0 = x(from) + 1;
	const x1 = x(to) - 1;
	for (const side of [-1, 1]) {
		// Portholes under the deck.
		for (let px = x0 + 1.5; px < x1 - 1.5; px += 3.4) {
			const t = share(px);
			if (t < 0.06 || t > 0.93 || next() < 0.15) continue;
			out.put(
				"box",
				[px, depth * 0.76, side * halfAt(t, 0.79) * 0.99],
				[0.6, 0.6, 0.3],
				{
					colour: hole,
				},
			);
		}
		// The armour belt along the water line, in the middle of the hull.
		for (let px = x0; px < x1; px += 8) {
			const t = share(px + 4);
			if (t < 0.2 || t > 0.75) continue;
			const w = Math.min(8, x1 - px);
			out.put(
				"box",
				[px + w / 2, depth * 0.42, side * (halfAt(t, 0.5) + 0.05)],
				[w - 0.1, depth * 0.16, 0.5],
				m.metal(),
			);
		}
		// Holes torn through, the plates bent out round them.
		const holes = Math.max(1, Math.round(((to - from) * length) / 40));
		for (let k = 0; k < holes; k++) {
			const px = between(next, x0 + 4, x1 - 4);
			const t = share(px);
			const w = between(next, 2.5, 7);
			const h = between(next, 1.8, Math.min(5, depth * 0.4));
			const py = depth * between(next, 0.3, 0.65);
			const z = side * halfAt(t, py / depth);
			out.put("box", [px, py - h / 2, z], [w, h, 1.2], { colour: hole });
			const petals = 5 + Math.floor(next() * 3);
			for (let p = 0; p < petals; p++) {
				const a = (p / petals) * Math.PI * 2 + next() * 0.5;
				out.put(
					"box",
					[
						px + Math.cos(a) * w * 0.5,
						py + Math.sin(a) * h * 0.5 - h / 2,
						z + side * 0.5,
					],
					[between(next, 1, 2.2), 0.15, between(next, 0.8, 1.6)],
					{
						turn: [
							Math.PI / 2 - side * between(next, 0.4, 1),
							a,
							(next() - 0.5) * 0.6,
						],
						...m.metal(),
					},
				);
			}
		}
		// Plating gone, the frames standing across the gap.
		if (next() < 0.7) {
			const px = between(next, x0 + 6, x1 - 6);
			const t = share(px);
			const w = between(next, 5, 9);
			const h = depth * 0.35;
			const py = depth * 0.82;
			const z = side * halfAt(t, 0.65) * 0.98;
			out.put("box", [px, py - h, z], [w, h, 0.4], { colour: hole });
			for (let f = 0; f < 4; f++)
				out.rod(
					[px - w / 2 + (f + 0.5) * (w / 4), py - h, z + side * 0.15],
					[px - w / 2 + (f + 0.5) * (w / 4), py, z + side * 0.15],
					0.35,
					m.iron(),
				);
		}
		// Rusticles down from the edge of the deck.
		for (let k = 0; k < Math.round(((to - from) * length) / 12); k++) {
			const px = between(next, x0, x1);
			for (let i = 0; i < 4; i++) {
				const qx = px + between(next, -1.2, 1.2);
				const t = share(qx);
				icicle(c, [qx, depth - 0.15, side * (half(t) + 0.05)]);
			}
		}
	}
}

/** Along the deck: stanchions for rails long gone, many bent or missing, and patches fallen in. */
function deckFittings(c: Context, m: Hulk, from: number, to: number) {
	const { out, next } = c;
	const { length, depth, x, half, beam } = m;
	const share = (px: number) => px / length + 0.5;
	for (const side of [-1, 1])
		for (let px = x(from) + 1; px < x(to) - 1; px += 2.6) {
			const roll = next();
			if (roll < 0.3) continue;
			const t = share(px);
			const z = side * (half(t) - 0.3);
			const bend = roll < 0.55 ? between(next, 0.4, 1.3) : 0;
			out.rod(
				[px, depth, z],
				[
					px + (next() - 0.5) * bend,
					depth + 1.1 * Math.cos(bend),
					z + side * Math.sin(bend) * 1.1,
				],
				0.1,
				{ ...m.iron(), shape: "stick" },
			);
		}
	// The deck fallen in: dark gaps with the beams under them still across.
	const gaps = Math.max(1, Math.round(((to - from) * length) / 50));
	for (let k = 0; k < gaps; k++) {
		const px = between(next, x(from) + 6, x(to) - 6);
		const pz = between(next, -beam * 0.2, beam * 0.2);
		const w = between(next, 4, 8);
		const d = between(next, 3, beam * 0.3);
		out.put("box", [px, depth - 0.05, pz], [w, 0.12, d], { colour: hole });
		for (let b = 0; b < 3; b++)
			out.rod(
				[px - w / 2 + (b + 0.5) * (w / 3), depth + 0.05, pz - d / 2],
				[
					px - w / 2 + (b + 0.5) * (w / 3),
					depth + 0.05 - (b === 1 ? 0.8 : 0),
					pz + d / 2,
				],
				0.3,
				m.iron(),
			);
	}
}

/** Where the ship broke in two: the dark inside, jagged plates and pipes hanging from the break. */
function tornEnd(c: Context, m: Hulk, share: number, facing: number) {
	const { out, next } = c;
	const { depth, halfAt } = m;
	const ex = m.x(share);
	const w = halfAt(share, 0.6);
	// The dark inside, just within the cut face.
	out.put(
		"box",
		[ex - facing * 0.3, depth * 0.25, 0],
		[0.4, depth * 0.7, w * 1.8],
		{ colour: hole },
	);
	for (let k = 0; k < 12; k++) {
		const a = next() * Math.PI;
		const px = ex + facing * between(next, 0, 1.5);
		const h = 0.15 + 0.85 * Math.sin(a) * next();
		out.put(
			"box",
			[px, depth * h, Math.cos(a) * halfAt(share, h)],
			[between(next, 1.5, 3.5), 0.18, between(next, 1, 2.5)],
			{
				turn: [next() * 6, (next() - 0.5) * 2, (next() - 0.5) * 2],
				...m.metal(),
			},
		);
	}
	for (let k = 0; k < 4; k++) {
		const pz = between(next, -w * 0.7, w * 0.7);
		const py = depth * between(next, 0.4, 0.9);
		out.rod(
			[ex, py, pz],
			[
				ex + facing * between(next, 1, 3),
				py - between(next, 1.5, 4),
				pz + between(next, -1, 1),
			],
			0.3,
			m.iron(),
		);
	}
}
