import { VOLCANO } from "./ground";
import { boulders, lying } from "./growth/lay-stone";
import { boxOf, OWN, sizeAcross } from "./growth/sizes";
import { Glow, vary } from "./parts";
import type { Rgb } from "./optics/kinds";
import {
	between,
	colony,
	dwell,
	fromWay,
	lava,
	lowOver,
	type Context,
} from "./sight-kit";

/** A volcano on the deep floor: molten rock in its crater, pillow lava, and chimneys smoking at its foot. */
export function volcano(c: Context) {
	const { out, next, floor, build, world } = c;
	const crater = floor(0, 0);
	out.put(
		"cylinder",
		[0, crater + 0.3, 0],
		[VOLCANO.crater * 1.2, 0.6, VOLCANO.crater * 1.2],
		{
			colour: [0.3, 0.16, 0.1],
			glow: 0.95,
			emit: lava,
			pattern: Glow.lava,
			pulse: 0,
		},
	);
	build.lamps.push({ at: world(0, crater + 8, 0), colour: lava, reach: 70 });
	build.sources.push({
		at: world(0, crater + 1, 0),
		kind: "bubbles",
		spread: VOLCANO.crater * 0.5,
	});
	// Pillow lava down its sides.
	for (let i = 0; i < 70; i++) {
		const a = next() * Math.PI * 2;
		const r = between(next, VOLCANO.crater + 2, VOLCANO.foot - 4);
		const x = Math.cos(a) * r;
		const z = Math.sin(a) * r;
		const s = between(next, 1, 2.6);
		// Broken boulders of it, lying as the side slopes.
		const size = [s * 1.5, s * 0.6, s * 1.2] as const;
		const { at, turn } = lying(floor, x, z, size, next() * 6);
		out.put(boulders[i % boulders.length]!, at, size, {
			turn,
			colour: vary([0.16, 0.15, 0.15], next),
			...(r < 30 && next() < 0.25
				? { glow: 0.35, emit: lava, pattern: Glow.lava, pulse: next() * 6 }
				: {}),
		});
	}
	// Chimneys on the flank, smoking black, with tube worms, mussels and crabs about them: inside
	// the boat's round, so that its way in and out passes none of them.
	const count = 4 + Math.floor(next() * 4);
	const sites: [number, number][] = [];
	for (let i = 0; i < count; i++) {
		const a = (i / count) * Math.PI * 1.5 + next() * 0.4;
		const r = between(next, 30, 36);
		const x = Math.cos(a) * r;
		const z = Math.sin(a) * r;
		sites.push([x, z]);
		// The drawing has room for four sources: the crater's bubbles and three chimneys' smoke.
		chimney(c, x, z, i < 3, Math.floor(56 / count));
	}
	// Eelpouts on the rock beside the boat's way, and about the two vents nearest it.
	const way = -c.sight.side * c.sight.distance;
	const near = sites.toSorted(
		([ax, az], [bx, bz]) => Math.hypot(ax, az - way) - Math.hypot(bx, bz - way),
	);
	dwell(
		c,
		lowOver(c, -10, fromWay(c, 8), 3, 1.4),
		4,
		12,
		"rattail",
		"hover",
		0.25,
	);
	for (const [x, z] of near.slice(0, 2)) {
		const toward = z + Math.sign(way) * 2.5;
		dwell(c, lowOver(c, x, toward, 2, 1.4), 4, 9, "rattail", "hover", 0.25);
	}
}

const crust: Rgb[] = [
	[0.34, 0.27, 0.19],
	[0.22, 0.19, 0.17],
	[0.44, 0.34, 0.2],
];

/**
 * One vent: a tall knobbed spire with lesser ones grown against it, and round their feet bundles
 * of tube worms, beds of mussels and pale crabs, `living` of the first two together.
 */
function chimney(
	c: Context,
	x: number,
	z: number,
	smokes: boolean,
	living: number,
) {
	const { out, next, floor, build, world } = c;
	const [, rise] = sizeAcross("chimney");
	const spires: { x: number; z: number; r: number }[] = [];
	const stand = (px: number, pz: number, width: number, height: number) => {
		// Its foot down to the lowest ground under it, on the slope.
		const half = width * 0.4;
		const foot =
			Math.min(
				floor(px - half, pz),
				floor(px + half, pz),
				floor(px, pz - half),
				floor(px, pz + half),
			) - 0.3;
		out.put("chimney", [px, foot, pz], [width, height, width], {
			turn: [next() * 6.3, (next() - 0.5) * 0.1, (next() - 0.5) * 0.1],
			colour: vary(crust[Math.floor(next() * crust.length)]!, next),
		});
		spires.push({ x: px, z: pz, r: width / 2 });
		return foot + height;
	};
	const width = between(next, 3.4, 4.4);
	const height = width * rise * between(next, 0.85, 1.1);
	const top = stand(x, z, width, height);
	const lesser = 2 + Math.floor(next() * 3);
	const turn = next() * 6.3;
	for (let k = 0; k < lesser; k++) {
		const a = turn + (k / lesser) * Math.PI * 2 + next() * 0.6;
		const w = between(next, 1.5, 2.8);
		const away = width * 0.35 + w * between(next, 0.25, 0.6);
		stand(
			x + Math.cos(a) * away,
			z + Math.sin(a) * away,
			w,
			Math.min(height * 0.75, w * rise * between(next, 0.7, 1.2)),
		);
	}
	// Young vents, knee high and chest high, budding about the old ones.
	for (let k = 4 + Math.floor(next() * 3); k > 0; k--) {
		const a = next() * Math.PI * 2;
		const far = width * between(next, 0.55, 1.1);
		const w = between(next, 0.5, 1.3);
		stand(
			x + Math.cos(a) * far,
			z + Math.sin(a) * far,
			w,
			w * rise * between(next, 0.6, 1),
		);
	}
	if (smokes)
		build.sources.push({ at: world(x, top, z), kind: "smoke", spread: 0.4 });
	/** A place on the rock by the foot of the vent, outside every spire. */
	const beside = (reach: number): [number, number] => {
		for (;;) {
			const a = next() * Math.PI * 2;
			const far = between(next, width * 0.45, reach);
			const px = x + Math.cos(a) * far;
			const pz = z + Math.sin(a) * far;
			if (spires.every((s) => Math.hypot(px - s.x, pz - s.z) > s.r * 0.8))
				return [px, pz];
		}
	};
	let bed = beside(4.6);
	for (let k = 0; k < living; k++) {
		const worms = k % 2 === 0;
		// Mussels in beds, three bunches to each.
		if (k % 6 === 5) bed = beside(4.6);
		const [px, pz] = worms
			? beside(3.8)
			: [bed[0] + (next() - 0.5) * 1.2, bed[1] + (next() - 0.5) * 1.2];
		const wide = worms ? between(next, 0.7, 1.5) : between(next, 0.45, 0.8);
		colony(
			out,
			worms ? "tube-worms" : "mussels",
			[px, floor(px, pz) - 0.06, pz],
			wide,
			{ turn: [next() * 6.3, 0, 0], colour: vary(OWN, next) },
		);
	}
	for (let k = 0; k < 8; k++) {
		const px = x + (next() - 0.5) * 7;
		const pz = z + (next() - 0.5) * 7;
		const size = boxOf("crab", 0.3);
		const { at, turn } = lying(floor, px, pz, size, next() * 6);
		out.put("crab", at, size, { turn, colour: vary(OWN, next) });
	}
}
