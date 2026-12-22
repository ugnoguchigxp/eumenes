import { CylinderGeometry, SphereGeometry, TorusGeometry } from "three";
import type { Dice } from "./dice";
import { box, tube, wheel, type Kit } from "./kit";
import { aroundZ, full, windowTile, type Point } from "./parts";

/**
 * A space colony, after the designs for living in space: an O'Neill cylinder with strips of land
 * and windows and the mirrors that light them, a pair of such cylinders, a Bernal sphere with its
 * farming rings, a Stanford torus, several cylinders bundled round a spine, or a short wide disc
 * after the Kalpana design. The long axis is the way of flight.
 */
export function colony(kit: Kit, roll: Dice) {
	const style = roll.pick([
		"cylinder",
		"twin",
		"sphere",
		"torus",
		"bundle",
		"disc",
	] as const);
	if (style === "sphere") bernal(kit, roll);
	else if (style === "torus") stanford(kit, roll);
	else if (style === "bundle") bundle(kit, roll);
	else if (style === "disc") kalpana(kit, roll);
	else oneill(kit, roll, style === "twin");
	return style;
}

function oneill(kit: Kit, roll: Dice, twin: boolean) {
	const r = twin ? roll.between(0.14, 0.19) : roll.between(0.2, 0.3);
	const length = twin ? 1.7 : 2;
	const gap = roll.between(0.08, 0.16);
	const strips = roll.pick([3, 3, 4]);
	const opened = roll.between(0.18, 0.4);
	const ribs = roll.whole(5, 12);
	const farm = roll.between(1.5, 2.1);
	const farmPods = roll.whole(12, 22);
	const twist = roll() * full;
	for (const x of twin ? [-(r + gap), r + gap] : [0]) {
		const sector = full / (strips * 2);
		for (let k = 0; k < strips * 2; k++) {
			const from = twist + k * sector;
			const land = k % 2 === 0;
			kit.add(
				tube(r, r, length, 10, true, from, sector),
				land ? "hull" : "green",
				{ at: [x, 0, 0] },
				land ? "box" : [1, length / (r * sector)],
			);
			if (land) continue;
			// The mirror over this window, hinged at the back and opened outwards.
			const middle = from + sector / 2;
			// Where the tube's own angle 0 points (down, −Y) and which way it turns.
			const out: Point = [Math.sin(middle), -Math.cos(middle), 0];
			const lift = (length / 2) * Math.sin(opened);
			const back = (length / 2) * (1 - Math.cos(opened));
			kit.add(
				box(2 * r * Math.sin(sector / 2) * 1.05, 0.006, length * 0.98),
				"mirror",
				{
					at: [x + out[0] * (r + lift), out[1] * (r + lift), back],
					turn: [opened, 0, middle + Math.PI],
				},
			);
		}
		for (let k = 0; k < ribs; k++)
			kit.add(new TorusGeometry(r * 1.01, 0.008, 6, 48), "dark", {
				at: [x, 0, -length / 2 + ((k + 0.5) / ribs) * length],
			});
		// The front: a low dome and the docking spindle.
		kit.add(
			new SphereGeometry(r, 32, 12, 0, full, 0, Math.PI / 2).rotateX(
				-Math.PI / 2,
			),
			"plate",
			{ at: [x, 0, -length / 2], size: [1, 1, 0.35] },
		);
		kit.add(tube(0.035, 0.03, 0.22, 12), "hull", {
			at: [x, 0, -length / 2 - r * 0.35 - 0.09],
		});
		kit.add(box(0.014, 0.014, 0.014), "glow", {
			at: [x, 0, -length / 2 - r * 0.35 - 0.21],
		});
		// The back: the end cap, and the ring of farms round it.
		kit.add(tube(r * 0.7, r, 0.08, 32), "plate", {
			at: [x, 0, length / 2 + 0.04],
		});
		if (!twin) {
			const ring = r * farm;
			kit.add(new TorusGeometry(ring, 0.012, 6, 96), "plate", {
				at: [x, 0, length / 2 + 0.12],
			});
			for (let k = 0; k < farmPods; k++) {
				const a = (k / farmPods) * full;
				const at = aroundZ(a, [ring, 0, length / 2 + 0.12]);
				kit.add(
					new TorusGeometry(0.032, 0.012, 8, 16),
					"green",
					{
						at: [at[0] + x, at[1], at[2]],
						turn: [0, 0, a],
					},
					[1, 1],
				);
			}
			for (let k = 0; k < 4; k++) {
				const a = (k / 4) * full + Math.PI / 4;
				const mid = aroundZ(a, [(r * 0.7 + ring) / 2, 0, length / 2 + 0.1]);
				kit.add(box(ring - r * 0.7, 0.012, 0.012), "dark", {
					at: [mid[0] + x, mid[1], mid[2]],
					turn: [0, 0, a],
				});
			}
		}
	}
	if (twin)
		for (const z of [-length * 0.42, length * 0.42])
			kit.add(box(2 * gap, 0.03, 0.05), "dark", { at: [0, 0, z] });
}

