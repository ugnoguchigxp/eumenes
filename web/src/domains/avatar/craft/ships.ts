import { SphereGeometry } from "three";
import type { Dice } from "./dice";
import { box, tube, type Kit } from "./kit";
import { engine, full, plate, windowTile } from "./parts";

/** An outline from the root of a wing (x = 0, from `front` to `back`) out to its tip. */
export function wing(
	roll: Dice,
	style: "delta" | "swept" | "straight" | "stub",
	span: number,
	chord: number,
): [number, number][] {
	if (style === "delta")
		return [
			[0, 0],
			[span, chord * roll.between(0.8, 0.95)],
			[span, chord],
			[0, chord],
		];
	if (style === "swept") {
		const back = roll.between(0.4, 0.7) * chord;
		const tip = roll.between(0.2, 0.35) * chord;
		return [
			[0, 0],
			[span, back],
			[span, back + tip],
			[0, chord],
		];
	}
	if (style === "straight")
		return [
			[0, chord * 0.2],
			[span, chord * 0.3],
			[span, chord * 0.6],
			[0, chord * 0.8],
		];
	return [
		[0, chord * 0.3],
		[span * 0.45, chord * 0.6],
		[span * 0.45, chord * 0.85],
		[0, chord],
	];
}

/** The plain flank of a body whose section has this many sides: a face or an edge. */
export function flank(sides: number) {
	return sides % 4 === 0 ? Math.cos(Math.PI / sides) : 1;
}

/**
 * A shuttle: a winged fuselage, a wingless lifting body, or a slim body between two engine pods.
 */
export function shuttle(kit: Kit, roll: Dice) {
	const style = roll.pick(["winged", "winged", "lifting", "podded"] as const);
	if (style === "lifting") lifting(kit, roll);
	else if (style === "podded") podded(kit, roll);
	else return `winged/${winged(kit, roll)}`;
	return style;
}

/**
 * A fuselage of six to twelve sides with a nose, a canopy and a row of windows; delta, swept,
 * straight or stub wings; one or two fins; one to three engines; sometimes a pod on its back.
 */
function winged(kit: Kit, roll: Dice) {
	const sides = roll.pick([6, 8, 12]);
	const flat = Math.PI / sides;
	const r = roll.between(0.15, 0.23);
	const squash = roll.between(0.6, 0.9);
	const long = roll.between(1, 1.35);
	const nose = roll.between(0.3, 0.55);
	const back = 0.85;
	const front = back - long;
	const side = r * flank(sides);
	kit.add(tube(r, r * roll.between(0.8, 1), long, sides, false, flat), "hull", {
		at: [0, 0, (front + back) / 2],
		size: [1, squash, 1],
	});
	kit.add(
		tube(r * 0.9, r * roll.between(0.1, 0.35), nose, sides, false, flat),
		"hull",
		{
			at: [0, 0, front - nose / 2],
			size: [1, squash, 1],
		},
	);
	kit.add(
		box(r * 0.95, r * 0.25 * squash, nose * 0.45),
		"glass",
		{
			at: [0, r * squash * 0.55, front - nose * 0.1],
			turn: [-0.35, 0, 0],
		},
		[0.3, 0.2],
	);
	for (const s of [-1, 1])
		kit.add(
			box(0.003, 0.03, long * 0.55),
			"glass",
			{
				at: [
					s * side * 1.01,
					r * squash * 0.15,
					(front + back) / 2 - long * 0.1,
				],
			},
			[1, (long * 0.55) / 0.05 / windowTile],
		);
	const style = roll.pick(["delta", "swept", "straight", "stub"] as const);
	const span = roll.between(0.45, 0.85);
	const chord = long * roll.between(0.45, 0.7);
	const low = roll.pick([-0.35, -0.1, 0.2]);
	const finish = roll.pick(["plate", "hull", "accent"] as const);
	kit.mirrored(() => plate(wing(roll, style, span, chord), 0.03), finish, {
		at: [side * 0.7, r * squash * low, back - chord - 0.05],
		turn: [0, 0, roll.between(-0.1, 0.12)],
	});
	if (style === "stub")
		kit.mirrored(
			() =>
				plate(
					[
						[0, 0],
						[0.18, chord * 0.2],
						[0.18, chord * 0.4],
						[0, chord * 0.5],
					],
					0.015,
				),
			"accent",
			{
				at: [side * 0.7 + span * 0.45, r * squash * low, back - chord * 0.55],
				turn: [0, 0, Math.PI / 2],
			},
		);
	const fins = roll.pick([1, 1, 2]);
	const fin = (): [number, number][] => [
		[0, 0],
		[0.32, chord * 0.55],
		[0.32, chord * 0.8],
		[0, chord * 0.75],
	];
	if (fins === 1)
		kit.add(plate(fin(), 0.02), "accent", {
			at: [0, r * squash * 0.8, back - chord * 0.75],
			turn: [0, 0, Math.PI / 2],
		});
	else
		kit.mirrored(() => plate(fin(), 0.02), "accent", {
			at: [side * 0.55, r * squash * 0.7, back - chord * 0.75],
			turn: [0, 0, Math.PI / 2 - 0.35],
		});
	kit.mirrored(() => box(0.004, r * squash * 0.12, long * 0.7), "accent", {
		at: [side * 1.012, -r * squash * 0.25, (front + back) / 2],
	});
	if (roll.chance(0.35))
		kit.add(
			box(r * 1.1, r * 0.5, long * 0.45),
			roll.pick(["cargoA", "plate"] as const),
			{
				at: [0, r * squash + r * 0.25, (front + back) / 2 + long * 0.1],
			},
		);
	const engines = roll.whole(1, 3);
	const er = r * (engines === 1 ? 0.7 : engines === 3 ? 0.42 : 0.5);
	for (let k = 0; k < engines; k++) {
		const x =
			engines === 1
				? 0
				: engines === 3
					? (k - 1) * er * 2.1
					: (k - 0.5) * er * 2.3;
		engine(kit, [x, engines === 3 && k === 1 ? er * 0.8 : 0, back + 0.1], er);
	}
	return style;
}

