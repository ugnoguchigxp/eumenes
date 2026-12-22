import { CylinderGeometry, SphereGeometry } from "three";
import type { Dice } from "./dice";
import { box, tube, type Kit } from "./kit";
import { engine, full, greebles, plate, windowTile } from "./parts";

/**
 * A great ship, about 3 km long. A hull of a few sections with a tapering bow or a broad
 * hammerhead, a carrier with a flight deck and an island, an open truss spine carrying modules
 * and tanks, or two hulls side by side; and everywhere the small boxes of machinery and rows of
 * windows that show its size.
 */
export function cruiser(kit: Kit, roll: Dice) {
	const style = roll.pick([
		"sections",
		"hammer",
		"carrier",
		"spine",
		"twin",
	] as const);
	if (style === "carrier") carrier(kit, roll);
	else if (style === "spine") spine(kit, roll);
	else if (style === "twin") twin(kit, roll);
	else sections(kit, roll, style === "hammer");
	return style;
}

/**
 * A hull of a few sections tapering to a bow (or ending in a broad hammerhead), a tower aft,
 * engines at the stern, often a pair of nacelles.
 */
function sections(kit: Kit, roll: Dice, hammer: boolean) {
	const sides = roll.pick([4, 6, 6, 8]);
	const flat = Math.PI / sides;
	const squash = roll.between(0.5, 0.8);
	const count = roll.whole(3, 5);
	const bowLength = roll.between(0.4, 0.65);
	const shares = Array.from({ length: count }, () => roll.between(0.6, 1.4));
	const total = shares.reduce((a, b) => a + b, 0);
	const body = 2 - bowLength - 0.15;
	// Each section a little wider or narrower than the last, never a sudden step.
	const widths = [roll.between(0.08, 0.15)];
	for (let i = 1; i <= count; i++)
		widths.push(
			Math.min(0.24, Math.max(0.08, widths[i - 1]! * roll.between(0.94, 1.18))),
		);
	const inner = Math.cos(flat);
	// How far the side of the hull stands out at mid height: a face, or an edge between two.
	const flank = sides % 4 === 0 ? inner : 1;
	let z = -1 + bowLength;
	if (hammer) {
		// A broad block across the bow, its face lined with windows.
		const wide = widths[0]! * roll.between(2.2, 3.2);
		const high = widths[0]! * squash * roll.between(1.2, 1.8);
		kit.add(box(wide, high, bowLength * 0.55), "hull", {
			at: [0, 0, -1 + bowLength * 0.275],
		});
		kit.add(
			tube(widths[0]!, widths[0]! * 0.7, bowLength * 0.45, sides, false, flat),
			"plate",
			{
				at: [0, 0, -1 + bowLength * 0.775],
				size: [1, squash, 1],
			},
		);
		for (let row = 0; row < 3; row++)
			kit.add(
				box(wide * 0.8, 0.008, 0.003),
				"glass",
				{
					at: [0, (row - 1) * high * 0.25, -1 - 0.002],
				},
				[(wide * 0.8) / 0.016 / windowTile, 1 / windowTile],
			);
		kit.mirrored(() => box(0.006, high * 0.5, bowLength * 0.3), "accent", {
			at: [wide / 2 + 0.003, 0, -1 + bowLength * 0.3],
		});
	} else
		kit.add(
			tube(widths[0]!, widths[0]! * 0.1, bowLength, sides, false, flat),
			"hull",
			{
				at: [0, 0, -1 + bowLength / 2],
				size: [1, squash, 1],
			},
		);
	/** Where each section begins and ends, its mean radius, and how much its side leans out. */
	const sections: { from: number; to: number; r: number; lean: number }[] = [];
	for (let i = 0; i < count; i++) {
		const long = (shares[i]! / total) * body;
		const front = widths[i]!;
		const back = widths[i + 1]!;
		kit.add(
			tube(back, front, long, sides, false, flat),
			i % 2 ? "plate" : "hull",
			{
				at: [0, 0, z + long / 2],
				size: [1, squash, 1],
			},
		);
		// A collar between sections.
		kit.add(
			tube(front * 1.04, front * 1.04, 0.025, sides, false, flat),
			"dark",
			{
				at: [0, 0, z],
				size: [1, squash, 1],
			},
		);
		sections.push({
			from: z,
			to: z + long,
			r: (front + back) / 2,
			lean: Math.atan2((back - front) * flank, long),
		});
		z += long;
	}
	const stern = widths[count]!;
	kit.add(tube(stern * 0.9, stern, 0.15, sides, false, flat), "plate", {
		at: [0, 0, z + 0.075],
		size: [1, squash, 1],
	});
	const end = z + 0.15;
	// The engines.
	const nozzles = roll.pick([1, 3, 4, 5, 6]);
	if (nozzles === 1) engine(kit, [0, 0, end + 0.1], stern * 0.62 * squash);
	else
		for (let k = 0; k < nozzles; k++) {
			const a = (k / nozzles) * full + Math.PI / 2;
			const ring = stern * 0.55;
			engine(
				kit,
				[Math.cos(a) * ring, Math.sin(a) * ring * squash, end + 0.07],
				stern * (nozzles > 4 ? 0.24 : 0.3) * Math.max(squash, 0.7),
			);
		}
	// The tower aft, on the top of the hull.
	const host = sections[Math.max(0, count - 2)]!;
	const top = host.r * inner * squash;
	const levels = roll.whole(2, 4);
	let rise = top;
	let wide = host.r * roll.between(0.5, 0.8);
	let deep = (host.to - host.from) * roll.between(0.35, 0.6);
	const towerAt = host.from + (host.to - host.from) * 0.55;
	for (let k = 0; k < levels; k++) {
		const high = roll.between(0.03, 0.06);
		kit.add(box(wide, high, deep), k % 2 ? "plate" : "hull", {
			at: [0, rise + high / 2, towerAt],
		});
		if (k === levels - 1)
			kit.add(
				box(wide * 0.9, high * 0.35, 0.003),
				"glass",
				{
					at: [0, rise + high * 0.55, towerAt - deep / 2 - 0.002],
				},
				[(wide * 0.9) / 0.02 / windowTile, 1 / windowTile],
			);
		rise += high;
		wide *= roll.between(0.6, 0.85);
		deep *= roll.between(0.6, 0.85);
	}
	kit.add(new CylinderGeometry(0.003, 0.003, 0.12, 6), "white", {
		at: [0, rise + 0.06, towerAt],
	});
	// Nacelles.
	if (roll.chance(0.55)) {
		const r = roll.between(0.045, 0.075);
		const long = roll.between(0.5, 0.85);
		const out = stern * 1.1 + r;
		const along = end - long / 2 - 0.05;
		kit.mirrored(() => tube(r, r * 0.85, long, 12), "plate", {
			at: [out, -0.02, along],
		});
		kit.mirrored(() => box(out - stern * 0.7, 0.02, long * 0.4), "dark", {
			at: [(out + stern * 0.7) / 2, -0.02, along],
		});
		kit.mirrored(() => tube(r * 1.06, r * 1.06, 0.03, 12), "accent", {
			at: [out, -0.02, along - long * 0.3],
		});
		for (const side of [-1, 1])
			engine(kit, [side * out, -0.02, along + long / 2 + 0.04], r * 0.8);
	}
	// A stripe in the accent colour along the bow, and a band round one section.
	const stripe = sections[0]!;
	for (const side of [-1, 1])
		kit.add(
			box(0.004, stripe.r * squash * 0.18, (stripe.to - stripe.from) * 0.8),
			"accent",
			{
				at: [side * stripe.r * flank * 1.005, 0, (stripe.from + stripe.to) / 2],
				// Along the tapering side, not across it.
				turn: [0, side * stripe.lean, 0],
			},
		);
	const banded = sections[roll.whole(0, count - 1)]!;
	kit.add(
		tube(banded.r * 1.02, banded.r * 1.02, 0.03, sides, false, flat),
		"accent",
		{
			at: [0, 0, banded.from + 0.06],
			size: [1, squash, 1],
		},
	);
	// Windows along both sides of every section, and a hangar's dark mouth on one.
	for (const { from, to, r, lean } of sections) {
		const rows = roll.whole(1, 3);
		for (const side of [-1, 1])
			for (let row = 0; row < rows; row++)
				kit.add(
					box(0.003, 0.008, (to - from) * 0.8),
					"glass",
					{
						at: [
							side * r * flank * 1.004,
							(row - (rows - 1) / 2) * 0.02 * squash,
							(from + to) / 2,
						],
						turn: [0, side * lean, 0],
					},
					[1, ((to - from) * 0.8) / 0.016 / windowTile],
				);
	}
	const bay = sections[Math.min(count - 1, 1)]!;
	kit.mirrored(
		() => box(0.006, bay.r * squash * 0.35, (bay.to - bay.from) * 0.3),
		"dark",
		{
			at: [
				bay.r * flank * 1.01,
				-bay.r * squash * 0.25,
				(bay.from + bay.to) / 2,
			],
			turn: [0, bay.lean, 0],
		},
	);
	// Machinery over the top and down the sides.
	const scale = 0.035;
	greebles(
		kit,
		roll,
		roll.whole(40, 80),
		(u, v) => {
			const s = sections[Math.floor(u * count)]!;
			const along = s.from + (s.to - s.from) * v;
			return { at: [0, s.r * inner * squash, along], up: [0, 1, 0] } as const;
		},
		scale,
	);
	greebles(
		kit,
		roll,
		roll.whole(20, 40),
		(u, v) => {
			const s = sections[Math.floor(u * count)]!;
			const along = s.from + (s.to - s.from) * v;
			const side = (v * 1000) % 2 < 1 ? -1 : 1;
			return {
				at: [side * s.r * flank, 0.04 * squash * (((u * 10) % 2) - 1), along],
				up: [side, 0, 0],
			} as const;
		},
		scale * 0.7,
	);
	// A keel fin below the stern.
	if (roll.chance(0.5))
		kit.add(
			plate(
				[
					[0, 0],
					[0.12, 0],
					[0.04, 0.3],
				],
				0.012,
			),
			"plate",
			{
				at: [0, -host.r * squash * inner, host.to - 0.1],
				turn: [0, 0, -Math.PI / 2],
			},
		);
}

