import { CylinderGeometry, SphereGeometry } from "three";
import type { Dice } from "./dice";
import { box, tube, type Kit } from "./kit";
import { engine, greebles } from "./parts";

/**
 * A freighter: a cab and an engine block on a spine that carries rows of containers, a row of
 * tanks, or one long hold.
 */
export function freighter(kit: Kit, roll: Dice) {
	const style = roll.pick([
		"containers",
		"tanks",
		"hold",
		"rack",
		"ore",
	] as const);
	if (style === "rack" || style === "ore") {
		openFrame(kit, roll, style);
		return style;
	}
	onSpine(kit, roll, style);
	return style;
}

/** A spine with a cab ahead and an engine block aft, carrying containers, tanks or one long hold. */
function onSpine(kit: Kit, roll: Dice, style: "containers" | "tanks" | "hold") {
	const front = -0.7;
	const long = 1.25;
	const back = front + 0.02 + long;
	kit.add(box(0.06, 0.06, 1.5), "dark", { at: [0, 0, 0] });
	const cab = roll.between(0.2, 0.32);
	const cabShape = roll.pick(["box", "round"] as const);
	if (cabShape === "box")
		kit.add(box(cab, cab * 0.8, 0.26), "hull", { at: [0, 0.02, front - 0.18] });
	else
		kit.add(new SphereGeometry(1, 20, 12), "hull", {
			at: [0, 0.02, front - 0.18],
			size: [cab * 0.55, cab * 0.45, 0.17],
		});
	kit.add(tube(cab * 0.5, cab * 0.3, 0.12, 8, false, Math.PI / 8), "hull", {
		at: [0, 0.02, front - 0.37],
	});
	kit.add(
		box(cab * 0.8, cab * 0.18, 0.003),
		"glass",
		{ at: [0, cab * 0.3, front - 0.32] },
		[0.6, 0.2],
	);
	const cargo = ["cargoA", "cargoB", "cargoC", "plate"] as const;
	if (style === "containers") {
		const across = roll.whole(1, 3);
		const stacks = roll.whole(1, 2);
		const length = roll.whole(4, 8);
		const w = 0.42 / across;
		const h = roll.between(0.1, 0.15);
		const d = long / length;
		for (let i = 0; i < across; i++)
			for (let j = 0; j < stacks; j++)
				for (let k = 0; k < length; k++) {
					if (roll.chance(0.1)) continue;
					const x = (i - (across - 1) / 2) * (w + 0.012);
					const y = stacks === 2 ? (j - 0.5) * (h + 0.012) : h * 0.1;
					kit.add(box(w, h, d * 0.94), roll.pick(cargo), {
						at: [x, y, front + 0.02 + (k + 0.5) * d],
					});
				}
	} else if (style === "tanks") {
		const count = roll.whole(3, 6);
		const round = roll.chance(0.5);
		const r = Math.min(0.13, (long / count) * 0.45);
		const finish = roll.pick(["white", "cargoA", "hull"] as const);
		for (let k = 0; k < count; k++) {
			const z = front + 0.02 + ((k + 0.5) / count) * long;
			for (const s of [-1, 1]) {
				if (round)
					kit.add(new SphereGeometry(r, 20, 12), finish, {
						at: [s * (r + 0.03), 0, z],
					});
				else
					kit.add(tube(r * 0.8, r * 0.8, (long / count) * 0.85, 16), finish, {
						at: [s * (r * 0.8 + 0.03), 0, z],
					});
			}
			kit.add(box(0.5, 0.015, 0.015), "dark", { at: [0, 0, z] });
		}
	} else {
		const w = roll.between(0.25, 0.4);
		const h = roll.between(0.18, 0.28);
		kit.add(box(w, h, long * 0.95), roll.pick(cargo), {
			at: [0, 0, front + 0.02 + long / 2],
		});
		const ribs = roll.whole(4, 9);
		for (let k = 0; k <= ribs; k++)
			kit.add(box(w * 1.04, h * 1.04, 0.015), "dark", {
				at: [0, 0, front + 0.02 + long * 0.025 + (k / ribs) * long * 0.95],
			});
		kit.mirrored(() => box(0.004, h * 0.6, long * 0.2), "dark", {
			at: [w / 2 + 0.002, 0, front + long * 0.4],
		});
	}
	const block = roll.between(0.22, 0.32);
	kit.add(box(block, block * 0.8, 0.16), "plate", { at: [0, 0, back + 0.09] });
	const engines = roll.pick([2, 3, 4]);
	for (let k = 0; k < engines; k++) {
		const x =
			engines === 4
				? ((k % 2) - 0.5) * block * 0.5
				: (k - (engines - 1) / 2) * block * 0.36;
		const y = engines === 4 ? (Math.floor(k / 2) - 0.5) * block * 0.4 : 0;
		engine(kit, [x, y, back + 0.24], block * (engines === 4 ? 0.17 : 0.16));
	}
	if (roll.chance(0.6)) {
		const wide = roll.between(0.15, 0.3);
		kit.mirrored(() => box(wide, 0.004, roll.between(0.08, 0.14)), "white", {
			at: [0.24 + wide / 2, 0, back - 0.1],
		});
	}
	greebles(
		kit,
		roll,
		roll.whole(4, 10),
		(u, v) => ({
			at: [(u - 0.5) * cab * 0.8, cab * 0.42, front - 0.25 + v * 0.14],
			up: [0, 1, 0],
		}),
		0.04,
	);
}

