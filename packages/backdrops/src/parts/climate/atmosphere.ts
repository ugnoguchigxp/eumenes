import { plainAir } from "../sky/air";
import {
	landLamp,
	type LandLamps,
	lightOf,
	monthOf,
	moonOn,
	skyOf,
	type SkyState,
} from "../sky/lamps";
import {
	defaultSceneryChoice,
	type SceneryChoice,
	type SceneryTime,
	type SceneryWeather,
} from "./choice";

/** The colours of the sky and the light on the town at one moment of the local day. */
export type Daylight = {
	/** The sky itself, with the sun, the moon and the stars where they stand (../sky). */
	sky: SkyState;
	/**
	 * Where the light on the land comes from, with y up; the window looks along -z. The sun, never
	 * lower than some degrees, or the moon; from overhead on a moonless night.
	 */
	sun: [number, number, number];
	/** The same by its parts, for a scene that has the sun and the moon stand elsewhere. */
	lamps: LandLamps;
	/** The sun's height above the horizon, in degrees (negative at night). */
	elevation: number;
	sunColour: [number, number, number];
	/** How strongly the sun (or the moon) lights the faces turned to it. */
	sunStrength: number;
	/** How much of it glitters on water: the sun's disc over the horizon, or the moon's. */
	glint: number;
	skyTop: [number, number, number];
	horizon: [number, number, number];
	/** Light from above and from the ground on faces turned away from the sun. */
	skyAmbient: [number, number, number];
	groundAmbient: [number, number, number];
	/** 0 by day, 1 at night: windows light up and stars come out. */
	night: number;
};

/**
 * By the sun's height in degrees: how strongly it lights the land, how bright the light from the
 * whole sky is there, and the light thrown up off the ground. The sky's and the sun's colours are
 * worked out (../sky).
 */
type Key = { at: number; strength: number; sky: number; ground: number[] };
const keys: Key[] = [
	{ at: -18, strength: 0, sky: 0.223, ground: [0.12, 0.12, 0.15] },
	{ at: -10, strength: 0, sky: 0.232, ground: [0.12, 0.113, 0.135] },
	{ at: -7, strength: 0.2, sky: 0.236, ground: [0.12, 0.11, 0.13] },
	{ at: 0, strength: 1.11, sky: 0.269, ground: [0.14, 0.13, 0.14] },
	{ at: 9, strength: 1.28, sky: 0.323, ground: [0.18, 0.17, 0.17] },
	{ at: 24, strength: 1.36, sky: 0.35, ground: [0.2, 0.2, 0.21] },
];
/** The land's light by night: the full moon's colour and strength, and what is left without a moon. */
const moonlight: [number, number, number] = [0.5, 0.56, 0.68];
const FULL_MOON = 0.16;
const NO_MOON = 0.04;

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
	/** How hard it blows on the mean, in metres a second (./wind.ts). */
	wind: number;
};
const weathers: Record<Exclude<SceneryWeather, "auto">, Weather> = {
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
		wind: 1,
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
		wind: 1.5,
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
		wind: 2,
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
		wind: 1.8,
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
		wind: 3,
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
		wind: 0.3,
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
		wind: 1.5,
	},
};

/**
 * What the window shows is drawn from these few numbers. A change of choice moves them, not the
 * colours, so a jump from noon to night passes through the evening's colours on its way.
 */
