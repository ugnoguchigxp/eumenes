import { createRandom } from "../../parts/backdrop-gl";
import { mooredKinds, type Moored } from "../../parts/craft/kinds";
import type { LandmarkKind, StarSystem } from "./systems";

/** Farther off than this the small things round a facility would only be specks. */
const mooringsSeen = 3;
/** How many lie moored round the one facility that has some. */
const moored = {
	spacefaring: [1, 2],
	thriving: [2, 3],
	swarm: [4, 6],
} as const;
/** The moorings of a system, and the facility they lie round: where it stands, and its number. */
type Moorings = {
	round: {
		kind: Exclude<LandmarkKind, "Swarm">;
		x: number;
		y: number;
		distance: number;
		design: number;
	};
	things: Moored[];
};

/**
 * The small things moored round the nearest facility, from their own sequence of numbers: beside
 * it, above or below, wherever they stay in the area and out of the figure's way. What they are
 * does not depend on the shape of the area; where they lie does.
 */
export function moor(
	seed: number,
	system: StarSystem,
	aspect: number,
	round: Moorings["round"],
	/** How large that facility shows, in half heights from its middle. */
	span: number,
	/** Whether a ship of its own flies below it. */
	escorted: boolean,
	/** What stands on the screen besides. */
	others: readonly { x: number; y: number; radius: number }[],
): Moorings | null {
	const { life, swarm } = system;
	if (life !== "spacefaring" && life !== "thriving") return null;
	if (round.distance > mooringsSeen) return null;
	const random = createRandom(
		(Math.imul(seed + 113, 2246822519) ^
			Math.imul(system.index + 79, 3266489917)) >>>
			0,
	);
	for (let i = 0; i < 4; i++) random();
	const between = (from: number, to: number) => from + (to - from) * random();
	const [least, most] = moored[swarm ? "swarm" : life];
	const count = Math.floor(between(least, most + 1 - 1e-9));
	const kinds = [...mooredKinds];
	for (let i = kinds.length - 1; i > 0; i--) {
		const other = Math.floor(random() * (i + 1));
		[kinds[i], kinds[other]] = [kinds[other]!, kinds[i]!];
	}
	const side = Math.sign(round.x);
	const things: Moored[] = [];
	for (const kind of kinds.slice(0, count))
		for (let attempt = 0; attempt < 60; attempt++) {
			const turn = between(0, Math.PI * 2);
			const out = between(1.25, 1.9);
			const size = between(0.035, 0.09);
			const at = [
				Math.cos(turn) * out,
				Math.sin(turn) * out,
				between(-0.5, 0.5),
			] as const;
			const x = round.x * aspect + at[0] * span;
			const y = round.y + at[1] * span;
			const r = size * span;
			if (
				x * side - r < 0.42 * aspect ||
				x * side + r > 0.97 * aspect ||
				y - r < -0.45 ||
				y + r > 0.92 ||
				// Its ship's way lies below the facility.
				(escorted && at[1] < -0.3) ||
				things.some(
					(thing) =>
						Math.hypot(thing.at[0] - at[0], thing.at[1] - at[1]) < 0.35,
				) ||
				others.some(
					(other) => Math.hypot(other.x - x, other.y - y) < other.radius + r,
				)
			)
				continue;
			things.push({
				kind,
				at,
				size,
				turn: [between(-0.5, 0.7), between(0, Math.PI * 2), between(-0.5, 0.5)],
			});
			break;
		}
	return things.length ? { round, things } : null;
}