function bernal(kit: Kit, roll: Dice) {
	const r = roll.between(0.4, 0.52);
	const farms = roll.whole(3, 6);
	const farm = roll.between(0.2, 0.32);
	const spacing = roll.between(0.08, 0.11);
	kit.add(new SphereGeometry(r, 48, 24).rotateX(Math.PI / 2), "hull", {});
	kit.add(
		new SphereGeometry(
			r * 1.004,
			64,
			4,
			0,
			full,
			Math.PI / 2 - 0.2,
			0.4,
		).rotateX(Math.PI / 2),
		"glass",
		{},
		[
			Math.round((full * r) / 0.022 / windowTile),
			(0.4 * r) / 0.022 / windowTile,
		],
	);
	for (let k = 0; k < 8; k++)
		kit.add(new TorusGeometry(r * 1.005, 0.006, 6, 64), "dark", {
			turn: [0, (k / 8) * Math.PI, 0],
		});
	kit.add(tube(0.05, 0.05, 2 * (r + farms * spacing + 0.12), 16), "plate", {});
	for (const side of [-1, 1])
		for (let k = 0; k < farms; k++) {
			const z = side * (r + 0.05 + k * spacing);
			kit.add(
				new TorusGeometry(farm, 0.03, 12, 48),
				"green",
				{ at: [0, 0, z] },
				[12, 1],
			);
			for (let s = 0; s < 4; s++)
				kit.add(box(farm, 0.01, 0.01), "dark", {
					at: [0, 0, z],
					turn: [0, 0, (s * Math.PI) / 4],
				});
		}
	const end = r + farms * spacing + 0.12;
	kit.add(
		new CylinderGeometry(0.14, 0.01, 0.05, 24, 1, true).rotateX(Math.PI / 2),
		"white",
		{
			at: [0, 0, end + 0.02],
		},
	);
	kit.add(box(0.014, 0.014, 0.014), "glow", { at: [0, 0, -end - 0.02] });
}

/** A Stanford torus seen edge on as it flies: a wide ring of windows round a hub, its mirror. */
function stanford(kit: Kit, roll: Dice) {
	const thick = roll.between(0.12, 0.2);
	const radius = 1 - thick;
	const hub = roll.between(0.12, 0.2);
	const spokes = roll.pick([3, 4, 6]);
	const start = roll() * full;
	kit.add(new TorusGeometry(radius, thick, 24, 128), "hull", {}, [
		Math.round(full * radius * 2.2),
		3,
	]);
	// The windows face in towards the hub, with the land behind them.
	kit.add(
		new TorusGeometry(radius, thick * 1.01, 12, 128, full),
		"green",
		{ size: [1, 1, 0.55] },
		[Math.round((full * radius) / (thick * 2)), 1],
	);
	kit.add(new SphereGeometry(hub, 32, 20), "plate", {});
	for (let k = 0; k < spokes; k++) {
		const a = start + (k / spokes) * full;
		const long = radius - thick - hub + 0.02;
		kit.add(tube(0.03, 0.03, long, 12), "hull", {
			at: aroundZ(a, [hub + long / 2 - 0.01, 0, 0]),
			turn: [0, Math.PI / 2, a],
		});
	}
	// The shield of mirrors hung in front, turned to send the light in.
	kit.add(wheel(radius, thick * 2.4, 0.01, 96).rotateX(Math.PI / 2), "mirror", {
		at: [0, 0, -thick * 3],
		turn: [roll.between(-0.2, 0.2), 0, 0],
	});
	kit.add(tube(0.03, 0.03, thick * 3, 12), "dark", {
		at: [0, 0, -thick * 1.5],
	});
	kit.add(box(0.014, 0.014, 0.014), "glow", { at: [0, 0, thick * 0.6 + hub] });
}

