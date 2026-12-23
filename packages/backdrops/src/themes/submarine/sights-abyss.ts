import { boulders, lying } from "./growth/lay-stone";
import { boxOf, OWN, tallBox } from "./growth/sizes";
import { vary } from "./parts";
import { between, dwell, type Point, type Context } from "./sight-kit";

/** Down a cliff to the bones of a whale on the floor of the deep, with crabs about them. */
export function abyss(c: Context) {
	const { out, next, floor } = c;
	const turn = between(next, -0.6, 0.6);
	const length = between(next, 12, 16);
	const along = (t: number): Point => {
		const x = Math.cos(turn) * t;
		const z = Math.sin(turn) * t + Math.sin(t * 0.18) * 0.8;
		return [x, floor(x, z), z];
	};
	/** The turn that lays a thing's own +x along the backbone at `t`, toward the head. */
	const yawAt = (t: number) => {
		const [from, to] = [along(t - 0.2), along(t + 0.2)];
		return Math.atan2(from[2] - to[2], to[0] - from[0]);
	};
	const colour = () => vary(OWN, next);
	// The skull with its jaws, then the backbone and ribs.
	const nose = length / 2 + 2;
	const head = along(nose);
	out.put(
		"whale-skull",
		[head[0], head[1] - 0.12, head[2]],
		boxOf("whale-skull", 4.4),
		{ turn: [yawAt(nose), 0, 0], colour: colour() },
	);
	const vertebrae = 30;
	for (let i = 0; i < vertebrae; i++) {
		const t = length / 2 - (i / vertebrae) * length;
		const p = along(t);
		const yaw = yawAt(t);
		const tall = 1.09 - (i / vertebrae) * 0.65;
		out.put(
			"whale-vertebra",
			[p[0], p[1] - tall * 0.08, p[2]],
			tallBox("whale-vertebra", tall),
			{
				turn: [
					yaw + between(next, -0.12, 0.12),
					between(next, -0.12, 0.12),
					between(next, -0.08, 0.08),
				],
				colour: colour(),
			},
		);
		if (i % 2 || i >= 22) continue;
		// A rib on either side, standing out of the mud and bowed about where its flesh was.
		for (const side of [-1, 1]) {
			const off = side * tall * 0.4;
			const x = p[0] + Math.sin(yaw) * off;
			const z = p[2] + Math.cos(yaw) * off;
			const rib = (2.3 - (i / 22) * 1.1) * between(next, 0.88, 1.08);
			out.put(
				"whale-rib",
				[x, floor(x, z) - 0.1, z],
				tallBox("whale-rib", rib),
				{
					turn: [
						yaw + (side > 0 ? Math.PI : 0) + between(next, -0.12, 0.12),
						between(next, -0.3, 0.06),
						between(next, -0.14, 0.14),
					],
					colour: colour(),
				},
			);
		}
	}
	// Flipper bones fanned out, half buried.
	for (const side of [-1, 1])
		for (let k = 0; k < 4; k++) {
			const p = along(length / 2 - 3);
			const a = turn + side * (1.2 + k * 0.18);
			const x = p[0] + Math.cos(a) * 1.3;
			const z = p[2] + Math.sin(a) * 1.3;
			const long = 2.4 - k * 0.3;
			const rise =
				floor(x + Math.cos(a) * long, z + Math.sin(a) * long) - floor(x, z);
			out.put(
				"whale-rib",
				[x, floor(x, z) - 0.01, z],
				tallBox("whale-rib", long),
				{
					turn: [-a, 0, Math.atan2(rise, long) - Math.PI / 2],
					colour: colour(),
				},
			);
		}
	// Life on the bones: bacterial mats, worms, crabs, sea cucumbers.
	for (let i = 0; i < 60; i++) {
		const t = between(next, -length / 2 - 2, length / 2 + 4);
		const p = along(t);
		const x = p[0] + (next() - 0.5) * 5;
		const z = p[2] + (next() - 0.5) * 5;
		const kind = next();
		if (kind < 0.35) {
			out.put(
				"cylinder",
				[x, floor(x, z) - 0.05, z],
				[between(next, 0.6, 1.6), 0.1, between(next, 0.6, 1.6)],
				{ colour: [0.84, 0.62, 0.42] },
			);
			continue;
		}
		const [shape, size] =
			kind < 0.7
				? (["crab", boxOf("crab", 0.3)] as const)
				: kind < 0.85
					? (["sea-cucumber", boxOf("sea-cucumber", 0.5)] as const)
					: (["tube-worms", tallBox("tube-worms", 0.5)] as const);
		const { at, turn } = lying(floor, x, z, size, next() * 6);
		out.put(shape, at, size, { turn, colour: colour() });
	}
	// Boulders fallen from the cliff.
	for (let i = 0; i < 14; i++) {
		const x = between(next, -30, 30);
		const z = between(next, -24, 24);
		const r = between(next, 0.8, 3);
		const size = [r * 1.4, r * 0.85, r * 1.2] as const;
		const { at, turn } = lying(floor, x, z, size, next() * 6);
		out.put(boulders[i % boulders.length]!, at, size, {
			turn,
			colour: vary([0.3, 0.29, 0.28], next),
		});
	}
	// The cliff stands beyond the boat's way: lanternfish along its face, rattails at its foot.
	const way = -c.sight.side;
	const wall = way * (c.sight.distance + 6);
	dwell(c, [2, floor(2, way * 14) + 6, wall], 10, 50, "lantern", "reef");
	dwell(c, [6, floor(6, wall) + 1.5, wall], 6, 10, "rattail", "hover");
}