/**
 * A tug: a chunky cab, boxy or round, or an open frame with the cab at its front; at its front two
 * or four arms with claws, a broad pusher plate with bumpers, or one long crane; tanks; four
 * thrusters; work lights.
 */
export function tug(kit: Kit, roll: Dice) {
	const style = roll.pick(["box", "ball", "frame"] as const);
	const tool = roll.pick(["arms", "arms", "pusher", "crane"] as const);
	const r = roll.between(0.24, 0.32);
	const squash = roll.between(0.75, 0.95);
	const long = roll.between(0.5, 0.7);
	const flat = Math.PI / 8;
	const body = roll.pick(["accent", "accent", "hull"] as const);
	if (style === "box") {
		kit.add(tube(r, r * 0.9, long, 8, false, flat), body, {
			size: [1, squash, 1],
		});
		kit.add(tube(r * 0.9, r * 0.6, 0.12, 8, false, flat), "hull", {
			at: [0, 0, -long / 2 - 0.06],
			size: [1, squash, 1],
		});
	} else if (style === "ball") {
		kit.add(new SphereGeometry(1, 24, 16), body, {
			size: [r, r * squash, long * 0.6],
		});
		kit.add(tube(r * 0.7, r * 0.7, long * 0.4, 16), "plate", {
			at: [0, 0, long * 0.3],
		});
	} else {
		for (const x of [-1, 1])
			for (const y of [-1, 1])
				kit.add(box(0.03, 0.03, long), "dark", {
					at: [x * r * 0.7, y * r * squash * 0.6, 0],
				});
		for (const z of [-0.5, 0, 0.5])
			kit.add(box(r * 1.4, r * squash * 1.2, 0.025), "plate", {
				at: [0, 0, z * long],
			});
		kit.add(box(r * 0.9, r * squash * 0.8, 0.24), body, {
			at: [0, 0, -long / 2 - 0.08],
		});
		kit.add(new SphereGeometry(r * 0.45, 16, 10), "white", {
			at: [0, 0, 0.05],
		});
	}
	kit.add(
		box(r * 1.05, r * 0.22, 0.003),
		"glass",
		{
			at: [
				0,
				r * squash * 0.25,
				-long / 2 - (style === "frame" ? 0.205 : 0.125),
			],
		},
		[0.5, 0.2],
	);
	const arms = tool === "arms" ? roll.pick([2, 2, 4]) : 0;
	const reach = roll.between(0.3, 0.45);
	const nose = -long / 2 - (style === "frame" ? 0.2 : 0.12);
	if (tool === "pusher") {
		const wide = r * roll.between(1.8, 2.6);
		const high = r * squash * roll.between(1.2, 1.8);
		kit.add(box(0.025, 0.025, reach * 0.5), "dark", {
			at: [r * 0.4, 0, nose - reach * 0.25],
		});
		kit.add(box(0.025, 0.025, reach * 0.5), "dark", {
			at: [-r * 0.4, 0, nose - reach * 0.25],
		});
		kit.add(box(wide, high, 0.04), "plate", {
			at: [0, 0, nose - reach * 0.5 - 0.02],
		});
		const pads = roll.whole(2, 4);
		for (let k = 0; k < pads; k++)
			kit.add(box(wide / pads - 0.02, high * 0.8, 0.03), "dark", {
				at: [
					(k - (pads - 1) / 2) * (wide / pads),
					0,
					nose - reach * 0.5 - 0.055,
				],
			});
	} else if (tool === "crane") {
		// One long boom on top, raised and reaching forwards, with a hook at its end.
		const boom = reach * roll.between(1.4, 2);
		const lift = roll.between(0.15, 0.45);
		const base = r * squash * 0.9;
		kit.add(new SphereGeometry(0.04, 12, 8), "dark", {
			at: [0, base, nose + 0.1],
		});
		kit.add(box(0.035, 0.035, boom), "accent", {
			at: [
				0,
				base + (Math.sin(lift) * boom) / 2,
				nose + 0.1 - (Math.cos(lift) * boom) / 2,
			],
			turn: [lift, 0, 0],
		});
		const tip: [number, number, number] = [
			0,
			base + Math.sin(lift) * boom,
			nose + 0.1 - Math.cos(lift) * boom,
		];
		kit.add(new CylinderGeometry(0.003, 0.003, 0.18, 6), "white", {
			at: [tip[0], tip[1] - 0.09, tip[2]],
		});
		kit.add(box(0.06, 0.03, 0.06), "dark", {
			at: [tip[0], tip[1] - 0.19, tip[2]],
		});
	}
	for (let k = 0; k < arms; k++) {
		const s = k % 2 ? 1 : -1;
		const up = arms === 4 ? (k < 2 ? 1 : -1) : -1;
		const x = s * r * 0.55;
		const y = up * r * squash * 0.55;
		kit.add(box(0.045, 0.045, reach), "dark", {
			at: [x, y, -long / 2 - reach / 2],
		});
		kit.add(box(0.04, 0.04, reach * 0.7), "plate", {
			at: [x - s * 0.04, y - up * 0.03, -long / 2 - reach - reach * 0.3],
			turn: [-up * 0.25, s * 0.25, 0],
		});
		kit.add(box(0.08, 0.02, 0.06), "dark", {
			at: [x - s * 0.08, y - up * 0.06, -long / 2 - reach * 1.65],
		});
	}
	// Tanks on both sides alike, or none.
	const tank =
		style !== "frame" && roll.chance(0.7) ? roll.between(0.08, 0.12) : 0;
	for (const s of [-1, 1]) {
		if (tank)
			kit.add(new SphereGeometry(tank, 16, 10), "plate", {
				at: [s * r * 1.05, -r * squash * 0.35, 0.05],
			});
		kit.add(box(0.025, 0.025, 0.012), "glow", {
			at: [s * r * 0.6, r * squash * 0.55, -long / 2 - 0.1],
		});
	}
	for (let k = 0; k < 4; k++) {
		const x = (k % 2 ? 1 : -1) * r * 0.55;
		const y = (k < 2 ? 1 : -1) * r * squash * 0.5;
		engine(kit, [x, y, long / 2 + 0.12], r * 0.26);
	}
	greebles(
		kit,
		roll,
		roll.whole(8, 18),
		(u, v) => ({
			at: [(u - 0.5) * r, r * squash * Math.cos(flat), (v - 0.5) * long],
			up: [0, 1, 0],
		}),
		0.05,
	);
	return `${style}/${tool}`;
}

