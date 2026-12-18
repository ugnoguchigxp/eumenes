import type {
	DeliveryEmotion,
	SpeechDelivery,
} from "../../../../../api/domains/delivery/contracts";

export type SpeechTone = SpeechDelivery["tone"];

/** How strongly the ribbons follow the agent; "off" draws none. */
export const ribbonStrengths = ["off", "subtle", "standard", "rich"] as const;
export type RibbonStrength = (typeof ribbonStrengths)[number];

type Rgb = readonly [number, number, number];
/** One colour for each bundle of ribbons. */
type Tints = readonly [Rgb, Rgb, Rgb, Rgb, Rgb];

/**
 * One look of the ribbons. Distances are in the flight's own units: the area is about 380 of them
 * high where the figure stands.
 */
export type RibbonLook = {
	tints: Tints;
	/** Brightness before the chosen strength. */
	glow: number;
	/** Visible ribbons, 0 to RIBBON_COUNT. */
	count: number;
	/** Thickness of every ribbon, 1 as they are made. */
	width: number;
	/** How far the ribbons roam around the figure, 1 as they are made. */
	reach: number;
	/** The whole flight moved up (down when negative). */
	lift: number;
	/** The whole flight moved away from the viewer (nearer when negative). */
	depth: number;
	/** How far the ribbons of a bundle come apart and cross. */
	tangle: number;
	/** 1 flows freely; 0 holds the ribbons where they are. */
	ease: number;
	/** The ring above the head. */
	ring: number;
};

/** How much grey every colour is mixed with: pure hues behind the figure are tiring to look at. */
const greyShare = 0.4;

/** The colour as the ribbons wear it: the given hue, calmed with grey. */
function rgb(hex: string): Rgb {
	const value = Number.parseInt(hex.slice(1), 16);
	const calm = (channel: number) =>
		(channel / 255) * (1 - greyShare) + 0.5 * greyShare;
	return [calm(value >> 16), calm((value >> 8) & 255), calm(value & 255)];
}

/** Five colours running from one to the other. */
function between(from: string, to: string): Tints {
	const a = rgb(from);
	const b = rgb(to);
	const at = (t: number): Rgb => [
		a[0] + (b[0] - a[0]) * t,
		a[1] + (b[1] - a[1]) * t,
		a[2] + (b[2] - a[2]) * t,
	];
	return [at(0), at(0.25), at(0.5), at(0.75), at(1)];
}

const rest: RibbonLook = {
	// With no feeling every bundle has a hue of its own.
	tints: [
		rgb("#e8821e"),
		rgb("#2fb5a0"),
		rgb("#c02fd0"),
		rgb("#e6c21a"),
		rgb("#2f6fe0"),
	],
	glow: 0.75,
	count: 5,
	width: 1,
	reach: 1,
	lift: 0,
	depth: 0,
	tangle: 0,
	ease: 1,
	ring: 0,
};

/** What the figure is doing when no feeling colours the ribbons. Colour never changes here. */
export const stateLooks = {
	idle: rest,
	listening: { ...rest, glow: 0.6, width: 0.7 },
	thinking: { ...rest, glow: 0.65, count: 4, width: 0.6, ring: 1 },
	speaking: { ...rest, glow: 0.9, count: 7 },
} satisfies Record<string, RibbonLook>;

/** How fast the ribbons fly in each state, before the tone of voice. */
export const statePace = {
	idle: 0.55,
	listening: 0.1,
	thinking: 0.7,
	speaking: 1,
} satisfies Record<keyof typeof stateLooks, number>;

const voiced = stateLooks.speaking;

