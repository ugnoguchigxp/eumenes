import { boulders, lying } from "./growth/lay-stone";
import { vary } from "./parts";
import { bone, between, dwell, type Point, type Context } from "./sight-kit";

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
	// The skull, its jaws, then the backbone and ribs.
	const head = along(length / 2 + 1.5);
	out.put("ball", [head[0], head[1] + 0.5, head[2]], [3.6, 1.6, 2.2], {
		turn: [-turn, 0, 0],
		colour: vary(bone, next),
	});
	for (const side of [-1, 1]) {
		const end = along(length / 2 + 5.5);
		out.rod(
			[head[0], head[1] + 0.2, head[2] + side * 0.7],
			[end[0], end[1] + 0.1, end[2] + side * 1.1],
			0.35,
			{ colour: vary(bone, next) },
		);
	}
	const vertebrae = 30;
	for (let i = 0; i < vertebrae; i++) {
		const t = length / 2 - (i / vertebrae) * length;
		const p = along(t);
		const s = 0.75 - (i / vertebrae) * 0.45;
		out.put("ball", [p[0], p[1] + 0.4, p[2]], [s * 0.8, s, s], {
			colour: vary(bone, next),
		});
		if (i % 2 === 0 && i < 22) {
			for (const side of [-1, 1]) {
				const width = 1.8 - (i / 22) * 0.9;
				let last: Point = [p[0], p[1] + 0.6, p[2]];
				for (let k = 1; k <= 4; k++) {
					const a = (k / 4) * 1.6;
					const q: Point = [
						p[0] - Math.sin(turn) * side * Math.sin(a) * width,
						p[1] + 0.6 + Math.cos(a) * 1.2 - 0.6,
						p[2] + Math.cos(turn) * side * Math.sin(a) * width,
					];
					out.rod(last, q, 0.14, { colour: vary(bone, next) });
					last = q;
				}
			}
		}
	}
	// Flipper bones fanned out, half buried.
	for (const side of [-1, 1])
		for (let k = 0; k < 4; k++) {
			const p = along(length / 2 - 3);
			const a = turn + side * (1.2 + k * 0.18);
			out.rod(
				[p[0], p[1] + 0.2, p[2]],
				[p[0] + Math.cos(a) * 2.6, p[1], p[2] + Math.sin(a) * 2.6],
				0.18,
				{ colour: vary(bone, next) },
			);
		}
	// Life on the bones: bacterial mats, worms, crabs, sea cucumbers.
	for (let i = 0; i < 60; i++) {
		const t = between(next, -length / 2 - 2, length / 2 + 4);
		const p = along(t);
		const x = p[0] + (next() - 0.5) * 5;
		const z = p[2] + (next() - 0.5) * 5;
		const y = floor(x, z);
		const kind = next();
		if (kind < 0.35)
			out.put(
				"cylinder",
				[x, y - 0.05, z],
				[between(next, 0.6, 1.6), 0.1, between(next, 0.6, 1.6)],
				{ colour: [0.84, 0.62, 0.42] },
			);
		else if (kind < 0.7)
			out.put("ball", [x, y + 0.08, z], [0.3, 0.12, 0.24], {
				turn: [next() * 6, 0, 0],
				colour: [0.86, 0.66, 0.6],
			});
		else if (kind < 0.85)
			out.put("ball", [x, y + 0.12, z], [0.7, 0.24, 0.24], {
				turn: [next() * 6, 0, 0],
				colour: [0.6, 0.5, 0.58],
			});
		else
			out.rod([x, y, z], [x, y + 0.5, z], 0.05, {
				colour: [0.9, 0.88, 0.82],
				sway: 0.02,
				swayTop: 0.1,
			});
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
