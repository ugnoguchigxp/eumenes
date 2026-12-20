import {
	defaultTrainChoice,
	type SceneryChoice,
	type TrainTime,
	type TrainWeather,
} from "./environment";

/** The colours of the sky and the light on the town at one moment of the local day. */
export type Daylight = {
	/** Towards the sun (or the moon at night), with y up; the window looks along -z. */
	sun: [number, number, number];
	/** The sun's height above the horizon, in degrees (negative at night). */
	elevation: number;
	sunColour: [number, number, number];
	/** How strongly the sun (or the moon) lights the faces turned to it. */
	sunStrength: number;
	skyTop: [number, number, number];
	horizon: [number, number, number];
	/** Light from above and from the ground on faces turned away from the sun. */
	skyAmbient: [number, number, number];
	groundAmbient: [number, number, number];
	/** 0 by day, 1 at night: windows light up and stars come out. */
	night: number;
};

type Key = {
	at: number;
	top: number[];
	horizon: number[];
	sun: number[];
	strength: number;
	sky: number[];
	ground: number[];
};
/**
 * Keyed by the sun's height in degrees. Every colour is already muted, a pure hue with about
 * 40 percent grey in it, so the window behind the figure never shouts.
 */
const keys: Key[] = [
	{
		at: -18,
		top: [0.07, 0.09, 0.14],
		horizon: [0.14, 0.17, 0.25],
		sun: [0.5, 0.56, 0.68],
		strength: 0.16,
		sky: [0.2, 0.22, 0.3],
		ground: [0.12, 0.12, 0.15],
	},
	{
		at: -7,
		top: [0.13, 0.16, 0.27],
		horizon: [0.42, 0.33, 0.38],
		sun: [0.62, 0.5, 0.52],
		strength: 0.2,
		sky: [0.22, 0.23, 0.31],
		ground: [0.12, 0.11, 0.13],
	},
	{
		at: 0,
		top: [0.26, 0.34, 0.52],
		horizon: [0.8, 0.56, 0.42],
		sun: [0.97, 0.66, 0.51],
		strength: 1.11,
		sky: [0.22, 0.27, 0.4],
		ground: [0.14, 0.13, 0.14],
	},
	{
		at: 9,
		top: [0.35, 0.48, 0.68],
		horizon: [0.82, 0.71, 0.58],
		sun: [0.97, 0.81, 0.6],
		strength: 1.28,
		sky: [0.26, 0.33, 0.46],
		ground: [0.18, 0.17, 0.17],
	},
	{
		at: 24,
		top: [0.36, 0.52, 0.74],
		horizon: [0.72, 0.79, 0.84],
		sun: [0.97, 0.9, 0.76],
		strength: 1.36,
		sky: [0.28, 0.36, 0.49],
		ground: [0.2, 0.2, 0.21],
	},
];

