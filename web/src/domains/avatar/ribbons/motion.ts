import type { DeliveryEmotion } from "../../../../../api/domains/delivery/contracts";
import { BUNDLE_COUNT, RIBBON_COUNT, bundles, createFlight } from "./flight";
import {
	familyLook,
	ribbonFamily,
	stateLooks,
	statePace,
	strengths,
	tones,
	type RibbonFamily,
	type RibbonLook,
	type RibbonStrength,
	type SpeechTone,
} from "./look";

export { RIBBON_COUNT } from "./flight";

/** What the ribbons follow in one frame. Every value is already judged elsewhere. */
export type RibbonInput = {
	/** The accepted feeling of what the agent is saying or showing. */
	emotion?: DeliveryEmotion;
	tone?: SpeechTone;
	/** The agent is saying or showing something now. */
	expressing: boolean;
	speaking: boolean;
	/** The utterance it belongs to: clauses of one utterance never restart an effect. */
	utterance?: string;
	/** What the figure does while it expresses nothing. */
	phase: "neutral" | "listening" | "thinking";
	/** Loudness of the agent's voice, 0 to 1. */
	level: number;
	/** The figure's horizontal centre, 0 (left) to 1. */
	anchor: number;
	/** Reduced motion: the ribbons stay where they are and only change colour. */
	still: boolean;
};

/** Everything one picture of the ribbons needs. The arrays are reused from frame to frame. */
export type RibbonFrame = {
	/** Every ribbon's points, newest first (see SPINE_STRIDE). */
	spine: Float32Array;
	/** Changes whenever `spine` did. */
	revision: number;
	/** Points laid along every ribbon so far: how far the flight has come. */
	points: number;
	/** Per ribbon: red, green, blue at its head, then its thickness (0 hides it). */
	start: Float32Array;
	/** Per ribbon: red, green, blue at its tail, then its brightness. */
	end: Float32Array;
	/** The slow turn of the whole flight, three columns of a rotation. */
	tilt: Float32Array;
	/** How the whole flight is placed around the figure. */
	pose: {
		scale: number;
		lift: number;
		depth: number;
		/** The figure's horizontal centre, 0 (left) to 1. */
		anchor: number;
	};
	opacity: number;
	/** Light spreading around the ribbons. */
	halo: number;
	/** How visible the confetti and stars are, and the clock they drift by. */
	dust: number;
	clock: number;
	/** The ribbons' light on the figure itself: red, green, blue and how much of it there is. */
	light: Float32Array;
	/** Something is still moving or easing, so another frame is needed. */
	moving: boolean;
};

/** After speech the feeling's colour stays this long before it eases back. */
export const afterglowSeconds = 1.5;
const settle = { express: 0.5, attend: 0.18, rest: 1.1, still: 0.6 };
/** Points laid per second while the agent speaks naturally. */
const pointsPerSecond = 60;
const maxPointsPerFrame = 16;
/** The most a path may change from one point to the next. */
const pathStep = { tangle: 0.03, curl: 0.004, ring: 0.025 };

const eased = [
	"glow",
	"lit",
	"opacity",
	"halo",
	"count",
	"width",
	"reach",
	"lift",
	"depth",
	"tangle",
	"ring",
	"flow",
	"curl",
	"swell",
] as const;
type Eased = Record<(typeof eased)[number], number>;
/** What reduced motion still lets ease: light and colour, never shape or place. */
const lightOnly = new Set<keyof Eased>(["glow", "lit", "opacity", "halo"]);

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const towards = (value: number, goal: number, most: number) =>
	value + Math.min(most, Math.max(-most, goal - value));

/** One quick opening that falls back: the fastest movement the ribbons make. */
function burstAt(age: number) {
	if (age < 0.12) return age / 0.12;
	return Math.exp(-(age - 0.12) / 0.45);
}

/**
 * Turns feeling, tone, loudness and state into the ribbons' next frame. It only presents what it
 * is given: nothing here judges a feeling or delays the agent.
 */
