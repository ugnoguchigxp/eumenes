import { CylinderGeometry, SphereGeometry, TorusGeometry } from "three";
import type { Dice } from "./dice";
import { band, box, tube, wheel, type Kit } from "./kit";
import { aroundY, full, windowTile } from "./parts";

type Wheels = "wheel" | "pods" | "double" | "tiers";

/**
 * A space station, turning about its Y axis. Wheels after the stations of spaceflight's designs
 * (one ring, a ring of pods on a truss, two rings, or rings of falling size stacked up the
 * spindle), a thick torus round a sphere, spheres held out on spokes, or an open truss carrying
 * modules and great solar arrays.
 */
export function station(kit: Kit, roll: Dice) {
	const style = roll.pick([
		"wheel",
		"pods",
		"double",
		"tiers",
		"torus",
		"spheres",
		"truss",
	] as const);
	if (style === "torus") torus(kit, roll);
	else if (style === "spheres") spheres(kit, roll);
	else if (style === "truss") truss(kit, roll);
	else wheels(kit, roll, style);
	return style;
}

function wheels(kit: Kit, roll: Dice, style: Wheels) {
	const width = roll.between(0.09, 0.15);
	const height = roll.between(0.07, 0.12);
	const hub = roll.between(0.1, 0.17);
	const gap = roll.between(0.14, 0.24);
	const tiers = roll.whole(2, 3);
	const shrink = roll.between(0.55, 0.78);
	const levels =
		style === "double"
			? [
					{ y: -gap, radius: 1 },
					{ y: gap, radius: 1 },
				]
			: style === "tiers"
				? Array.from({ length: tiers }, (_, k) => ({
						y: (k - (tiers - 1) / 2) * gap * 1.3,
						radius: shrink ** k,
					}))
				: [{ y: 0, radius: 1 }];
	const spokes = roll.pick([3, 4, 5, 6, 8]);
	const collars = roll.whole(4, 10);
	const pods = roll.whole(6, 12);
	const twinSpokes = roll.chance(0.45);
	const start = roll() * full;
	for (const { y, radius } of levels) {
		if (style === "pods") {
			kit.add(
				new TorusGeometry(radius, 0.014, 6, 96).rotateX(Math.PI / 2),
				"dark",
				{
					at: [0, y, 0],
				},
			);
			const long = ((full * radius) / pods) * roll.between(0.45, 0.65);
			for (let k = 0; k < pods; k++) {
				const a = start + (k / pods) * full;
				const pod = height * 0.75;
				const at = aroundY(a, [0, y, radius]);
				kit.add(tube(pod, pod, long, 16), "hull", {
					at,
					turn: [0, a + Math.PI / 2, 0],
				});
				kit.add(
					tube(pod * 1.02, pod * 1.02, long * 0.6, 16, true),
					"glass",
					{
						at,
						turn: [0, a + Math.PI / 2, 0],
					},
					[8 / windowTile, 0.25],
				);
				for (const end of [-1, 1])
					kit.add(tube(pod * 0.85, pod * 0.85, long * 0.08, 16), "plate", {
						at: aroundY(a, [end * long * 0.52, y, radius]),
						turn: [0, a + Math.PI / 2, 0],
					});
			}
		} else {
			kit.add(wheel(radius, width, height, 128), "hull", { at: [0, y, 0] }, [
				Math.round(full * radius * 2.2),
				1,
			]);
			// Two rows of windows round the outside, and a row looking in at the hub.
			const round = Math.round((full * radius) / 0.022 / windowTile);
			kit.add(
				band(radius + width / 2 + 0.002, height * 0.4, 128),
				"glass",
				{
					at: [0, y, 0],
				},
				[round, 2 / windowTile],
			);
			kit.add(
				band(radius - width / 2 - 0.002, height * 0.22, 128),
				"glass",
				{
					at: [0, y, 0],
				},
				[round, 1 / windowTile],
			);
			for (let k = 0; k < collars; k++) {
				const a = start + ((k + 0.5) / collars) * full;
				kit.add(
					box(0.05, height * 1.3, width * 1.3),
					k % 2 ? "plate" : "accent",
					{
						at: aroundY(a, [0, y, radius]),
						turn: [0, a, 0],
					},
				);
			}
		}
		const reach = radius - (style === "pods" ? 0.02 : width / 2) - hub;
		for (let k = 0; k < spokes; k++) {
			const a = start + (k / spokes) * full;
			for (const side of twinSpokes ? [-1, 1] : [0])
				kit.add(tube(0.016, 0.016, reach, 8), "plate", {
					at: aroundY(a, [side * 0.035, y, hub + reach / 2]),
					turn: [0, a, 0],
				});
		}
		kit.add(new CylinderGeometry(hub, hub, height * 1.5, 32), "plate", {
			at: [0, y, 0],
		});
		kit.add(band(hub + 0.002, height * 0.5, 32), "glass", { at: [0, y, 0] }, [
			Math.round((full * hub) / 0.022 / windowTile),
			1 / windowTile,
		]);
	}
	spindle(kit, roll, hub, start + Math.PI / spokes);
}