/** A wide, flat lifting body without wings: its shape carries it; two fins lean outwards. */
function lifting(kit: Kit, roll: Dice) {
	const r = roll.between(0.22, 0.3);
	const squash = roll.between(0.3, 0.45);
	const wide = roll.between(1.3, 1.8);
	const back = 0.85;
	kit.add(tube(r, r * 0.25, 1.65, 8, false, Math.PI / 8), "hull", {
		at: [0, 0, back - 0.825],
		size: [wide, squash, 1],
	});
	kit.add(
		new SphereGeometry(1, 16, 10),
		"glass",
		{
			at: [0, r * squash * 0.7, -0.35],
			size: [r * 0.5, r * 0.25, 0.22],
		},
		[0.3, 0.2],
	);
	const lean = roll.between(0.2, 0.6);
	kit.mirrored(
		() =>
			plate(
				[
					[0, 0],
					[0.3, 0.3],
					[0.3, 0.45],
					[0, 0.5],
				],
				0.018,
			),
		"accent",
		{
			at: [r * wide * 0.75, r * squash * 0.3, back - 0.5],
			turn: [0, 0, Math.PI / 2 - lean],
		},
	);
	kit.mirrored(() => box(0.004, r * squash * 0.15, 1.1), "accent", {
		at: [r * wide * Math.cos(Math.PI / 8) * 1.01, 0, back - 0.65],
	});
	const engines = roll.whole(2, 3);
	for (let k = 0; k < engines; k++)
		engine(kit, [(k - (engines - 1) / 2) * r * 0.75, 0, back + 0.07], r * 0.3);
}

