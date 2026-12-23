import type { Atmosphere } from "../climate/atmosphere";
import type { Tint } from "../megacity/kinds";

/** The ceilings' lamps: white by day, those of evening as the day ends, few and blue by night. */
const hours = {
	day: { room: [1.02, 1.04, 1.04], house: [1.5, 1.52, 1.5] },
	dusk: { room: [0.72, 0.58, 0.43], house: [1.35, 1.02, 0.68] },
	night: { room: [0.19, 0.21, 0.28], house: [0.32, 0.4, 0.55] },
} as const;

/** How much of `day`, `dusk` and `night` it is, the evening being while the sun on Earth is low or hardly gone. */
export function hourOf({ sky }: Pick<Atmosphere, "sky">) {
	const high = sky.sun[1];
	const share = (from: number, to: number) =>
		Math.min(1, Math.max(0, (high - from) / (to - from)));
	const day = share(0.12, 0.34);
	const night = 1 - share(-0.3, -0.12);
	return { day, dusk: 1 - day - night, night };
}
/** The light there is in a `room` at that hour, or a lamp of the `house` itself. */
export function lampsAt(
	light: Pick<Atmosphere, "sky">,
	of: "room" | "house",
): Tint {
	const { day, dusk, night } = hourOf(light);
	const at = (i: 0 | 1 | 2) =>
		day * hours.day[of][i] +
		dusk * hours.dusk[of][i] +
		night * hours.night[of][i];
	return [at(0), at(1), at(2)];
}

/** The sun's light behind the ceilings' glass at that hour: its glare is kept out in the evening, and all of it by night. */
export function sunInAt(light: Pick<Atmosphere, "sky">): Tint {
	const { day, dusk } = hourOf(light);
	const [white, low] = [day * 1.05, dusk * 0.5];
	return [white + low, white * 0.95 + low * 0.78, white * 0.84 + low * 0.52];
}

const still = { cloud: 0, rain: 0, snow: 0, wet: 0, cover: 0, thick: 0 };
/** What the hour and the weather on Earth come to in there: for all that is built, and for one who walks by it. */
export const indoors = {
	/** Its lamps are always on, and no sun throws a shadow. */
	street: (light: Atmosphere): Atmosphere => ({
		...light,
		...still,
		cloud: 1,
		night: 1,
		sunStrength: 0,
	}),
	/** For what grows there: the ceilings' lamps right above, and as much light again from the walls and the floor. */
	grove(light: Atmosphere, sunny = 0): Atmosphere {
		// (By night leaves would be all but black in what is left on: they are given more of it.)
		const more = 1 + 1.9 * hourOf(light).night;
		const [r, g, b] = lampsAt(light, "room").map((c) => c * more) as [
			number,
			number,
			number,
		];
		// (`sunny`: 0 to 1, how much of the sun comes in there just now.)
		const sun = sunInAt(light).map((c) => c * 0.75 * sunny) as [
			number,
			number,
			number,
		];
		return {
			...light,
			...still,
			sun: [0, 1, 0],
			sunStrength: 0.62,
			// (A little less green than the lamps: under them leaves would be the brightest thing in there.)
			sunColour: [r + sun[0], g * 0.92 + sun[1], b + sun[2]],
			skyAmbient: [r * 0.6, g * 0.55, b * 0.62],
			groundAmbient: [r * 0.4, g * 0.36, b * 0.4],
			// (No haze: it would have the colour of a sky that is not there.)
			visibility: 1e6,
		};
	},
	/** The ceilings' lamps stand in the sun's place, and when the sun does come in there they are the less of the two. */
	figure(light: Atmosphere, sunny = 0): Atmosphere {
		const [lamps, sun] = [lampsAt(light, "house"), sunInAt(light)];
		const both = lamps.map((c, i) => c + 1.4 * sunny * sun[i]!);
		const most = Math.max(...both);
		return {
			...light,
			...still,
			sun: [0, 1, 0],
			sunStrength: 0.7 + 0.16 * sunny * Math.min(1, sun[0]),
			sunColour: [both[0]! / most, both[1]! / most, both[2]! / most],
			night: hourOf(light).night * 0.7,
		};
	},
};