export type Inputs = {
	/** The sun's height in degrees, and its way round: 0 at sunrise, 1 at sunset, 2 at the next sunrise. */
	elevation: number;
	turn: number;
	/** The moon's month: 0 at the new moon, 0.5 at the full, 1 at the next new one. */
	month: number;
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

/** Where the sun stands in a season at an hour of the day: its height, and its way round (Inputs). */
function placeOf(season: number, hour: number) {
	const { length, highest } = sunOf(season);
	const since = (((hour - (11.8 - length / 2)) % 24) + 24) % 24;
	if (since <= length) {
		const turn = since / length;
		return { elevation: Math.sin(Math.PI * turn) * highest, turn };
	}
	const turn = 1 + (since - length) / (24 - length);
	return { elevation: Math.sin(Math.PI * turn) * 30, turn };
}
/** The hour at which the sun has come so far round. */
function hourOf(season: number, turn: number) {
	const { length } = sunOf(season);
	return (
		11.8 -
		length / 2 +
		(turn <= 1 ? turn * length : length + (turn - 1) * (24 - length))
	);
}
/**
 * Where the moon stands then. It lags behind the sun by its month's share of a day, on the way the
 * sun itself takes that share of a year later: so a full moon rises as the sun sets, and rides high
 * in winter.
 */
const moonOf = (season: number, turn: number, month: number) =>
	placeOf((season + 4 * month) % 4, hourOf(season, turn) - 24 * month);

/** Towards something at a height (degrees) on its way round. */
function towards(elevation: number, turn: number): [number, number, number] {
	const up = elevation * (Math.PI / 180);
	const across = -Math.cos(Math.PI * turn);
	// The sun is behind the train for most of the day, so the walls facing the window take its
	// light and their sides fall in shade; morning and evening it comes low from either side. By
	// night it goes round under the land ahead.
	const deep = -0.3 + 0.95 * Math.sin(Math.PI * turn);
	const flat = Math.hypot(across, deep);
	return [
		(across / flat) * Math.cos(up),
		Math.sin(up),
		(deep / flat) * Math.cos(up),
	];
}

/** Each chosen time of day as the sun's height, its way round, and the windows lit. */
const times: Record<
	Exclude<SceneryTime, "auto">,
	(highest: number) => [number, number, number]
> = {
	dawn: () => [-5, 0, 1],
	morning: () => [14, 0.18, 1],
	day: (highest) => [highest, 0.5, 1],
	evening: () => [18, 0.78, 1],
	sunset: () => [2, 0.97, 1],
	dusk: () => [-5, 1, 1],
	night: () => [-20, 1.25, 1],
	midnight: () => [-30, 1.5, 0.45],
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
): Exclude<SceneryWeather, "auto"> {
	const winter = Math.max(0, Math.cos((2 * Math.PI * (season - 3.5)) / 4));
	const rainy = Math.exp(-(((season - 1.25) / 0.15) ** 2));
	const options: [Exclude<SceneryWeather, "auto">, number][] = [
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
	const month = monthOf(date);
	const weather =
		choice.weather === "auto"
			? weatherOn(date, season)
			: { ...weathers[choice.weather] };
	if (choice.time !== "auto") {
		const [elevation, turn, lit] = times[choice.time](sunOf(season).highest);
		return { elevation, turn, month, season, lit, weather };
	}
	const hour =
		date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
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
	return { ...placeOf(season, hour), month, season, lit, weather };
}

/** Part way from `a` to `b`; the season, the sun and the month the short way round. */
export function lerpInputs(a: Inputs, b: Inputs, t: number): Inputs {
	const mixed = (x: number, y: number) => x + (y - x) * t;
	const round = (x: number, y: number, whole: number) => {
		const way = (((y - x + whole / 2) % whole) + whole) % whole;
		return (((x + (way - whole / 2) * t) % whole) + whole) % whole;
	};
	const weather = { ...a.weather };
	for (const key of Object.keys(weather) as (keyof Weather)[])
		weather[key] = mixed(a.weather[key], b.weather[key]);
	return {
		elevation: mixed(a.elevation, b.elevation),
		turn: round(a.turn, b.turn, 2),
		month: round(a.month, b.month, 1),
		season: round(a.season, b.season, 4),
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
	const { elevation, turn, month, season, weather } = inputs;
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
	const spring = Math.max(0, Math.cos((2 * Math.PI * (season - 0.5)) / 4));
	const autumn = Math.max(0, Math.cos((2 * Math.PI * (season - 2.5)) / 4));
	// Overcast: colour drains from the sky and the light, and the light comes from all round.
	const grey = weather.cloud * weather.thick;
	// Mist and spring haze whiten the far air.
	const haze = Math.min(1, weather.fog * 0.9 + spring * 0.35 * (1 - grey));
	const moon = moonOf(season, turn, month);
	const sky = skyOf(
		plainAir,
		{
			sun: towards(elevation, turn),
			moon: towards(moon.elevation, moon.turn),
			month,
		},
		{ grey, mist: haze, cloud: weather.cloud },
	);
	const light = lightOf(sky);
	const bright = a.sky + (b.sky - a.sky) * t;
	// The whole sky lights the land: what is overhead the most, but the glow low down too.
	const whole = greyed(blend(light.top, light.horizon, 0.3), 0.2, 1);
	const luma = whole[0] * 0.3 + whole[1] * 0.59 + whole[2] * 0.11;
	const clearSky = whole.map((c) => (c * bright) / luma) as Rgb;
	const skyAmbient = blend(clearSky, greyed(clearSky, 1, 1.38), grey * 0.75);
	// The sun lights the land, then the glow where it went down; once that is gone the moon does,
	// or without one, faintly, the whole night sky.
	const down = Math.min(1, Math.max(0, -elevation / 7));
	const glowing = Math.max(...light.horizon);
	const bySun = blend(
		greyed(light.sun, 0.12, 0.97),
		light.horizon.map((c) => (c * 0.62) / glowing),
		down,
	);
	const night = Math.min(1, Math.max(0, (-10 - elevation) / 8));
	const moonlit = FULL_MOON * moonOn(sky);
	const moonless = NO_MOON * (1 - moonOn(sky));
	const byNight = elevation < -10;
	// It comes round and changes its colour while there is next to none of it.
	const toNight = Math.min(1, Math.max(0, (-8 - elevation) / 4));
	const turned = toNight * toNight * (3 - 2 * toNight);
	const lamps: LandLamps = {
		sun: towards(Math.max(elevation, 8), turn),
		moon: towards(Math.max(moon.elevation, 8), moon.turn),
		bySun: 1 - turned,
		byMoon: (turned * moonlit) / (moonlit + moonless),
	};
	const strength = byNight
		? night * (moonlit + moonless)
		: a.strength + (b.strength - a.strength) * t;
	const glint = byNight
		? moonlit / (moonlit + moonless)
		: Math.min(1, Math.max(0, (elevation + 0.75) / 1.5));
	const clearGround = blend(a.ground, b.ground, t);
	const groundAmbient = blend(
		clearGround,
		greyed(clearGround, 1, 1.25),
		grey * 0.6,
	);
	const clearAir = 1 + 0.15 * autumn - 0.2 * spring;
	return {
		sky,
		sun: landLamp(lamps),
		lamps,
		elevation,
		sunColour: greyed(blend(bySun, moonlight, turned), grey * 0.7),
		sunStrength: strength * weather.sun,
		glint,
		skyTop: light.top,
		horizon: light.horizon,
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
		wind: weather.wind,
		/** How far the broadleaf trees have turned: most in late autumn. */
		autumn: Math.max(0, Math.cos((2 * Math.PI * (season - 2.65)) / 4)) ** 3,
		...grows,
		season,
	};
}

/** The local day at `date` in fine weather: where the sun stands and what colour everything takes. */
export function daylight(date: Date): Atmosphere {
	return atmosphere(inputsOf(date, defaultSceneryChoice));
}
