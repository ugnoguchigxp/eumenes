import { mix, unit, type V } from "../vector";
import type { RockName } from "./kinds";
import { heaps, singles } from "./shape";
import { placed, type Rock } from "./surface";

/** How rocks lie: one alone, fallen together, grown out of the ground, or strewn small. */
export type Pattern = "single" | "heap" | "outcrop" | "pebbles";
export type Scatter = {
	kind: RockName;
	pattern: Pattern;
	/** The middle, x and z, and how many metres across it all is. */
	at: readonly [x: number, z: number];
	across: number;
	/** One of the kind's shapes for all of them; without it any, as chance has it. */
	shape?: number;
	/** How high the ground is at a place. */
	ground: (x: number, z: number) => number;
	random: () => number;
};

/** Metres up for each along, that no heap comes to rest on. */
const STEEP = 0.8;
/** Of its height: a rock that has to go deeper than this to leave no gap is not laid. */
const SUNK = 0.6;
/** Of its width: how far the ground closes over a rock's foot. */
const CLOSED = 0.01;

export function scatter(asked: Scatter): Rock[] {
	const { pattern, at, across, random } = asked;
	const rocks: Rock[] = [];
	const put = (
		off: number,
		width: number,
		how: Partial<Pick<Rock, "yaw" | "up" | "tall">> & { heap?: boolean } = {},
	) => {
		const angle = random() * Math.PI * 2;
		const rock = lay(
			asked,
			at[0] + Math.cos(angle) * off,
			at[1] + Math.sin(angle) * off,
			width,
			how,
		);
		if (rock) rocks.push(rock);
	};
	if (pattern === "single") put(0, across);
	else if (pattern === "heap") {
		put(0, across * 0.8, { heap: true });
		// What has rolled clear of it.
		for (let k = 2 + Math.floor(random() * 3); k > 0; k--)
			put(across * mix(0.4, 0.55, random()), across * mix(0.08, 0.2, random()));
	} else if (pattern === "outcrop") {
		// All of one bed: it dips one way, and has parted along the same lines.
		const yaw = random() * Math.PI * 2;
		const up = unit([(random() - 0.5) * 0.3, 1, (random() - 0.5) * 0.3]);
		const many = 5 + Math.floor(random() * 4);
		for (let k = 0; k < many; k++) {
			const t = k / many;
			put(across * mix(0, 0.4, Math.sqrt(t)), across * mix(0.55, 0.22, t), {
				yaw: yaw + (random() - 0.5) * 0.3 + (random() < 0.5 ? Math.PI : 0),
				up,
				tall: mix(1, 0.6, t),
			});
		}
	} else
		for (let k = 14 + Math.floor(random() * 10); k > 0; k--)
			put(
				(across / 2) * Math.sqrt(random()),
				across * mix(0.02, 0.09, random() ** 2),
			);
	return rocks;
}

/** One rock on the ground, leaning as that does and let down until no light shows under it. */
function lay(
	{ kind, shape: asked, ground, random }: Scatter,
	x: number,
	z: number,
	width: number,
	{
		heap = false,
		yaw = random() * Math.PI * 2,
		up,
		tall = 1,
	}: Partial<Pick<Rock, "yaw" | "up" | "tall">> & { heap?: boolean },
): Rock | null {
	const run = width * 0.35;
	const gx = (ground(x + run, z) - ground(x - run, z)) / (2 * run);
	const gz = (ground(x, z + run) - ground(x, z - run)) / (2 * run);
	const shapes = heap && Math.hypot(gx, gz) < STEEP ? heaps : singles;
	const rock: Rock = {
		kind,
		shape: asked ?? shapes[Math.floor(random() * shapes.length)]!,
		at: [x, ground(x, z), z],
		width,
		tall: tall * mix(0.85, 1.15, random()),
		up: up ?? unit([-gx, 1, -gz]),
		yaw,
		shade: mix(0.9, 1.1, random()),
		seed: Math.floor(random() * 997),
	};
	const { shape, points } = placed(rock);
	let down = 0;
	for (const k of shape.foot) {
		const [px, py, pz]: V = points[k]!;
		down = Math.max(down, py - ground(px, pz));
	}
	if (down > shape.high * rock.tall * width * SUNK) return null;
	return { ...rock, at: [x, rock.at[1] - down - width * CLOSED, z] };
}