/** A slim body between two engine pods on pylons, with canards at its nose. */
function podded(kit: Kit, roll: Dice) {
	const r = roll.between(0.1, 0.15);
	const sides = roll.pick([6, 8, 12]);
	const back = 0.8;
	kit.add(tube(r, r * 0.2, 1.7, sides, false, Math.PI / sides), "hull", {
		at: [0, 0, back - 0.85],
	});
	kit.add(
		box(r * 1.2, r * 0.3, 0.3),
		"glass",
		{ at: [0, r * 0.7, -0.45], turn: [-0.2, 0, 0] },
		[0.3, 0.2],
	);
	const out = roll.between(0.3, 0.5);
	const pod = roll.between(0.06, 0.1);
	const long = roll.between(0.55, 0.9);
	const low = roll.pick([-1, 0, 1]) * r * 0.5;
	kit.mirrored(() => tube(pod, pod * 0.8, long, 16), "plate", {
		at: [out, low, back - long / 2],
	});
	kit.mirrored(() => tube(pod * 1.05, pod * 1.05, 0.04, 16), "accent", {
		at: [out, low, back - long * 0.7],
	});
	kit.mirrored(() => box(out - r * 0.8, 0.015, long * 0.4), "dark", {
		at: [(out + r * 0.8) / 2, low / 2, back - long * 0.4],
	});
	for (const s of [-1, 1]) engine(kit, [s * out, low, back + 0.05], pod * 0.85);
	kit.mirrored(
		() =>
			plate(
				[
					[0, 0],
					[0.12, 0.06],
					[0.12, 0.12],
					[0, 0.16],
				],
				0.012,
			),
		"accent",
		{
			at: [r * 0.6, 0, -0.6],
		},
	);
}

/**
 * A courier, built for speed: a low wedge with wings, a pair of booms joined by one wing, a long
 * needle with canards and three fins round a single engine, a body inside a ring wing, or a dart
 * with its wings swept forwards.
 */
export function courier(kit: Kit, roll: Dice) {
	const style = roll.pick([
		"wedge",
		"booms",
		"needle",
		"ring",
		"dart",
	] as const);
	if (style === "ring" || style === "dart") swift(kit, roll, style);
	else classic(kit, roll, style);
	return style;
}

function classic(kit: Kit, roll: Dice, style: "wedge" | "booms" | "needle") {
	const back = 0.8;
	if (style === "needle") {
		const r = roll.between(0.08, 0.12);
		const sides = roll.pick([6, 8, 12]);
		kit.add(tube(r, r * 0.05, 1.6, sides, false, Math.PI / sides), "hull", {
			at: [0, 0, back - 0.8],
		});
		kit.add(
			new SphereGeometry(1, 16, 10),
			"glass",
			{
				at: [0, r * 0.7, -0.25],
				size: [r * 0.5, r * 0.4, 0.22],
			},
			[0.2, 0.2],
		);
		const fins = 3;
		const span = roll.between(0.22, 0.35);
		const start = roll.pick([0, Math.PI / 3]);
		for (let k = 0; k < fins; k++) {
			const a = start + (k / fins) * full + Math.PI / 2;
			kit.add(
				plate(
					[
						[0, 0],
						[span, 0.25],
						[span, 0.36],
						[0, 0.42],
					],
					0.016,
				),
				"accent",
				{
					at: [Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, back - 0.44],
					turn: [0, 0, a],
				},
			);
		}
		if (roll.chance(0.6))
			kit.mirrored(
				() =>
					plate(
						[
							[0, 0],
							[0.12, 0.08],
							[0.12, 0.12],
							[0, 0.18],
						],
						0.01,
					),
				"accent",
				{
					at: [r * 0.6, 0, -0.55],
				},
			);
		engine(kit, [0, 0, back + 0.1], r * 1.1);
		return;
	}
	if (style === "booms") {
		const out = roll.between(0.25, 0.4);
		const long = roll.between(0.9, 1.3);
		const pod = roll.between(0.08, 0.11);
		kit.add(tube(pod, pod * 0.3, 0.9, 8, false, Math.PI / 8), "hull", {
			at: [0, 0, back - 0.75],
		});
		kit.add(
			new SphereGeometry(1, 16, 10),
			"glass",
			{
				at: [0, pod * 0.6, -0.4],
				size: [pod * 0.6, pod * 0.5, 0.18],
			},
			[0.2, 0.2],
		);
		kit.mirrored(() => tube(0.045, 0.025, long, 8), "accent", {
			at: [out, 0, back - long / 2],
		});
		kit.add(
			plate(
				[
					[-out, 0],
					[out, 0],
					[out, 0.3],
					[-out, 0.3],
				],
				0.02,
			),
			"plate",
			{
				at: [0, 0, back - 0.45],
			},
		);
		for (const s of [-1, 1]) engine(kit, [s * out, 0, back + 0.04], 0.05);
		engine(kit, [0, 0, back - 0.22], pod * 0.75);
		return;
	}
	const r = roll.between(0.13, 0.18);
	const squash = roll.between(0.35, 0.5);
	const sides = roll.pick([4, 6]);
	const flat = Math.PI / sides;
	kit.add(tube(r, r * 0.08, 1.75, sides, false, flat), "hull", {
		at: [0, 0, back - 0.875],
		size: [1.25, squash, 1],
	});
	kit.add(
		new SphereGeometry(1, 16, 10),
		"glass",
		{
			at: [0, r * squash * 0.65, -0.1],
			size: [r * 0.4, r * 0.3, 0.3],
		},
		[0.2, 0.2],
	);
	const span = roll.between(0.35, 0.6);
	kit.mirrored(
		() =>
			plate(
				wing(roll, roll.pick(["delta", "swept"] as const), span, 0.6),
				0.018,
			),
		"accent",
		{
			at: [r * 0.8, 0, back - 0.65],
			turn: [0, 0, roll.between(-0.15, 0.15)],
		},
	);
	if (roll.chance(0.5))
		kit.mirrored(
			() =>
				plate(
					[
						[0, 0],
						[0.16, 0.18],
						[0.16, 0.26],
						[0, 0.3],
					],
					0.012,
				),
			"plate",
			{
				at: [r * 0.5, r * squash * 0.4, back - 0.32],
				turn: [0, 0, Math.PI / 2 - 0.4],
			},
		);
	for (const s of [-1, 1])
		engine(
			kit,
			[s * r * 0.45, 0, back + 0.07],
			r * 0.38 * Math.max(0.8, squash * 2),
		);
	kit.mirrored(() => box(0.003, r * squash * 0.2, 0.8), "accent", {
		at: [r * 1.25 * Math.cos(flat) * 0.82, 0, back - 0.7],
		turn: [0, -0.07, 0],
	});
}