/**
 * An open frame of four longerons, with mixed cargo hung inside it, or a great open bin heaped
 * with ore; the cab sits on top at the front.
 */
function openFrame(kit: Kit, roll: Dice, style: "rack" | "ore") {
	const wide = roll.between(0.2, 0.34);
	const high = roll.between(0.14, 0.24);
	const front = -0.75;
	const back = 0.6;
	const long = back - front;
	if (style === "rack") {
		for (const x of [-1, 1])
			for (const y of [-1, 1])
				kit.add(box(0.016, 0.016, long), "dark", {
					at: [(x * wide) / 2, (y * high) / 2, (front + back) / 2],
				});
		const bays = roll.whole(4, 7);
		const cargo = ["cargoA", "cargoB", "cargoC", "white", "plate"] as const;
		for (let k = 0; k <= bays; k++)
			kit.add(box(wide, high, 0.012), "plate", {
				at: [0, 0, front + (k / bays) * long],
			});
		for (let k = 0; k < bays; k++) {
			const z = front + ((k + 0.5) / bays) * long;
			const bay = (long / bays) * 0.8;
			const kind = roll.pick(["box", "tank", "empty", "pair"] as const);
			if (kind === "box")
				kit.add(box(wide * 0.85, high * 0.8, bay), roll.pick(cargo), {
					at: [0, 0, z],
				});
			else if (kind === "tank")
				kit.add(
					tube(
						Math.min(wide, high) * 0.42,
						Math.min(wide, high) * 0.42,
						bay,
						16,
					),
					roll.pick(cargo),
					{
						at: [0, 0, z],
					},
				);
			else if (kind === "pair")
				kit.mirrored(
					() =>
						new SphereGeometry(
							Math.min(wide / 4, high / 2, bay / 2) * 0.9,
							16,
							10,
						),
					"white",
					{
						at: [wide / 4, 0, z],
					},
				);
		}
	} else {
		// The bin: a floor, two walls and the ore heaped in it.
		kit.add(box(wide, 0.02, long), "plate", {
			at: [0, -high / 2, (front + back) / 2],
		});
		kit.mirrored(() => box(0.02, high, long), "accent", {
			at: [wide / 2, 0, (front + back) / 2],
		});
		for (let k = 0; k <= 4; k++)
			kit.mirrored(() => box(0.012, high * 1.05, 0.03), "dark", {
				at: [wide / 2 + 0.012, 0, front + (k / 4) * long],
			});
		const lumps = roll.whole(14, 28);
		const ore = roll.pick(["dark", "cargoA", "plate"] as const);
		for (let k = 0; k < lumps; k++) {
			const size = roll.between(0.03, 0.07);
			// Lumps come in pairs either side of the middle, so the load is even.
			kit.mirrored(() => new SphereGeometry(size, 7, 5), ore, {
				at: [
					roll.between(0.01, wide / 2 - size),
					-high / 2 + size * roll.between(0.6, 1.4),
					front + 0.05 + roll() * (long - 0.1),
				],
				size: [1, roll.between(0.6, 1), roll.between(0.8, 1.3)],
			});
		}
	}
	// The cab on top at the front, and the engines behind.
	const cab = roll.between(0.12, 0.18);
	kit.add(box(wide * 0.7, cab, cab * 1.4), "hull", {
		at: [0, high / 2 + cab / 2, front + cab * 0.7],
	});
	kit.add(
		box(wide * 0.6, cab * 0.3, 0.003),
		"glass",
		{ at: [0, high / 2 + cab * 0.6, front - 0.002] },
		[0.5, 0.2],
	);
	kit.add(box(wide * 0.9, high * 0.9, 0.12), "plate", {
		at: [0, 0, back + 0.06],
	});
	const engines = roll.whole(2, 4);
	for (let k = 0; k < engines; k++)
		engine(
			kit,
			[(k - (engines - 1) / 2) * wide * 0.32, 0, back + 0.2],
			wide * 0.14,
		);
}