/** A carrier: a long flat hull under a flight deck, an island to one side, bays at both ends. */
function carrier(kit: Kit, roll: Dice) {
	const wide = roll.between(0.22, 0.34);
	const high = roll.between(0.1, 0.16);
	const long = roll.between(1.45, 1.65);
	const back = 1 - 0.2;
	const front = back - long;
	kit.add(box(wide, high, long), "hull", { at: [0, 0, (front + back) / 2] });
	kit.add(
		tube(wide * 0.7, wide * 0.15, 1 + front, 4, false, Math.PI / 4),
		"hull",
		{
			at: [0, -high * 0.1, (front - 1) / 2],
			size: [1, (high / wide) * 1.2, 1],
		},
	);
	const deck = wide * roll.between(1.25, 1.6);
	kit.add(box(deck, 0.012, long * 1.02), "plate", {
		at: [0, high / 2 + 0.006, (front + back) / 2 - 0.05],
	});
	// Lines down the deck, and the lights at its edge.
	for (const x of [-deck * 0.2, deck * 0.2])
		kit.add(box(0.004, 0.002, long * 0.9), "white", {
			at: [x, high / 2 + 0.013, (front + back) / 2 - 0.05],
		});
	for (let k = 0; k < 8; k++)
		kit.mirrored(() => box(0.006, 0.004, 0.006), "glow", {
			at: [deck / 2, high / 2 + 0.013, front + (k / 7) * long],
		});
	// The island stands inside the deck's edge, so the ship stays as wide on both sides.
	const island = roll.between(0.15, 0.3) * long;
	const side = roll.chance(0.5) ? 1 : -1;
	kit.add(box(wide * 0.22, high * roll.between(0.8, 1.4), island), "plate", {
		at: [side * deck * 0.32, high, back - long * 0.45],
	});
	kit.add(
		box(wide * 0.23, 0.01, island * 0.8),
		"glass",
		{
			at: [side * deck * 0.32, high * 1.3, back - long * 0.45],
		},
		[1, (island * 0.8) / 0.02 / windowTile],
	);
	kit.add(new CylinderGeometry(0.003, 0.003, 0.12, 6), "white", {
		at: [side * deck * 0.32, high * 1.9, back - long * 0.45],
	});
	for (const z of [front + 0.02, back - 0.02])
		kit.add(box(wide * 0.6, high * 0.5, 0.004), "dark", {
			at: [0, 0, z + (z > 0 ? 0.002 : -0.002)],
		});
	for (const s of [-1, 1])
		kit.add(
			box(0.003, 0.01, long * 0.8),
			"glass",
			{ at: [s * (wide / 2 + 0.002), 0, (front + back) / 2] },
			[1, (long * 0.8) / 0.016 / windowTile],
		);
	const nozzles = roll.whole(2, 4);
	for (let k = 0; k < nozzles; k++)
		engine(
			kit,
			[(k - (nozzles - 1) / 2) * wide * 0.3, -high * 0.1, back + 0.1],
			wide * 0.13,
		);
	greebles(
		kit,
		roll,
		roll.whole(15, 30),
		(u, v) => ({
			at: [(u - 0.5) * wide * 0.9, -high / 2, front + v * long],
			up: [0, -1, 0],
		}),
		0.03,
	);
}