/**
 * The spindle up the Y axis through a station's hub: modules of different sizes from end to end,
 * docking at the top, a mast and a dish, solar wings below and radiators. `turn` is the way the
 * wings and the dish face round the axis.
 */
function spindle(kit: Kit, roll: Dice, hub: number, turn: number) {
	// The spindle: modules of different sizes from end to end.
	const up = roll.between(0.3, 0.75);
	const down = roll.between(0.35, 0.9);
	let y = -down;
	let turnOf = 0;
	while (y < up) {
		const long = Math.min(up - y, roll.between(0.07, 0.2));
		const r = roll.between(0.035, hub * 0.8);
		kit.add(
			new CylinderGeometry(r, r, long, 24),
			turnOf % 2 ? "plate" : "hull",
			{
				at: [0, y + long / 2, 0],
			},
		);
		if (roll.chance(0.35))
			kit.add(
				band(r + 0.002, long * 0.4, 24),
				"glass",
				{ at: [0, y + long / 2, 0] },
				[
					Math.round((full * r) / 0.022 / windowTile) || 1,
					(long * 0.4) / 0.022 / windowTile,
				],
			);
		kit.add(new CylinderGeometry(r * 0.6, r * 0.6, 0.02, 16), "dark", {
			at: [0, y + long + 0.01, 0],
		});
		y += long + 0.02;
		turnOf++;
	}
	// Docking at the top, a mast and a dish.
	kit.add(new TorusGeometry(0.05, 0.012, 8, 32).rotateX(Math.PI / 2), "dark", {
		at: [0, up + 0.02, 0],
	});
	kit.add(
		new CylinderGeometry(0.004, 0.004, roll.between(0.15, 0.3), 6),
		"white",
		{
			at: [0.03, up + 0.12, 0],
		},
	);
	// The dish leans out from the spindle first, then turns round it with its mount.
	kit.add(
		new CylinderGeometry(0.07, 0.006, 0.03, 20, 1, true).rotateX(Math.PI / 2.4),
		"white",
		{ at: aroundY(turn, [0, up - 0.08, 0.13]), turn: [0, turn, 0] },
	);
	kit.add(box(0.012, 0.012, 0.012), "glow", { at: [0, up + 0.05, 0] });
	kit.add(box(0.012, 0.012, 0.012), "glow", { at: [0, -down - 0.02, 0] });
	// Solar wings, in pairs across the spindle below the ring.
	const wings = roll.chance(0.85) ? roll.whole(1, 2) : 0;
	for (let i = 0; i < wings; i++) {
		const at = -down * (0.35 + 0.45 * (i / Math.max(1, wings - 1 || 1))) - 0.04;
		const a = turn + (i * Math.PI) / 2;
		const span = roll.between(0.4, 0.75);
		const panels = roll.whole(2, 4);
		const deep = roll.between(0.1, 0.18);
		for (const side of [-1, 1]) {
			kit.add(tube(0.006, 0.006, span, 6), "white", {
				at: aroundY(a, [0, at, side * (span / 2 + 0.04)]),
				turn: [0, a, 0],
			});
			for (let p = 0; p < panels; p++) {
				const along = 0.06 + ((p + 0.5) / panels) * span;
				for (const lean of [-1, 1])
					kit.add(box(deep, 0.004, (span / panels) * 0.92), "solar", {
						at: aroundY(a, [lean * (deep / 2 + 0.008), at, side * along]),
						turn: [0, a, 0],
					});
			}
		}
	}
	if (roll.chance(0.55)) {
		const a = turn + Math.PI / 2;
		for (const side of [-1, 1])
			kit.add(box(0.004, 0.22, 0.1), "white", {
				at: aroundY(a, [0, up * 0.5, side * 0.09]),
				turn: [0, a, 0],
			});
	}
}

