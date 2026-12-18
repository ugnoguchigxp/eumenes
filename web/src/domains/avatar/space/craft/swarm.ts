import { CircleGeometry, SphereGeometry, TorusGeometry } from "three";
import { box, type Dice, type Kit } from "./kit";
import { full, type Point } from "./parts";

/** The swarm is fitted so that its farthest corner is 1 away; nothing is nearer than this. */
export const SWARM_INNER = 0.83;

function direction(roll: Dice): Point {
	const z = roll.between(-1, 1);
	const a = roll() * full;
	const across = Math.sqrt(1 - z * z);
	return [across * Math.cos(a), across * Math.sin(a), z];
}

/** Two directions at right angles to each other and to `axis`. */
function plane(axis: Point): [Point, Point] {
	const [x, y, z] = axis;
	const helper: Point = Math.abs(y) < 0.9 ? [0, 1, 0] : [1, 0, 0];
	const u: Point = [
		helper[1] * z - helper[2] * y,
		helper[2] * x - helper[0] * z,
		helper[0] * y - helper[1] * x,
	];
	const length = Math.hypot(...u);
	const one: Point = [u[0] / length, u[1] / length, u[2] / length];
	const two: Point = [
		y * one[2] - z * one[1],
		z * one[0] - x * one[2],
		x * one[1] - y * one[0],
	];
	return [one, two];
}

const scaled = ([x, y, z]: Point, r: number): Point => [x * r, y * r, z * r];

/**
 * A Dyson swarm round the system's star: collectors facing the star, which stands in the empty
 * middle (the sky draws it). Rings of collectors on crossing orbits, a partial shell of hexagons,
 * one to three wide bands, or a cloud of free-floating sails with relay stations among them.
 * Nothing comes nearer the middle than `SWARM_INNER` of the outer radius.
 */
export function swarm(kit: Kit, roll: Dice) {
	const style = roll.pick(["orbits", "shell", "bands", "cloud"] as const);
	const sides = roll.pick([3, 4, 6, 6]);
	const sail = (size: number) => new CircleGeometry(size, sides);
	const collector = (at: Point, size: number) =>
		kit.add(sail(size), "sail", { at, face: at });
	if (style === "orbits") {
		const orbits = roll.whole(4, 12);
		const lines = roll.chance(0.6);
		for (let k = 0; k < orbits; k++) {
			const axis = direction(roll);
			const [u, v] = plane(axis);
			const r = roll.between(0.86, 0.98);
			const count = roll.whole(14, 40);
			const size = roll.between(0.035, 0.075);
			const start = roll() * full;
			for (let j = 0; j < count; j++) {
				if (roll.chance(0.08)) continue;
				const a = start + (j / count) * full;
				const at: Point = [
					r * (Math.cos(a) * u[0] + Math.sin(a) * v[0]),
					r * (Math.cos(a) * u[1] + Math.sin(a) * v[1]),
					r * (Math.cos(a) * u[2] + Math.sin(a) * v[2]),
				];
				collector(at, size);
			}
			// The orbit itself, as a thread of light-catching cable.
			if (lines)
				kit.add(new TorusGeometry(r, 0.0025, 4, 96), "dark", { face: axis });
		}
		return style;
	}
	if (style === "shell") {
		const count = roll.whole(160, 420);
		const r = roll.between(0.9, 0.97);
		const size =
			Math.sqrt((4 * Math.PI) / count) * r * roll.between(0.42, 0.55);
		const cover = roll.pick(["band", "caps", "patches", "scattered"] as const);
		const width = roll.between(0.3, 0.65);
		const centres = Array.from({ length: roll.whole(2, 5) }, () =>
			direction(roll),
		);
		const reach = roll.between(0.45, 0.8);
		const axis = direction(roll);
		const golden = Math.PI * (3 - Math.sqrt(5));
		for (let i = 0; i < count; i++) {
			const z = 1 - (2 * (i + 0.5)) / count;
			const across = Math.sqrt(1 - z * z);
			const a = i * golden;
			const at: Point = [across * Math.cos(a), across * Math.sin(a), z];
			const height = at[0] * axis[0] + at[1] * axis[1] + at[2] * axis[2];
			const kept =
				cover === "band"
					? Math.abs(height) < width
					: cover === "caps"
						? Math.abs(height) > 1 - width
						: cover === "patches"
							? centres.some(
									(c) =>
										c[0] * at[0] + c[1] * at[1] + c[2] * at[2] >
										Math.cos(reach),
								)
							: roll.chance(0.6);
			if (kept) collector(scaled(at, r), size);
		}
		for (let k = 0; k < roll.whole(3, 8); k++) {
			const at = scaled(direction(roll), r);
			kit.add(new SphereGeometry(0.02, 10, 6), "plate", { at });
			kit.add(box(0.01, 0.01, 0.01), "glow", { at: scaled(at, 1.03) });
		}
		return style;
	}
	if (style === "bands") {
		const bands = roll.whole(1, 3);
		for (let b = 0; b < bands; b++) {
			const axis = direction(roll);
			const [u, v] = plane(axis);
			const rows = roll.whole(2, 4);
			const per = roll.whole(36, 72);
			const r = roll.between(0.86, 0.96);
			const tall = roll.between(0.04, 0.08);
			for (let row = 0; row < rows; row++) {
				const lift = (row - (rows - 1) / 2) * tall * 1.15;
				const shift = (row % 2) * 0.5;
				for (let j = 0; j < per; j++) {
					if (roll.chance(0.05)) continue;
					const a = ((j + shift) / per) * full;
					const flat = Math.sqrt(r * r - lift * lift);
					const at: Point = [
						flat * (Math.cos(a) * u[0] + Math.sin(a) * v[0]) + lift * axis[0],
						flat * (Math.cos(a) * u[1] + Math.sin(a) * v[1]) + lift * axis[1],
						flat * (Math.cos(a) * u[2] + Math.sin(a) * v[2]) + lift * axis[2],
					];
					kit.add(box(((full * flat) / per) * 0.85, tall, 0.004), "sail", {
						at,
						face: at,
					});
				}
			}
			kit.add(new TorusGeometry(r, 0.004, 4, 128), "plate", { face: axis });
		}
		return style;
	}
	// A cloud of statites: sails held up by the star's light at every height and in every way.
	const count = roll.whole(220, 440);
	const smallest = roll.between(0.022, 0.038);
	for (let i = 0; i < count; i++) {
		const r = roll.between(SWARM_INNER + 0.02, 0.98);
		collector(scaled(direction(roll), r), smallest * roll.between(1, 2.2));
	}
	for (let k = 0; k < roll.whole(3, 7); k++) {
		const at = scaled(direction(roll), roll.between(0.88, 0.95));
		kit.add(new TorusGeometry(0.03, 0.006, 6, 16), "plate", { at, face: at });
		kit.add(box(0.012, 0.012, 0.012), "glow", { at });
	}
	return style;
}