/** An open truss spine carrying rings of modules and tanks, a command section ahead, a reactor aft. */
function spine(kit: Kit, roll: Dice) {
	const half = roll.between(0.035, 0.06);
	const front = -0.75;
	const back = 0.75;
	for (const x of [-half, half])
		for (const y of [-half, half])
			kit.add(box(0.012, 0.012, back - front), "dark", { at: [x, y, 0] });
	const frames = roll.whole(10, 20);
	for (let k = 0; k <= frames; k++)
		kit.add(box(half * 2.2, half * 2.2, 0.008), "plate", {
			at: [0, 0, front + (k / frames) * (back - front)],
		});
	// The command section: a tube with windows and a dome at the front.
	const r = roll.between(0.08, 0.13);
	const sides = roll.pick([8, 12, 24]);
	kit.add(tube(r, r * 0.9, 0.3, sides, false, Math.PI / sides), "hull", {
		at: [0, 0, front - 0.15],
	});
	kit.add(
		new SphereGeometry(r * 0.9, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(
			-Math.PI / 2,
		),
		"plate",
		{
			at: [0, 0, front - 0.3],
			size: [1, 1, 0.6],
		},
	);
	kit.add(
		tube(r * 1.01, r * 1.01, 0.04, sides, true, Math.PI / sides),
		"glass",
		{
			at: [0, 0, front - 0.2],
		},
		[Math.round((Math.PI * 2 * r) / 0.022 / windowTile) || 1, 1 / windowTile],
	);
	// Rings of modules or tanks along the spine.
	const rings = roll.whole(2, 5);
	const each = roll.pick([2, 3, 4, 6]);
	const kind = roll.pick(["tanks", "pods", "mixed"] as const);
	for (let k = 0; k < rings; k++) {
		const z = front + 0.12 + ((k + 0.5) / rings) * (back - front - 0.3);
		const size = roll.between(0.05, 0.09);
		const out = half + size + 0.01;
		// Turned so that the ring is the same on both sides: one module straight up, or two either
		// side of the top.
		const start = Math.PI / 2 + roll.pick([0, Math.PI / each]);
		// One finish for the whole ring, so that its two sides match in colour as in shape.
		const tankFinish = roll.pick(["white", "hull"] as const);
		const podFinish = roll.pick(["cargoA", "hull", "plate"] as const);
		for (let j = 0; j < each; j++) {
			const a = start + (j / each) * Math.PI * 2;
			const [x, y] = [Math.cos(a) * out, Math.sin(a) * out];
			const round = kind === "tanks" || (kind === "mixed" && k % 2 === 0);
			if (round)
				kit.add(new SphereGeometry(size, 20, 12), tankFinish, {
					at: [x, y, z],
				});
			else
				kit.add(tube(size, size, size * 3, 12), podFinish, { at: [x, y, z] });
		}
	}
	// Radiator fins, on both sides alike.
	if (roll.chance(0.7)) {
		const fins = roll.whole(1, 3);
		const tall = roll.between(0.15, 0.3);
		for (let k = 0; k < fins; k++)
			kit.mirrored(() => box(tall, 0.004, 0.12), "white", {
				at: [half + tall / 2 + 0.02, 0, back - 0.25 - k * 0.16],
			});
	}
	kit.add(new SphereGeometry(roll.between(0.08, 0.12), 20, 12), "plate", {
		at: [0, 0, back + 0.02],
	});
	const nozzles = roll.pick([1, 3, 4]);
	if (nozzles === 1) engine(kit, [0, 0, back + 0.22], 0.08);
	else
		for (let k = 0; k < nozzles; k++) {
			const a = (k / nozzles) * Math.PI * 2 + Math.PI / 2;
			engine(kit, [Math.cos(a) * 0.07, Math.sin(a) * 0.07, back + 0.18], 0.045);
		}
}

/** Two long hulls side by side, joined by bridges, with the command pod between them ahead. */
function twin(kit: Kit, roll: Dice) {
	const r = roll.between(0.06, 0.1);
	const sides = roll.pick([6, 8]);
	const flat = Math.PI / sides;
	const apart = r + roll.between(0.1, 0.22);
	const long = roll.between(1.5, 1.75);
	const back = 0.85;
	const front = back - long;
	for (const x of [-apart, apart]) {
		kit.add(tube(r, r * 0.85, long, sides, false, flat), "hull", {
			at: [x, 0, (front + back) / 2],
		});
		kit.add(tube(r * 0.85, r * 0.1, 0.25, sides, false, flat), "hull", {
			at: [x, 0, front - 0.125],
		});
		kit.add(
			box(0.003, 0.008, long * 0.7),
			"glass",
			{
				at: [x + Math.sign(x) * r * 1.002, 0, (front + back) / 2],
			},
			[1, (long * 0.7) / 0.016 / windowTile],
		);
		kit.add(tube(r * 1.03, r * 1.03, 0.03, sides, false, flat), "accent", {
			at: [x, 0, front + 0.15],
		});
		engine(kit, [x, 0, back + 0.08], r * 0.75);
	}
	const bridges = roll.whole(2, 4);
	for (let k = 0; k < bridges; k++) {
		const z = front + 0.2 + (k / Math.max(1, bridges - 1)) * (long - 0.4);
		kit.add(box(apart * 2, r * 0.5, roll.between(0.04, 0.12)), "plate", {
			at: [0, 0, z],
		});
	}
	kit.add(new SphereGeometry(r * 1.2, 24, 14), "plate", {
		at: [0, r * 0.3, front + 0.12],
	});
	kit.add(
		tube(r * 1.22, r * 1.22, 0.02, 24, true),
		"glass",
		{ at: [0, r * 0.3, front + 0.12] },
		[3, 1 / windowTile],
	);
	// As much machinery on each hull.
	const machinery = roll.whole(10, 20);
	for (const x of [-apart, apart])
		greebles(
			kit,
			roll,
			machinery,
			(_, v) => ({ at: [x, r, front + v * long], up: [0, 1, 0] }) as const,
			0.03,
		);
}