/** A thick torus, after the Stanford torus: a sphere at its hub, spokes, windows round it. */
function torus(kit: Kit, roll: Dice) {
	const thick = roll.between(0.1, 0.19);
	const radius = 1 - thick;
	const hub = roll.between(0.14, 0.24);
	const spokes = roll.pick([3, 4, 6]);
	const start = roll() * full;
	kit.add(
		new TorusGeometry(radius, thick, 24, 128).rotateX(Math.PI / 2),
		"hull",
		{},
		[Math.round(full * radius * 2.2), 3],
	);
	const round = Math.round((full * radius) / 0.022 / windowTile);
	for (const lift of roll.chance(0.5) ? [0] : [-thick * 0.45, thick * 0.45])
		kit.add(
			band(
				radius + Math.sqrt(thick * thick - lift * lift) + 0.003,
				thick * 0.22,
				128,
			),
			"glass",
			{ at: [0, lift, 0] },
			[round, 2 / windowTile],
		);
	// Ribs round the tube, where its sections are joined.
	const ribs = roll.whole(6, 16);
	for (let k = 0; k < ribs; k++) {
		const a = start + (k / ribs) * full;
		kit.add(
			new TorusGeometry(thick * 1.03, 0.012, 6, 32),
			k % 3 ? "plate" : "accent",
			{
				at: aroundY(a, [0, 0, radius]),
				turn: [0, a + Math.PI / 2, 0],
			},
		);
	}
	kit.add(new SphereGeometry(hub, 32, 20), "plate", {});
	kit.add(band(hub * 1.01, hub * 0.25, 32), "glass", {}, [
		Math.round((full * hub) / 0.022 / windowTile),
		1 / windowTile,
	]);
	const reach = radius - thick - hub + 0.02;
	const elevator = roll.between(0.025, 0.045);
	for (let k = 0; k < spokes; k++) {
		const a = start + (k / spokes) * full;
		kit.add(tube(elevator, elevator, reach, 12), "hull", {
			at: aroundY(a, [0, 0, hub + reach / 2 - 0.01]),
			turn: [0, a, 0],
		});
	}
	// A ring of mirrors over the torus, as the design's shield and light.
	if (roll.chance(0.45))
		kit.add(wheel(radius, thick * 1.6, 0.008, 96), "mirror", {
			at: [0, thick * 2.2, 0],
		});
	spindle(kit, roll, hub * 0.7, start + Math.PI / spokes);
}

/** Spheres held out on spokes round a central sphere, sometimes linked by a ring of cable. */
function spheres(kit: Kit, roll: Dice) {
	const count = roll.whole(3, 8);
	const r = roll.between(0.08, 0.17);
	const reach = 1 - r;
	const hub = roll.between(0.15, 0.25);
	const start = roll() * full;
	const finish = roll.pick(["hull", "accent", "plate"] as const);
	kit.add(new SphereGeometry(hub, 32, 20), "hull", {});
	kit.add(band(hub * 1.01, hub * 0.3, 32), "glass", {}, [
		Math.round((full * hub) / 0.022 / windowTile),
		2 / windowTile,
	]);
	for (let k = 0; k < count; k++) {
		const a = start + (k / count) * full;
		const at = aroundY(a, [0, 0, reach]);
		kit.add(new SphereGeometry(r, 24, 16), finish, { at });
		kit.add(band(r * 1.01, r * 0.3, 24), "glass", { at }, [
			Math.round((full * r) / 0.022 / windowTile) || 1,
			2 / windowTile,
		]);
		kit.add(
			new TorusGeometry(r * 1.05, 0.008, 6, 32).rotateX(Math.PI / 2),
			"dark",
			{ at },
		);
		const long = reach - r - hub + 0.02;
		kit.add(tube(0.018, 0.018, long, 8), "plate", {
			at: aroundY(a, [0, 0, hub + long / 2 - 0.01]),
			turn: [0, a, 0],
		});
	}
	if (roll.chance(0.5))
		kit.add(
			new TorusGeometry(reach, 0.008, 6, 128).rotateX(Math.PI / 2),
			"dark",
			{},
		);
	spindle(kit, roll, hub * 0.6, start + Math.PI / count);
}

