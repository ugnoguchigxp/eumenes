import {
	CylinderGeometry,
	LatheGeometry,
	SphereGeometry,
	Vector2,
} from "three";
import type { BufferGeometry } from "three";
import type { Dice } from "./dice";
import { box, tube, type Kit } from "./kit";
import type { Moored, MooredKind } from "./kinds";
import type { Finish } from "./palette";

/** Puts a shape of one of them into the kit; the thing itself is worked out at a length of about 2. */
type Put = (shape: BufferGeometry, finish: Finish) => void;

const ball = (radius: number, across = 14) =>
	new SphereGeometry(radius, across, Math.round(across * 0.6));
/** A rod from one place to another, its sides flat. */
function rod(
	from: readonly [number, number, number],
	to: readonly [number, number, number],
	thick: number,
) {
	const way = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
	const long = Math.hypot(...way);
	return tube(thick, thick, long, 4)
		.rotateX(Math.asin(Math.max(-1, Math.min(1, -way[1] / long))))
		.rotateY(Math.atan2(way[0], way[2]))
		.translate(
			(from[0] + to[0]) / 2,
			(from[1] + to[1]) / 2,
			(from[2] + to[2]) / 2,
		);
}
const lamp = () => ball(0.05, 8);

/** A relay buoy: a round body, three arms with panels, and an aerial. */
function buoy(put: Put, roll: Dice) {
	put(ball(0.36, 18), "hull");
	put(tube(0.375, 0.375, 0.12, 20), "accent");
	for (let arm = 0; arm < 3; arm++) {
		const turn = (arm / 3) * Math.PI * 2;
		put(rod([0, 0.3, 0], [0, 0.72, 0], 0.03).rotateZ(turn), "dark");
		put(box(0.3, 0.42, 0.025).translate(0, 0.79, 0).rotateZ(turn), "solar");
	}
	put(rod([0, 0, 0.3], [0, 0, 0.95], 0.022), "dark");
	put(lamp().translate(0, 0, 0.95), "glow");
	put(
		tube(0.2, 0.14, roll.between(0.12, 0.3), 12).translate(0, 0, -0.42),
		"plate",
	);
}

/** Containers stacked in a frame, some places still empty. */
function stack(put: Put, roll: Dice) {
	const [wide, high, long] = [0.36, 0.34, 0.62] as const;
	for (let x = 0; x < 2; x++)
		for (let y = 0; y < 2; y++)
			for (let z = 0; z < 3; z++) {
				if (roll.chance(0.16)) continue;
				put(
					box(wide * 0.92, high * 0.92, long * 0.95).translate(
						(x - 0.5) * wide,
						(y - 0.5) * high,
						(z - 1) * long,
					),
					roll.pick(["cargoA", "cargoB", "cargoC", "plate"] as const),
				);
			}
	for (const x of [-1, 1])
		for (const y of [-1, 1])
			put(
				rod([x * wide, y * high, -0.98], [x * wide, y * high, 0.98], 0.025),
				"dark",
			);
	for (const z of [-0.98, -0.31, 0.31, 0.98])
		for (const [a, b] of [
			[
				[-1, -1],
				[1, -1],
			],
			[
				[1, -1],
				[1, 1],
			],
			[
				[1, 1],
				[-1, 1],
			],
			[
				[-1, 1],
				[-1, -1],
			],
		] as const)
			put(
				rod(
					[a[0] * wide, a[1] * high, z],
					[b[0] * wide, b[1] * high, z],
					0.022,
				),
				"dark",
			);
}