export function createRibbonMotion(seed?: number) {
	const flight = createFlight(seed);
	const first = stateLooks.idle;
	const now: Eased = {
		glow: 0,
		lit: 0,
		opacity: 0,
		halo: 0,
		count: first.count,
		width: first.width,
		reach: first.reach,
		lift: first.lift,
		depth: first.depth,
		tangle: first.tangle,
		ring: first.ring,
		flow: 0,
		curl: 1,
		swell: 1,
	};
	const tints = new Float32Array(first.tints.flat());
	let level = 0;
	let mood: RibbonFamily | null = null;
	let spoke = false;
	let expressed = false;
	let hold = 0;
	let burstFor: string | undefined;
	let burstAge = Number.POSITIVE_INFINITY;
	let started = false;
	let pending = 0;
	/** How the last point was laid; the next ones move on from there. */
	const laid = { tangle: now.tangle, curl: now.curl, ring: now.ring };
	const frame: RibbonFrame = {
		spine: flight.spine,
		revision: flight.revision,
		points: flight.points,
		start: new Float32Array(RIBBON_COUNT * 4),
		end: new Float32Array(RIBBON_COUNT * 4),
		tilt: flight.tilt,
		pose: { scale: 1, lift: 0, depth: 0, anchor: 0.5 },
		opacity: 0,
		halo: 0,
		dust: 0,
		clock: 0,
		light: new Float32Array(4),
		moving: false,
	};

	/** Which feeling colours the ribbons now, and for how long after the agent stops. */
	function follow(input: RibbonInput, dt: number, thinking: boolean) {
		if (input.expressing) {
			// Each time the agent starts, only what it says now decides whether it spoke.
			if (!expressed) spoke = false;
			mood = ribbonFamily(input.emotion);
			spoke ||= input.speaking;
			hold = mood && spoke ? afterglowSeconds : 0;
		} else if (thinking || !mood) {
			// The next answer is on its way: whatever colour was left goes at once.
			mood = null;
			spoke = false;
			hold = 0;
		} else {
			hold -= dt;
			if (hold <= 0) {
				mood = null;
				spoke = false;
				hold = 0;
			}
		}
		expressed = input.expressing;
	}

	/** `elapsed`: seconds since the previous frame; a long pause counts as a tenth of a second. */
	function step(
		elapsed: number,
		input: RibbonInput,
		strength: Exclude<RibbonStrength, "off">,
	): RibbonFrame {
		// A value that is not a number must not get into what the frames accumulate.
		const dt = Number.isFinite(elapsed)
			? Math.min(0.1, Math.max(0, elapsed))
			: 0;
		const listening = !input.expressing && input.phase === "listening";
		const thinking = !input.expressing && input.phase === "thinking";
		follow(input, dt, thinking);
		const state = input.expressing
			? "speaking"
			: input.phase === "neutral"
				? "idle"
				: input.phase;
		const coloured = mood ? familyLook(mood) : null;
		// A voice conversation listens as soon as the agent stops, and the screen cannot tell that from
		// the user cutting in: the ribbons level at once either way and the colour keeps its afterglow.
		const shaped: RibbonLook = input.still
			? stateLooks.idle
			: listening
				? stateLooks.listening
				: (coloured ?? stateLooks[state]);
		const colours = coloured ?? stateLooks[state];
		const tone =
			tones[(input.expressing && !input.still && input.tone) || "natural"];
		const pace =
			statePace[listening ? "listening" : coloured ? "speaking" : state];
		const scale = strengths[strength];
		const target: Eased = {
			glow: input.still
				? Math.max(colours.glow, shaped.glow)
				: listening
					? shaped.glow
					: colours.glow,
			lit: coloured ? 1 : 0,
			opacity: scale.opacity,
			halo: scale.halo * tone.halo,
			count: shaped.count * scale.count,
			width: shaped.width,
			reach: shaped.reach,
			lift: shaped.lift,
			depth: shaped.depth,
			tangle: Math.max(tone.uneven, shaped.tangle),
			ring: shaped.ring,
			flow: input.still ? 0 : tone.flow * pace * shaped.ease * scale.motion,
			curl: tone.curl,
			swell: tone.swell,
		};
		// New ribbons come in by becoming less see-through, in their own colours from the first frame:
		// rising from no light at all would show them black.
		if (!started) {
			now.glow = target.glow;
			now.halo = target.halo;
		}
		started = true;
		const time = input.still
			? settle.still
			: input.expressing
				? settle.express
				: listening || thinking
					? settle.attend
					: settle.rest;
		const blend = 1 - Math.exp(-dt / time);
		// While listening the shape is quick but the colour leaves as gently as it does at rest.
		const tint = listening ? 1 - Math.exp(-dt / settle.rest) : blend;
		let apart = 0;
		for (const key of eased) {
			// Reduced motion: nothing moves to a new place; only light and colour ease.
			if (input.still && !lightOnly.has(key)) now[key] = target[key];
			else now[key] += (target[key] - now[key]) * blend;
			if (lightOnly.has(key))
				apart = Math.max(apart, Math.abs(target[key] - now[key]));
		}
		for (let b = 0; b < BUNDLE_COUNT; b++)
			for (let c = 0; c < 3; c++) {
				const at = b * 3 + c;
				tints[at]! += (colours.tints[b]![c]! - tints[at]!) * tint;
				apart = Math.max(apart, Math.abs(colours.tints[b]![c]! - tints[at]!));
			}
		const loud =
			input.speaking && !input.still && Number.isFinite(input.level)
				? clamp01(input.level)
				: 0;
		level +=
			(loud - level) * (1 - Math.exp(-dt / (loud > level ? 0.05 : 0.18)));

		if (
			mood === "startled" &&
			input.expressing &&
			!input.still &&
			burstFor !== input.utterance
		) {
			burstFor = input.utterance;
			burstAge = 0;
		} else burstAge += dt;
		if (!input.expressing && !mood) burstFor = undefined;
		const burst = input.still ? 0 : burstAt(burstAge);

		if (!input.still) {
			// The path is the same at any pace: a slower flight only lays its points less often.
			pending += dt * pointsPerSecond * now.flow;
			const points = Math.min(maxPointsPerFrame, Math.floor(pending));
			pending = points === maxPointsPerFrame ? 0 : pending - points;
			// The voice is written into the ribbon as it is laid: louder stretches are wider.
			// A path changes only a little from one point to the next, so a ribbon bends and never kinks.
			for (let i = 0; i < points; i++) {
				laid.tangle = towards(laid.tangle, now.tangle, pathStep.tangle);
				laid.curl = towards(laid.curl, now.curl, pathStep.curl);
				laid.ring = towards(laid.ring, now.ring, pathStep.ring);
				flight.emit(
					laid.tangle,
					laid.curl,
					laid.ring,
					1 + 1.5 * now.swell * level,
				);
			}
			// Between two points the head glides on towards the next, along the path that point will take.
			const ahead = clamp01(pending);
			const onward = (key: keyof typeof laid, most: number) =>
				laid[key] + (towards(laid[key], now[key], most) - laid[key]) * ahead;
			flight.lead(
				ahead,
				onward("tangle", pathStep.tangle),
				onward("curl", pathStep.curl),
				onward("ring", pathStep.ring),
				1 + 1.5 * now.swell * level,
			);
			// The ring keeps its place above the head, so the flight stops turning while it is drawn.
			flight.drift(dt * (1 - clamp01(Math.max(now.ring, laid.ring))));
			frame.clock += dt;
		}
		paint(burst);
		frame.revision = flight.revision;
		frame.points = flight.points;
		frame.pose.scale = now.reach * (1 + 0.22 * burst);
		frame.pose.lift = now.lift;
		frame.pose.depth = now.depth;
		frame.pose.anchor = Number.isFinite(input.anchor) ? input.anchor : 0.5;
		frame.opacity = now.opacity;
		frame.halo = now.halo * (0.5 + 0.5 * now.glow) * (1 + 0.5 * burst);
		frame.dust = scale.dust * now.glow;
		// The afterglow counts down only once the agent has stopped; until then nothing is pending.
		frame.moving =
			!input.still ||
			apart > 0.004 ||
			(hold > 0 && !input.expressing) ||
			level > 0.01;
		return frame;
	}

	/** Colour, thickness and brightness of every ribbon, and the light they lend the figure. */
	function paint(burst: number) {
		const bright = now.glow * (1 + 0.4 * now.swell * level) + 0.5 * burst;
		for (let i = 0; i < RIBBON_COUNT; i++) {
			const own = bundles[i]! * 3;
			const next = ((bundles[i]! + 1) % BUNDLE_COUNT) * 3;
			const at = i * 4;
			for (let c = 0; c < 3; c++) {
				frame.start[at + c] = tints[own + c]!;
				// Towards the tail each ribbon leans to its neighbour's colour.
				frame.end[at + c] =
					tints[own + c]! + (tints[next + c]! - tints[own + c]!) * 0.3;
			}
			frame.start[at + 3] =
				now.width * clamp01(now.count - i) * (1 + 0.25 * now.swell * level);
			frame.end[at + 3] = bright;
		}
		for (let c = 0; c < 3; c++) {
			let sum = 0;
			for (let b = 0; b < BUNDLE_COUNT; b++) sum += tints[b * 3 + c]!;
			frame.light[c] = sum / BUNDLE_COUNT;
		}
		// Only a feeling's colour reaches the figure; at rest it is lit exactly as without ribbons.
		frame.light[3] = now.lit * Math.min(1, now.glow * now.opacity);
	}

	return { step };
}