function blend(a: number[], b: number[], t: number) {
	return [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as [
		number,
		number,
		number,
	];
}

/** The weather as numbers, so one kind can turn into another. */
export type Weather = {
	/** Share of the sky under cloud, and how thick and dark the cloud is. */
	cloud: number;
	thick: number;
	/** How much of the sun's light gets through. */
	sun: number;
	/** How far one sees, as a share of a clear day's. */
	visibility: number;
	/** Wet roofs and ground; rain falling; snow falling; mist; snow lying; rough water. */
	wet: number;
	rain: number;
	snow: number;
	fog: number;
	cover: number;
	waves: number;
	/** Towering summer cloud on the horizon. */
	tower: number;
};
const weathers: Record<Exclude<TrainWeather, "auto">, Weather> = {
	clear: {
		cloud: 0.02,
		thick: 0.2,
		sun: 1,
		visibility: 1.3,
		wet: 0,
		rain: 0,
		snow: 0,
		fog: 0,
		cover: 0,
		waves: 0.2,
		tower: 0.6,
	},
	fine: {
		cloud: 0.3,
		thick: 0.4,
		sun: 0.95,
		visibility: 1,
		wet: 0,
		rain: 0,
		snow: 0,
		fog: 0,
		cover: 0,
		waves: 0.3,
		tower: 0.35,
	},
	cloudy: {
		cloud: 0.85,
		thick: 0.8,
		sun: 0.35,
		visibility: 0.75,
		wet: 0,
		rain: 0,
		snow: 0,
		fog: 0.1,
		cover: 0,
		waves: 0.45,
		tower: 0,
	},
	drizzle: {
		cloud: 0.9,
		thick: 0.7,
		sun: 0.3,
		visibility: 0.6,
		wet: 0.6,
		rain: 0.35,
		snow: 0,
		fog: 0.15,
		cover: 0,
		waves: 0.5,
		tower: 0,
	},
	rain: {
		cloud: 1,
		thick: 0.95,
		sun: 0.2,
		visibility: 0.45,
		wet: 1,
		rain: 1,
		snow: 0,
		fog: 0.2,
		cover: 0,
		waves: 0.8,
		tower: 0,
	},
	fog: {
		cloud: 0.6,
		thick: 0.5,
		sun: 0.4,
		visibility: 0.18,
		wet: 0.3,
		rain: 0,
		snow: 0,
		fog: 1,
		cover: 0,
		waves: 0.2,
		tower: 0,
	},
	snow: {
		cloud: 0.95,
		thick: 0.7,
		sun: 0.35,
		visibility: 0.4,
		wet: 0.2,
		rain: 0,
		snow: 1,
		fog: 0.2,
		cover: 1,
		waves: 0.3,
		tower: 0,
	},
};

/**
 * What the window shows is drawn from these few numbers. A change of choice moves them, not the
 * colours, so a jump from noon to night passes through the evening's colours on its way.
 */
export type Inputs = {
	/** The sun's height in degrees, and 0 at sunrise to 1 at sunset (at night, the moon's way back). */
	elevation: number;
	arc: number;
	/** 0 to 4 through the year: spring, summer, autumn, winter, each one long. */
	season: number;
	/** Share of the windows lit at night: fewer after midnight. */
	lit: number;
	weather: Weather;
};

/** The season of a date: 0 at the start of March, 1 of June, 2 of September, 3 of December. */
export function seasonOf(date: Date) {
	const month = (date.getMonth() + 10) % 12;
	const days = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
	return (month + (date.getDate() - 1) / days) / 3;
}
/** Days with more light in summer, as at a middle latitude in the north. */
function sunOf(season: number) {
	const summer = Math.cos((2 * Math.PI * (season - 1.25)) / 4);
	return { length: 12 + 2.3 * summer, highest: 55 + 23 * summer };
}

/** Each chosen time of day as the sun's height and its way across the sky. */
const times: Record<
	Exclude<TrainTime, "auto">,
	(highest: number) => [number, number, number]
> = {
	dawn: () => [-5, 0, 1],
	morning: () => [14, 0.18, 1],
	day: (highest) => [highest, 0.5, 1],
	evening: () => [18, 0.78, 1],
	sunset: () => [2, 0.97, 1],
	dusk: () => [-5, 1, 1],
	night: () => [-20, 0.75, 1],
	midnight: () => [-30, 0.5, 0.45],
};

/** How long one spell of weather lasts, in minutes, and the share of it spent turning into the next. */
const SPELL = 30;
const TURNING = 0.35;

/** A spell's own number from 0 to 1, the same for everyone at the same time. */
function spellRoll(spell: number) {
	let h = Math.imul(spell ^ 0x2c1b3c6d, 0x297a2d39);
	h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
	h ^= h >>> 13;
	return (h >>> 0) / 4294967296;
}

/** Which weather a spell has, as likely as the season makes it: snow in winter, rain in the rainy season. */
function spellKind(
	spell: number,
	season: number,
): Exclude<TrainWeather, "auto"> {
	const winter = Math.max(0, Math.cos((2 * Math.PI * (season - 3.5)) / 4));
	const rainy = Math.exp(-(((season - 1.25) / 0.15) ** 2));
	const options: [Exclude<TrainWeather, "auto">, number][] = [
		["clear", 0.14],
		["fine", 0.34],
		["cloudy", 0.22],
		["drizzle", (0.09 + 0.15 * rainy) * (1 - 0.7 * winter)],
		["rain", (0.07 + 0.25 * rainy) * (1 - 0.7 * winter)],
		["fog", 0.05],
		["snow", 0.22 * winter],
	];
	let roll = spellRoll(spell) * options.reduce((sum, [, w]) => sum + w, 0);
	for (const [kind, weight] of options) {
		roll -= weight;
		if (roll <= 0) return kind;
	}
	return "fine";
}

/**
 * The weather by itself at `date`: spells of half an hour, each turning slowly into the next;
 * snow that has fallen lies on through the spell after.
 */
export function weatherOn(date: Date, season: number): Weather {
	const t = date.getTime() / 60000 / SPELL;
	const spell = Math.floor(t);
	const into = t - spell;
	const now = weathers[spellKind(spell, season)];
	const next = weathers[spellKind(spell + 1, season)];
	const before = weathers[spellKind(spell - 1, season)];
	const turn = Math.min(1, Math.max(0, (into - (1 - TURNING)) / TURNING));
	const eased = turn * turn * (3 - 2 * turn);
	const weather = { ...now };
	for (const key of Object.keys(weather) as (keyof Weather)[])
		weather[key] = now[key] + (next[key] - now[key]) * eased;
	// Snow lies on: through the end of its spell, and melting away through the spell after, so the
	// ground never whitens again at a spell's start.
	weather.cover = Math.max(weather.cover, now.cover, before.cover * (1 - into));
	return weather;
}

/** The numbers for `choice` at `date` (whose clock and calendar `auto` follows). */
export function inputsOf(date: Date, choice: SceneryChoice): Inputs {
	const season =
		choice.season === "auto"
			? seasonOf(date)
			: { spring: 0.5, summer: 1.5, autumn: 2.5, winter: 3.5 }[choice.season];
	const { length, highest } = sunOf(season);
	const weather =
		choice.weather === "auto"
			? weatherOn(date, season)
			: { ...weathers[choice.weather] };
	if (choice.time !== "auto") {
		const [elevation, arc, lit] = times[choice.time](highest);
		return { elevation, arc, season, lit, weather };
	}
	const hour =
		date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
	const rise = 11.8 - length / 2;
	const set = rise + length;
	// From ten at night the lights go out one by one, and come back between five and seven.
	const off =
		hour >= 22
			? (hour - 22) / 2
			: hour < 5
				? 1
				: hour < 7
					? 1 - (hour - 5) / 2
					: 0;
	const lit = 1 - 0.55 * off;
	if (hour >= rise && hour <= set) {
		const arc = (hour - rise) / length;
		return {
			elevation: Math.sin(Math.PI * arc) * highest,
			arc,
			season,
			lit,
			weather,
		};
	}
	const night = 24 - length;
	const since = (hour - set + 24) % 24;
	// The night light sweeps back from where the sun set to where it will rise, without a jump.
	return {
		elevation: -Math.sin((Math.PI * since) / night) * 30,
		arc: 1 - since / night,
		season,
		lit,
		weather,
	};
}

/** Part way from `a` to `b`; the season the short way round the year. */
export function lerpInputs(a: Inputs, b: Inputs, t: number): Inputs {
	const mixed = (x: number, y: number) => x + (y - x) * t;
	let turn = b.season - a.season;
	if (turn > 2) turn -= 4;
	if (turn < -2) turn += 4;
	const weather = { ...a.weather };
	for (const key of Object.keys(weather) as (keyof Weather)[])
		weather[key] = mixed(a.weather[key], b.weather[key]);
	return {
		elevation: mixed(a.elevation, b.elevation),
		arc: mixed(a.arc, b.arc),
		season: (a.season + turn * t + 4) % 4,
		lit: mixed(a.lit, b.lit),
		weather,
	};
}

type Rgb = [number, number, number];
/** What grows, by season: keyed through the year and blended between the keys. */
type Growth = {
	at: number;
	/** Leaves of broadleaf trees; of evergreens; how bare the broadleaf trees are; cherry in bloom. */
	leaf: number[];
	evergreen: number[];
	bare: number;
	blossom: number;
	/** The rice fields: their colour, how much water shows, how far the seedlings stand in rows. */
	field: number[];
	water: number;
	rows: number;
	/** Snow on the mountains above this height, in metres. */
	snowLine: number;
};
const growth: Growth[] = [
	{
		at: 0.15,
		leaf: [0.52, 0.56, 0.42],
		evergreen: [0.3, 0.38, 0.3],
		bare: 0.5,
		blossom: 0.4,
		field: [0.5, 0.45, 0.37],
		water: 0.2,
		rows: 0,
		snowLine: 900,
	},
	{
		at: 0.45,
		leaf: [0.54, 0.64, 0.42],
		evergreen: [0.3, 0.4, 0.3],
		bare: 0,
		blossom: 1,
		field: [0.48, 0.46, 0.4],
		water: 0.9,
		rows: 0,
		snowLine: 1600,
	},
	{
		at: 0.9,
		leaf: [0.42, 0.56, 0.36],
		evergreen: [0.27, 0.37, 0.28],
		bare: 0,
		blossom: 0,
		field: [0.46, 0.52, 0.4],
		water: 0.75,
		rows: 1,
		snowLine: 3000,
	},
	{
		at: 1.5,
		leaf: [0.3, 0.43, 0.28],
		evergreen: [0.23, 0.33, 0.25],
		bare: 0,
		blossom: 0,
		field: [0.36, 0.5, 0.3],
		water: 0,
		rows: 0.4,
		snowLine: 9000,
	},
	{
		at: 2.3,
		leaf: [0.36, 0.44, 0.3],
		evergreen: [0.24, 0.33, 0.25],
		bare: 0,
		blossom: 0,
		field: [0.68, 0.6, 0.36],
		water: 0,
		rows: 0.2,
		snowLine: 9000,
	},
	{
		at: 2.75,
		leaf: [0.68, 0.44, 0.32],
		evergreen: [0.26, 0.33, 0.26],
		bare: 0.15,
		blossom: 0,
		field: [0.56, 0.5, 0.38],
		water: 0,
		rows: 0,
		snowLine: 2600,
	},
	// Mid-December: most broadleaf trees bare, a few withered leaves holding on.
	{
		at: 3.1,
		leaf: [0.52, 0.4, 0.33],
		evergreen: [0.265, 0.32, 0.265],
		bare: 0.8,
		blossom: 0,
		field: [0.53, 0.47, 0.38],
		water: 0,
		rows: 0,
		snowLine: 1400,
	},
	{
		at: 3.5,
		leaf: [0.44, 0.38, 0.33],
		evergreen: [0.27, 0.31, 0.27],
		bare: 1,
		blossom: 0,
		field: [0.5, 0.45, 0.38],
		water: 0,
		rows: 0,
		snowLine: 600,
	},
	// Late February: still bare; the buds open from March.
	{
		at: 3.95,
		leaf: [0.46, 0.4, 0.34],
		evergreen: [0.28, 0.33, 0.28],
		bare: 0.95,
		blossom: 0,
		field: [0.5, 0.45, 0.38],
		water: 0.05,
		rows: 0,
		snowLine: 750,
	},
];
function grown(season: number) {
	const keys = [...growth, { ...growth[0]!, at: growth[0]!.at + 4 }];
	const at = season < growth[0]!.at ? season + 4 : season;
	let index = 0;
	while (index < keys.length - 2 && at > keys[index + 1]!.at) index++;
	const a = keys[index]!;
	const b = keys[index + 1]!;
	const t = Math.min(1, Math.max(0, (at - a.at) / (b.at - a.at)));
	const n = (x: number, y: number) => x + (y - x) * t;
	return {
		leaf: blend(a.leaf, b.leaf, t),
		evergreen: blend(a.evergreen, b.evergreen, t),
		bare: n(a.bare, b.bare),
		blossom: n(a.blossom, b.blossom),
		field: blend(a.field, b.field, t),
		water: n(a.water, b.water),
		rows: n(a.rows, b.rows),
		snowLine: n(a.snowLine, b.snowLine),
	};
}

export type Atmosphere = Daylight &
	Omit<Weather, "visibility" | "sun"> &
	Omit<Growth, "at" | "leaf" | "evergreen" | "field"> & {
		lit: number;
		/** Metres at which the air has taken most of a far thing's colour. */
		visibility: number;
		/** How white the haze is: mist, spring air. */
		haze: number;
		leaf: Rgb;
		evergreen: Rgb;
		field: Rgb;
		season: number;
		autumn: number;
	};

function greyed(colour: Rgb, amount: number, level = 1): Rgb {
	const luma = colour[0] * 0.3 + colour[1] * 0.59 + colour[2] * 0.11;
	return colour.map((c) => (c + (luma - c) * amount) * level) as Rgb;
}

/** Every colour and amount the window needs, from the numbers. */
export function atmosphere(inputs: Inputs): Atmosphere {
	const { elevation, arc, season, weather } = inputs;
	const up = Math.max(elevation, 8) * (Math.PI / 180);
	const across = -Math.cos(Math.PI * arc);
	// The sun is behind the train for most of the day, so the walls facing the window take its
	// light and their sides fall in shade; morning and evening it comes low from either side.
	const deep = -0.3 + 0.95 * Math.sin(Math.PI * arc);
	const flat = Math.hypot(across, deep);
	const sun: Rgb = [
		(across / flat) * Math.cos(up),
		Math.sin(up),
		(deep / flat) * Math.cos(up),
	];
	let index = 0;
	while (index < keys.length - 2 && elevation > keys[index + 1]!.at) index++;
	const a = keys[index]!;
	const b = keys[index + 1]!;
	const t = Math.min(1, Math.max(0, (elevation - a.at) / (b.at - a.at)));
	// Calm colours: the season's greens and golds with a good share of grey in them.
	const raw = grown(season);
	const grows = {
		...raw,
		leaf: greyed(raw.leaf, 0.3),
		evergreen: greyed(raw.evergreen, 0.25),
		field: greyed(raw.field, 0.35),
	};
	const summer = Math.max(0, Math.cos((2 * Math.PI * (season - 1.5)) / 4));
	const winter = Math.max(0, Math.cos((2 * Math.PI * (season - 3.5)) / 4));
	const spring = Math.max(0, Math.cos((2 * Math.PI * (season - 0.5)) / 4));
	const autumn = Math.max(0, Math.cos((2 * Math.PI * (season - 2.5)) / 4));
	// Overcast: colour drains from the sky and the light, and the light comes from all round.
	const grey = weather.cloud * weather.thick;
	const dim = 1 - 0.3 * grey;
	let skyTop = greyed(blend(a.top, b.top, t), grey * 0.85, dim);
	let horizon = greyed(
		blend(a.horizon, b.horizon, t),
		grey * 0.8,
		1 - 0.18 * grey,
	);
	// Summer skies a deeper blue on clear days; winter air a little cooler.
	skyTop = blend(
		skyTop,
		[skyTop[0] * 0.85, skyTop[1] * 0.98, skyTop[2] * 1.08],
		summer * (1 - grey),
	);
	const cool: Rgb = [0.95, 0.98, 1.04];
	horizon = horizon.map((c, i) => c * (1 + (cool[i]! - 1) * winter)) as Rgb;
	// Mist and spring haze whiten the far air.
	const haze = Math.min(1, weather.fog * 0.9 + spring * 0.35 * (1 - grey));
	const mist: Rgb = greyed(horizon, 1, 1.08);
	horizon = blend(
		horizon,
		mist.map((c) => Math.min(0.86, c + 0.08)),
		haze * 0.7,
	);
	const clearSky = blend(a.sky, b.sky, t);
	const skyAmbient = blend(clearSky, greyed(clearSky, 1, 1.38), grey * 0.75);
	const clearGround = blend(a.ground, b.ground, t);
	const groundAmbient = blend(
		clearGround,
		greyed(clearGround, 1, 1.25),
		grey * 0.6,
	);
	const clearAir = 1 + 0.15 * autumn - 0.2 * spring;
	return {
		sun,
		elevation,
		sunColour: greyed(blend(a.sun, b.sun, t), grey * 0.7),
		sunStrength: (a.strength + (b.strength - a.strength) * t) * weather.sun,
		skyTop,
		horizon,
		skyAmbient,
		groundAmbient,
		night: Math.min(1, Math.max(0, (3 - elevation) / 9)),
		lit: inputs.lit,
		visibility: 1900 * weather.visibility * clearAir,
		haze,
		cloud: weather.cloud,
		thick: weather.thick,
		wet: weather.wet,
		rain: weather.rain,
		snow: weather.snow,
		fog: weather.fog,
		cover: weather.cover,
		waves: weather.waves,
		tower: weather.tower * summer,
		/** How far the broadleaf trees have turned: most in late autumn. */
		autumn: Math.max(0, Math.cos((2 * Math.PI * (season - 2.65)) / 4)) ** 3,
		...grows,
		season,
	};
}

/** The local day at `date` in fine weather: where the sun stands and what colour everything takes. */
export function daylight(date: Date): Atmosphere {
	return atmosphere(inputsOf(date, defaultTrainChoice));
}