/** A work platform: a frame of beams with the first plates of what is being built in it. */
function scaffolding(put: Put, roll: Dice) {
	const [wide, high] = [0.42, 0.36] as const;
	const corners = [
		[-wide, -high],
		[wide, -high],
		[wide, high],
		[-wide, high],
	] as const;
	const bays = [-1, -0.5, 0, 0.5, 1];
	corners.forEach(([x, y], i) => {
		put(rod([x, y, -1], [x, y, 1], 0.03), "accent");
		const [ox, oy] = corners[(i + 1) % 4]!;
		bays.forEach((z, at) => {
			put(rod([x, y, z], [ox, oy, z], 0.022), "dark");
			if (at && i % 2)
				put(rod([x, y, bays[at - 1]!], [ox, oy, z], 0.016), "dark");
		});
	});
	// The hull grows from one end.
	const done = roll.between(0.7, 1.3);
	put(
		tube(0.24, 0.24, done, 14, true).translate(0, 0, done / 2 - 0.96),
		"hull",
	);
	for (let rib = 0; rib < 4; rib++)
		put(
			tube(0.25, 0.25, 0.03, 14, true).translate(0, 0, done - 0.9 + rib * 0.14),
			"plate",
		);
	put(lamp().translate(wide, high, 1), "glow");
	put(lamp().translate(-wide, high, 0), "glow");
}

/** Round tanks along a beam. */
function tanks(put: Put, roll: Dice) {
	put(rod([0, 0, -1], [0, 0, 1], 0.05), "dark");
	const pairs = roll.whole(2, 3);
	const finish = roll.pick(["white", "hull"] as const);
	for (let pair = 0; pair < pairs; pair++) {
		const z = (pair - (pairs - 1) / 2) * 0.62;
		for (const side of [-1, 1]) {
			put(ball(0.27).translate(side * 0.31, 0, z), finish);
			put(
				new CylinderGeometry(0.278, 0.278, 0.05, 16).translate(
					side * 0.31,
					0,
					z,
				),
				"accent",
			);
		}
	}
	for (const z of [-1, 1])
		put(box(0.22, 0.22, 0.1).translate(0, 0, z * 0.95), "plate");
}

/** A tower of rods with a dish at its head. */
function mast(put: Put, roll: Dice) {
	const wide = 0.11;
	const legs = [0, 1, 2].map((leg) => {
		const turn = (leg / 3) * Math.PI * 2;
		return [Math.cos(turn) * wide, Math.sin(turn) * wide] as const;
	});
	legs.forEach(([x, y], i) => {
		put(rod([x, y, -0.95], [x, y, 0.5], 0.022), "dark");
		const [ox, oy] = legs[(i + 1) % 3]!;
		for (let step = 0; step < 6; step++)
			put(
				rod([x, y, -0.95 + step * 0.24], [ox, oy, -0.71 + step * 0.24], 0.014),
				"dark",
			);
	});
	const bowl = Array.from({ length: 7 }, (_, i) => {
		const out = (i / 6) * 0.44;
		return new Vector2(out, out * out * 0.9);
	});
	const lean = roll.between(0.3, 1.1);
	put(new LatheGeometry(bowl, 22).rotateX(lean).translate(0, 0, 0.56), "white");
	put(
		rod([0, 0, 0], [0, 0.34, 0], 0.014).rotateX(lean).translate(0, 0, 0.56),
		"dark",
	);
	put(box(0.3, 0.3, 0.24).translate(0, 0, -0.98), "plate");
	put(lamp().translate(0, 0, -0.82), "glow");
}

/** One mirror that throws light where it is wanted: six-sided, on a cross of beams. */
function mirror(put: Put, roll: Dice) {
	put(tube(0.95, 0.95, 0.03, 6), "mirror");
	for (let arm = 0; arm < 3; arm++)
		put(
			rod([0, -0.9, 0.06], [0, 0.9, 0.06], 0.025).rotateZ((arm / 3) * Math.PI),
			"dark",
		);
	const long = roll.between(0.25, 0.4);
	put(tube(0.12, 0.16, long, 10).translate(0, 0, 0.06 + long / 2), "hull");
	put(lamp().translate(0, 0, 0.1 + long), "glow");
}

const makers: Record<MooredKind, (put: Put, roll: Dice) => void> = {
	buoy,
	stack,
	scaffolding,
	tanks,
	mast,
	mirror,
};

/** The small things moored round a facility, each in its place, as one craft. */
export function moorings(kit: Kit, roll: Dice, things: readonly Moored[]) {
	for (const { kind, at, size, turn } of things)
		makers[kind](
			(shape, finish) =>
				kit.add(shape, finish, { at, turn, size: [size, size, size] }),
			roll,
		);
}