/** Near feelings share one family: the face and the emoji tell them apart. */
const families = {
	warm: {
		...voiced,
		tints: between("#f07a1a", "#f5b942"),
		count: 6,
		reach: 0.85,
		lift: -40,
	},
	lively: {
		...voiced,
		tints: between("#ffc400", "#ff3f8e"),
		glow: 1,
		count: 10,
		reach: 1.1,
		lift: 60,
		ease: 1.25,
	},
	close: {
		...voiced,
		tints: between("#ff8fa6", "#ffc9a8"),
		glow: 0.8,
		count: 4,
		width: 0.9,
		reach: 0.6,
		ease: 0.7,
	},
	shy: {
		...voiced,
		tints: between("#ff5f8f", "#ff9db5"),
		glow: 0.8,
		count: 3,
		width: 0.8,
		reach: 0.45,
		lift: 90,
		ease: 0.7,
	},
	toward: {
		...voiced,
		tints: between("#12c7a8", "#2fa8ff"),
		count: 6,
		depth: -120,
	},
	startled: {
		...voiced,
		tints: between("#cfeeff", "#7fd0ff"),
		glow: 1,
		count: 8,
	},
	clouded: {
		...voiced,
		tints: between("#6a5acd", "#4a6aa8"),
		glow: 0.7,
		count: 6,
		tangle: 1,
		ease: 0.7,
	},
	sunk: {
		...voiced,
		tints: between("#1f4fb0", "#2a3f90"),
		glow: 0.6,
		count: 4,
		reach: 0.7,
		lift: -260,
		ease: 0.4,
	},
	withdrawn: {
		...voiced,
		tints: between("#6f8a7a", "#8a9a80"),
		glow: 0.55,
		count: 4,
		width: 0.8,
		depth: 500,
	},
	taut: {
		...voiced,
		tints: between("#8a2a5c", "#6a2450"),
		glow: 0.6,
		count: 4,
		ease: 0.1,
	},
} satisfies Record<string, RibbonLook>;

export type RibbonFamily = keyof typeof families;

const emotionFamily: Record<Exclude<DeliveryEmotion, "none">, RibbonFamily> = {
	warmth: "warm",
	relief: "warm",
	joy: "lively",
	enjoyment: "lively",
	admiration: "lively",
	empathy: "close",
	apologetic: "close",
	shy: "shy",
	curiosity: "toward",
	surprise: "startled",
	confusion: "clouded",
	worry: "clouded",
	sadness: "sunk",
	wry: "withdrawn",
	dislike: "withdrawn",
	anger: "taut",
};

export function ribbonFamily(emotion?: DeliveryEmotion): RibbonFamily | null {
	return emotion && emotion !== "none" ? emotionFamily[emotion] : null;
}

export const familyLook = (family: RibbonFamily): RibbonLook =>
	families[family];

/** The tone of voice shapes the movement and never the colour. */
export type RibbonTone = {
	/** How fast the ribbons fly. */
	flow: number;
	/** Above 1 the ribbons turn in tighter curls, below 1 in longer arcs. */
	curl: number;
	/** How far the light spreads around the ribbons. */
	halo: number;
	/** How far the voice's loudness widens the ribbons. */
	swell: number;
	/** How far the ribbons of a bundle come apart. */
	uneven: number;
};

export const tones: Record<SpeechTone, RibbonTone> = {
	natural: { flow: 1, curl: 1, halo: 1, swell: 1, uneven: 0 },
	bright: { flow: 1.3, curl: 1.06, halo: 1.1, swell: 1.1, uneven: 0 },
	excited: { flow: 1.8, curl: 1.15, halo: 1.2, swell: 1.3, uneven: 0 },
	gentle: { flow: 0.6, curl: 0.94, halo: 1.3, swell: 0.7, uneven: 0 },
	soft: { flow: 0.55, curl: 0.9, halo: 1.4, swell: 0.35, uneven: 0 },
	serious: { flow: 0.55, curl: 0.92, halo: 0.6, swell: 0.6, uneven: 0 },
	firm: { flow: 1, curl: 0.88, halo: 0.6, swell: 0.8, uneven: 0 },
	wry: { flow: 1, curl: 1, halo: 1, swell: 0.8, uneven: 0.5 },
};

/** The user's choice scales how much there is to see; a judgment's confidence never does. */
export const strengths: Record<
	Exclude<RibbonStrength, "off">,
	{
		opacity: number;
		motion: number;
		/** Share of a look's ribbons that are shown. */
		count: number;
		/** Light spreading around the ribbons. */
		halo: number;
		/** Confetti and stars drifting among the ribbons. */
		dust: number;
	}
> = {
	subtle: { opacity: 0.8, motion: 0.85, count: 0.6, halo: 0.22, dust: 0 },
	standard: { opacity: 0.92, motion: 1, count: 0.8, halo: 0.3, dust: 0.6 },
	rich: { opacity: 1, motion: 1.15, count: 1, halo: 0.42, dust: 1 },
};