/** A body inside a ring wing at its tail, or a dart whose wings sweep forwards. */
function swift(kit: Kit, roll: Dice, style: "ring" | "dart") {
	const r = roll.between(0.09, 0.14);
	const sides = roll.pick([6, 8, 12]);
	const back = 0.8;
	kit.add(tube(r, r * 0.06, 1.7, sides, false, Math.PI / sides), "hull", {
		at: [0, 0, back - 0.85],
	});
	kit.add(
		new SphereGeometry(1, 16, 10),
		"glass",
		{
			at: [0, r * 0.7, -0.3],
			size: [r * 0.5, r * 0.4, 0.22],
		},
		[0.2, 0.2],
	);
	if (style === "ring") {
		const ring = roll.between(0.25, 0.42);
		const chord = roll.between(0.15, 0.3);
		kit.add(tube(ring, ring * 0.92, chord, 32, true), "accent", {
			at: [0, 0, back - chord / 2 - 0.05],
		});
		const struts = roll.pick([3, 4]);
		for (let k = 0; k < struts; k++) {
			const a = (k / struts) * full + Math.PI / 2;
			kit.add(box(ring - r * 0.6, 0.012, chord * 0.6), "plate", {
				at: [
					Math.cos(a) * (ring + r * 0.6) * 0.5,
					Math.sin(a) * (ring + r * 0.6) * 0.5,
					back - chord / 2 - 0.05,
				],
				turn: [0, 0, a],
			});
		}
	} else {
		const span = roll.between(0.35, 0.55);
		const chord = roll.between(0.25, 0.4);
		// The tip stands ahead of the root.
		kit.mirrored(
			() =>
				plate(
					[
						[0, chord * 0.5],
						[span, -chord * 0.1],
						[span, chord * 0.15],
						[0, chord],
					],
					0.016,
				),
			"accent",
			{ at: [r * 0.8, 0, back - chord - 0.2] },
		);
		kit.mirrored(
			() =>
				plate(
					[
						[0, 0],
						[0.14, 0.12],
						[0.14, 0.2],
						[0, 0.24],
					],
					0.012,
				),
			"plate",
			{
				at: [r * 0.6, r * 0.3, back - 0.28],
				turn: [0, 0, Math.PI / 2 - 0.5],
			},
		);
	}
	for (const s of [-1, 1]) engine(kit, [s * r * 0.45, 0, back + 0.06], r * 0.4);
}