/** Several shorter cylinders bundled round a docking spine, each with its windows. */
function bundle(kit: Kit, roll: Dice) {
	const count = roll.whole(3, 6);
	const r = roll.between(0.1, 0.16);
	const out = r / Math.sin(Math.PI / count) + 0.04;
	const length = roll.between(1.4, 1.9);
	const start = roll() * full;
	for (let k = 0; k < count; k++) {
		const a = start + (k / count) * full;
		const [x, y] = aroundZ(a, [out, 0, 0]);
		const strips = 3;
		for (let s = 0; s < strips * 2; s++) {
			const sector = full / (strips * 2);
			kit.add(
				tube(r, r, length, 8, true, s * sector, sector),
				s % 2 ? "green" : "hull",
				{ at: [x, y, 0] },
				s % 2 ? [1, length / (r * sector)] : "box",
			);
		}
		for (const end of [-1, 1])
			kit.add(
				new SphereGeometry(r, 24, 12, 0, full, 0, Math.PI / 2).rotateX(
					(end * Math.PI) / 2,
				),
				"plate",
				{
					at: [x, y, (end * length) / 2],
					size: [1, 1, 0.4],
				},
			);
		for (let rib = 1; rib < 6; rib++)
			kit.add(new TorusGeometry(r * 1.01, 0.006, 6, 32), "dark", {
				at: [x, y, -length / 2 + (rib / 6) * length],
			});
	}
	kit.add(tube(0.05, 0.05, length + 0.3, 16), "plate", {});
	for (const z of [-length * 0.45, 0, length * 0.45])
		kit.add(new TorusGeometry(out, 0.012, 6, 64), "dark", { at: [0, 0, z] });
	kit.add(box(0.014, 0.014, 0.014), "glow", { at: [0, 0, -length / 2 - 0.16] });
	kit.add(
		new CylinderGeometry(0.2, 0.01, 0.06, 24, 1, true).rotateX(Math.PI / 2),
		"white",
		{
			at: [0, 0, length / 2 + 0.17],
		},
	);
}

/** A short wide cylinder spinning about the way of flight, after the Kalpana design. */
function kalpana(kit: Kit, roll: Dice) {
	const r = 1;
	const long = roll.between(0.3, 0.6);
	kit.add(tube(r, r, long, 64, true), "hull", {}, [Math.round(full * 2.2), 1]);
	const rows = roll.whole(2, 5);
	for (let row = 0; row < rows; row++)
		kit.add(
			tube(r * 1.004, r * 1.004, long * 0.12, 64, true),
			"glass",
			{
				at: [0, 0, ((row - (rows - 1) / 2) * long * 0.8) / rows],
			},
			[Math.round((full * r) / 0.022 / windowTile), 1 / windowTile],
		);
	// Its ends: flat walls with farms showing through a ring of windows.
	for (const end of [-1, 1]) {
		kit.add(wheel(r * 0.62, r * 0.76, 0.01, 96).rotateX(Math.PI / 2), "plate", {
			at: [0, 0, (end * long) / 2],
		});
		kit.add(
			wheel(r * 0.13, r * 0.26, 0.012, 64).rotateX(Math.PI / 2),
			"green",
			{
				at: [0, 0, (end * long) / 2],
			},
			[6, 1],
		);
		// Rings and beams across the wall: it is built, not a flat lid.
		const rings = roll.whole(2, 4);
		for (let k = 1; k <= rings; k++)
			kit.add(
				new TorusGeometry(r * (0.26 + (0.7 * k) / (rings + 1)), 0.008, 6, 96),
				"dark",
				{
					at: [0, 0, (end * long) / 2 + end * 0.006],
				},
			);
		const beams = roll.pick([6, 8, 12]);
		for (let k = 0; k < beams; k++) {
			const a = (k / beams) * full;
			kit.add(box(r * 0.7, 0.014, 0.012), k % 2 ? "plate" : "accent", {
				at: aroundZ(a, [r * 0.61, 0, (end * long) / 2 + end * 0.008]),
				turn: [0, 0, a],
			});
		}
	}
	const ribs = roll.whole(8, 20);
	for (let k = 0; k < ribs; k++)
		kit.add(box(0.03, 0.02, long * 1.02), "dark", {
			at: aroundZ((k / ribs) * full, [r * 1.01, 0, 0]),
			turn: [0, 0, (k / ribs) * full],
		});
	kit.add(tube(0.06, 0.06, long + 0.5, 16), "plate", {});
	kit.add(box(0.014, 0.014, 0.014), "glow", { at: [0, 0, -long / 2 - 0.26] });
	if (roll.chance(0.6))
		for (const side of [-1, 1])
			kit.add(box(0.5, 0.005, 0.18), "solar", {
				at: [side * 0.3, 0, long / 2 + 0.22],
			});
}
