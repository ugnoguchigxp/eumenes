/** What the hour on Earth comes to in the hangar: how its lamps burn. The weather out there is nobody's business in here. */
import type { Atmosphere } from "../climate/atmosphere";
import type { Tint } from "../megacity/kinds";
import { hourOf } from "../ringtown/hours";

const hours = {
	/** The ceiling's lamps, those low down, and the share of the first that is out. */
	day: { room: [1.06, 1.08, 1.08], low: [0.3, 0.29, 0.27], few: 0 },
	dusk: { room: [0.84, 0.74, 0.6], low: [0.36, 0.3, 0.22], few: 0 },
	night: { room: [0.84, 0.92, 1.04], low: [0.62, 0.5, 0.35], few: 1 },
} as const;
type Lamps = { room: Tint; low: Tint; few: number };

export function lampsAt(light: Pick<Atmosphere, "sky">): Lamps {
	const shares = hourOf(light);
	const sum = (of: (hour: (typeof hours)[keyof typeof hours]) => number) =>
		shares.day * of(hours.day) +
		shares.dusk * of(hours.dusk) +
		shares.night * of(hours.night);
	const tint = (of: "room" | "low"): Tint => [
		sum((hour) => hour[of][0]),
		sum((hour) => hour[of][1]),
		sum((hour) => hour[of][2]),
	];
	return { room: tint("room"), low: tint("low"), few: sum((hour) => hour.few) };
}

const still = { cloud: 0, rain: 0, snow: 0, wet: 0, cover: 0, thick: 0 };
/** For all that is built in there, and for one who walks through it. */
export const indoors = {
	/** Its lamps are always on, and no sun throws a shadow. */
	street: (light: Atmosphere): Atmosphere => ({
		...light,
		...still,
		cloud: 1,
		night: 1,
		sunStrength: 0,
	}),
	/** The ceiling's lamps stand in the sun's place. */
	figure(light: Atmosphere): Atmosphere {
		const { room, few } = lampsAt(light);
		const most = Math.max(...room);
		return {
			...light,
			...still,
			sun: [0, 1, 0],
			sunStrength: 0.7 - 0.14 * few,
			sunColour: [room[0] / most, room[1] / most, room[2] / most],
			night: 0.7 * few,
		};
	},
};