/**
 * An open truss across the station, modules clustered at its middle, and great solar arrays at
 * both ends, after the stations that are built in orbit piece by piece.
 */
function truss(kit: Kit, roll: Dice) {
	const half = 1;
	const deep = roll.between(0.035, 0.06);
	for (const z of [-deep, deep])
		for (const y of [-deep, deep])
			kit.add(box(half * 2, 0.012, 0.012), "dark", { at: [0, y, z] });
	const bays = roll.whole(10, 18);
	for (let k = 0; k <= bays; k++) {
		const x = -half + (k / bays) * half * 2;
		kit.add(box(0.01, deep * 2, deep * 2), "plate", { at: [x, 0, 0] });
	}
	// The modules: cylinders along the way of flight and across it, with nodes between.
	const modules = roll.whole(3, 6);
	let z = -roll.between(0.3, 0.5);
	for (let k = 0; k < modules; k++) {
		const long = roll.between(0.12, 0.25);
		const r = roll.between(0.045, 0.08);
		kit.add(tube(r, r, long, 16), k % 2 ? "hull" : "plate", {
			at: [0, -deep - r, z + long / 2],
		});
		if (roll.chance(0.5))
			kit.add(
				tube(r * 1.02, r * 1.02, long * 0.5, 16, true),
				"glass",
				{
					at: [0, -deep - r, z + long / 2],
				},
				[1, 1 / windowTile],
			);
		kit.add(new SphereGeometry(r * 0.9, 16, 10), "plate", {
			at: [0, -deep - r, z + long + 0.03],
		});
		z += long + 0.06;
	}
	for (const side of [-1, 1])
		if (roll.chance(0.7)) {
			const long = roll.between(0.15, 0.3);
			const r = roll.between(0.04, 0.06);
			kit.add(tube(r, r, long, 16), "hull", {
				at: [side * (0.12 + long / 2), -deep - r, 0],
				turn: [0, Math.PI / 2, 0],
			});
		}
	// Solar arrays at both ends, one or two pairs each side, reaching forwards and back.
	const pairs = roll.whole(1, 2);
	const wing = roll.between(0.35, 0.6);
	const wide = roll.between(0.08, 0.14);
	for (const side of [-1, 1])
		for (let p = 0; p < pairs; p++) {
			const x = side * (half - 0.06 - p * (wide + 0.04));
			for (const way of [-1, 1]) {
				kit.add(box(wide, 0.004, wing), "solar", {
					at: [x, 0, way * (deep + wing / 2 + 0.02)],
				});
				kit.add(box(0.006, 0.006, wing), "white", {
					at: [x, 0.004, way * (deep + wing / 2 + 0.02)],
				});
			}
		}
	// Radiators hanging below the truss.
	const radiators = roll.whole(1, 3);
	for (let k = 0; k < radiators; k++) {
		const x = (k - (radiators - 1) / 2) * 0.28;
		kit.add(box(0.12, 0.25, 0.004), "white", { at: [x, -deep - 0.18, -0.05] });
	}
	kit.add(box(0.012, 0.012, 0.012), "glow", { at: [half, 0, 0] });
	kit.add(box(0.012, 0.012, 0.012), "glow", { at: [-half, 0, 0] });
}
