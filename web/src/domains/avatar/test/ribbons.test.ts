import { expect, test } from "bun:test";
import { deliveryEmotionSchema } from "../../../../../api/domains/delivery/contracts";
import {
	RIBBON_LENGTH,
	SPINE_STRIDE,
	bundles,
	createFlight,
} from "../ribbons/flight";
import { ribbonFamily } from "../ribbons/look";
import {
	afterglowSeconds,
	createRibbonMotion,
	type RibbonInput,
} from "../ribbons/motion";
import { RIBBON_COUNT } from "../ribbons/flight";
import { EYE_DISTANCE } from "../ribbons/shaders";
import { shiftOf, sightOf } from "../ribbons/view";

const tick = 1 / 24;
const quiet: RibbonInput = {
	expressing: false,
	speaking: false,
	phase: "neutral",
	level: 0,
	anchor: 0.5,
	still: false,
};
const saying = (over: Partial<RibbonInput> = {}): RibbonInput => ({
	...quiet,
	expressing: true,
	speaking: true,
	utterance: "voice:1",
	...over,
});
type Motion = ReturnType<typeof createRibbonMotion>;
type Strength = "subtle" | "standard" | "rich";
/** Runs the ribbons for a while and copies the last frame (the arrays are reused). */
function run(
	motion: Motion,
	seconds: number,
	input: RibbonInput,
	strength: Strength = "standard",
) {
	let frame = motion.step(0, input, strength);
	for (let t = 0; t < seconds; t += tick)
		frame = motion.step(tick, input, strength);
	return {
		spine: Array.from(frame.spine),
		tilt: Array.from(frame.tilt),
		revision: frame.revision,
		points: frame.points,
		start: Array.from(frame.start),
		end: Array.from(frame.end),
		pose: { ...frame.pose },
		opacity: frame.opacity,
		halo: frame.halo,
		dust: frame.dust,
		clock: frame.clock,
		light: Array.from(frame.light),
		moving: frame.moving,
	};
}
type Seen = ReturnType<typeof run>;
const settled = (input: RibbonInput, strength?: Strength) =>
	run(createRibbonMotion(), 6, input, strength);
/** The second ribbon tells the looks apart best: its resting colour is far from every feeling's. */
const colour = (frame: Seen, ribbon = 1) =>
	frame.start.slice(ribbon * 4, ribbon * 4 + 3);
const thickness = (frame: Seen, ribbon = 0) => frame.start[ribbon * 4 + 3]!;
const brightness = (frame: Seen) => frame.end[3]!;
const shown = (frame: Seen) =>
	Array.from({ length: RIBBON_COUNT }, (_, i) => thickness(frame, i) > 0.01);
/** Two colours are the same to the eye. */
function expectSameColour(actual: number[], expected: number[]) {
	for (let c = 0; c < 3; c++) expect(actual[c]).toBeCloseTo(expected[c]!, 2);
}
/** Points laid in the next second. */
function pace(motion: Motion, input: RibbonInput, strength?: Strength) {
	const before = run(motion, 0, input, strength).points;
	return run(motion, 1, input, strength).points - before;
}
/** Where a ribbon's head is as the viewer sees it, before the flight is scaled and moved. */
function head(frame: Seen, ribbon: number) {
	const at = ribbon * RIBBON_LENGTH * SPINE_STRIDE;
	const [x, y, z] = frame.spine.slice(at, at + 3) as [number, number, number];
	const t = frame.tilt;
	return [
		t[0]! * x + t[3]! * y + t[6]! * z,
		t[1]! * x + t[4]! * y + t[7]! * z,
		t[2]! * x + t[5]! * y + t[8]! * z,
	] as const;
}

test("every ribbon is a whole, unbroken trail from the first frame, and bundles fly side by side", () => {
	const flight = createFlight();
	for (let i = 0; i < 300; i++) flight.emit(0, 1, 0, 1);
	expect(flight.spine.every(Number.isFinite)).toBe(true);
	const point = (ribbon: number, n: number) => {
		const at = (ribbon * RIBBON_LENGTH + n) * SPINE_STRIDE;
		return flight.spine.subarray(at, at + SPINE_STRIDE);
	};
	const apart = (a: Float32Array, b: Float32Array) =>
		Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
	let longest = 0;
	let travelled = 0;
	for (let ribbon = 0; ribbon < RIBBON_COUNT; ribbon++)
		for (let n = 1; n < RIBBON_LENGTH; n++) {
			const step = apart(point(ribbon, n - 1), point(ribbon, n));
			longest = Math.max(longest, step);
			travelled += step;
			// The face looks one way, at right angles to the width.
			const p = point(ribbon, n);
			expect(Math.hypot(p[6]!, p[7]!, p[8]!)).toBeCloseTo(1, 3);
			expect(p[3]! * p[6]! + p[4]! * p[7]! + p[5]! * p[8]!).toBeCloseTo(0, 2);
		}
	// Long sweeping trails laid in small steps.
	expect(travelled / RIBBON_COUNT).toBeGreaterThan(800);
	expect(longest).toBeLessThan(40);
	// The first four ribbons come from four bundles; the fifth flies beside the first.
	expect(new Set(bundles.slice(0, 4)).size).toBe(4);
	expect(bundles[4]).toBe(bundles[0]);
	const beside = apart(point(0, 0), point(4, 0));
	expect(beside).toBeLessThan(120);
	expect(apart(point(0, 0), point(1, 0))).toBeGreaterThan(beside * 2);
	// The same seed flies the same paths.
	const again = createFlight();
	for (let i = 0; i < 300; i++) again.emit(0, 1, 0, 1);
	expect(Array.from(again.spine)).toEqual(Array.from(flight.spine));
});

test("every feeling has a family, and feelings of one family look the same", () => {
	for (const emotion of deliveryEmotionSchema.options)
		expect(ribbonFamily(emotion) === null).toBe(emotion === "none");
	expect(ribbonFamily(undefined)).toBeNull();
	expect(settled(saying({ emotion: "joy" }))).toEqual(
		settled(saying({ emotion: "enjoyment" })),
	);
	expect(colour(settled(saying({ emotion: "joy" })))).not.toEqual(
		colour(settled(saying({ emotion: "sadness" }))),
	);
});

test("at rest a few ribbons fly, each in its own hue; a lively feeling brings all of them in its colours, a sad one sinks", () => {
	const rest = settled(quiet, "rich");
	expect(shown(rest)).toEqual([
		true,
		true,
		true,
		true,
		true,
		false,
		false,
		false,
		false,
		false,
	]);
	// Orange, teal, magenta, yellow: no two alike.
	expect(colour(rest, 0)[0]).toBeGreaterThan(colour(rest, 0)[2]! + 0.3);
	expect(colour(rest, 1)[1]).toBeGreaterThan(colour(rest, 1)[0]! + 0.2);
	expect(colour(rest, 2)[2]).toBeGreaterThan(colour(rest, 2)[1]! + 0.2);
	// Calmed with grey: no ribbon wears a pure hue.
	for (let i = 0; i < RIBBON_COUNT; i++) {
		expect(Math.max(...colour(rest, i))).toBeLessThan(0.85);
		expect(Math.min(...colour(rest, i))).toBeGreaterThan(0.15);
	}
	const lively = settled(saying({ emotion: "joy" }), "rich");
	expect(shown(lively)).toEqual(Array(RIBBON_COUNT).fill(true));
	// Every ribbon between yellow and pink: red leads, as far as the grey lets it.
	for (let i = 0; i < RIBBON_COUNT; i++) {
		expect(colour(lively, i)[0]).toBeCloseTo(0.8, 2);
		expect(colour(lively, i)[0]).toBeGreaterThan(colour(lively, i)[2]! + 0.2);
	}
	expect(brightness(lively)).toBeGreaterThan(brightness(rest));
	expect(lively.pose.lift).toBeGreaterThan(0);
	const sad = settled(saying({ emotion: "sadness" }), "rich");
	expect(shown(sad).filter(Boolean)).toHaveLength(4);
	expect(sad.pose.lift).toBeLessThan(-200);
	expect(sad.pose.scale).toBeLessThan(lively.pose.scale);
	expect(brightness(sad)).toBeLessThan(brightness(lively));
	for (let i = 0; i < RIBBON_COUNT; i++)
		expect(colour(sad, i)[2]).toBeGreaterThan(colour(sad, i)[0]! + 0.2);
});

test("anger holds the ribbons almost still and dark instead of flashing", () => {
	const calm = createRibbonMotion();
	const angry = createRibbonMotion();
	run(calm, 3, saying({ emotion: "warmth" }));
	run(angry, 3, saying({ emotion: "anger" }));
	expect(pace(angry, saying({ emotion: "anger" }))).toBeLessThan(
		pace(calm, saying({ emotion: "warmth" })) * 0.2,
	);
	const seen = settled(saying({ emotion: "anger" }));
	expect(brightness(seen)).toBeLessThan(
		brightness(settled(saying({ emotion: "warmth" }))),
	);
	// Muted: no channel is fully lit.
	expect(Math.max(...colour(seen))).toBeLessThan(0.7);
});

test("the tone of voice changes the movement and never the colour", () => {
	const natural = settled(saying({ emotion: "joy", tone: "natural" }));
	const excited = settled(saying({ emotion: "joy", tone: "excited" }));
	const soft = settled(saying({ emotion: "joy", tone: "soft" }));
	const firm = settled(saying({ emotion: "joy", tone: "firm" }));
	for (let i = 0; i < RIBBON_COUNT; i++) {
		expect(colour(excited, i)).toEqual(colour(natural, i));
		expect(colour(soft, i)).toEqual(colour(natural, i));
	}
	// An excited voice flies faster, a soft one slower with a wider light, a firm one with a tighter light.
	const speed = (
		tone: RibbonInput["tone"],
		emotion?: RibbonInput["emotion"],
	) => {
		const motion = createRibbonMotion();
		run(motion, 3, saying({ emotion, tone }));
		return pace(motion, saying({ emotion, tone }));
	};
	expect(speed("excited", "joy")).toBeGreaterThan(
		speed("natural", "joy") * 1.4,
	);
	expect(speed("soft", "joy")).toBeLessThan(speed("natural", "joy") * 0.7);
	expect(soft.halo).toBeGreaterThan(natural.halo);
	expect(firm.halo).toBeLessThan(natural.halo);
	// Without a feeling the resting colours stay and only the movement follows the tone.
	const plain = settled(saying({ tone: "natural" }));
	const plainExcited = settled(saying({ tone: "excited" }));
	const rest = settled(quiet);
	for (let i = 0; i < RIBBON_COUNT; i++) {
		expect(colour(plainExcited, i)).toEqual(colour(plain, i));
		expectSameColour(colour(plain, i), colour(rest, i));
	}
	expect(speed("excited")).toBeGreaterThan(speed("natural") * 1.4);
});

test("a louder voice widens and brightens the ribbons, less so in a soft tone, and is written into the trail", () => {
	const low = settled(saying({ emotion: "warmth", level: 0 }));
	const loud = settled(saying({ emotion: "warmth", level: 1 }));
	expect(thickness(loud)).toBeGreaterThan(thickness(low) * 1.2);
	expect(brightness(loud)).toBeGreaterThan(brightness(low));
	// The points laid while the voice was loud are wider than the ones laid in silence.
	const girth = (frame: Seen) => Math.hypot(...frame.spine.slice(3, 6));
	expect(girth(loud)).toBeGreaterThan(girth(low) * 2);
	const whisper = settled(
		saying({ emotion: "warmth", level: 1, tone: "soft" }),
	);
	expect(thickness(whisper)).toBeLessThan(thickness(loud));
	expect(girth(whisper)).toBeLessThan(girth(loud));
	// Loudness past the scale never grows further, and silence between clauses does not swell.
	expect(
		thickness(settled(saying({ emotion: "warmth", level: 9 }))),
	).toBeCloseTo(thickness(loud));
	expect(
		thickness(
			settled(saying({ emotion: "warmth", level: 1, speaking: false })),
		),
	).toBeCloseTo(thickness(low));
});

test("listening stills the ribbons, thinking draws them into a ring above the head; neither changes colour", () => {
	const rest = createRibbonMotion();
	run(rest, 6, quiet);
	const listening = createRibbonMotion();
	const heard = run(listening, 6, { ...quiet, phase: "listening" });
	expect(pace(listening, { ...quiet, phase: "listening" })).toBeLessThan(
		pace(rest, quiet) * 0.3,
	);
	expect(thickness(heard)).toBeLessThan(thickness(settled(quiet)));
	const thinking = settled({ ...quiet, phase: "thinking" });
	for (let i = 0; i < RIBBON_COUNT; i++) {
		expectSameColour(colour(heard, i), colour(settled(quiet), i));
		expectSameColour(colour(thinking, i), colour(settled(quiet), i));
		// Every head circles a little above the middle, whichever way the flight is turned.
		const [x, y, z] = head(thinking, i);
		expect(Math.hypot(x, z)).toBeGreaterThan(55);
		expect(Math.hypot(x, z)).toBeLessThan(105);
		expect(y).toBeGreaterThan(50);
		expect(y).toBeLessThan(140);
	}
	// The ring is drawn into the trail without a kink: the ribbon bends towards it point by point.
	const motion = createRibbonMotion();
	run(motion, 2, quiet);
	let longest = 0;
	for (let n = 0; n < 72; n++) {
		const frame = motion.step(
			tick,
			{ ...quiet, phase: "thinking" },
			"standard",
		);
		for (let i = 0; i < RIBBON_COUNT; i++) {
			const at = i * RIBBON_LENGTH * SPINE_STRIDE;
			longest = Math.max(
				longest,
				Math.hypot(
					frame.spine[at]! - frame.spine[at + SPINE_STRIDE]!,
					frame.spine[at + 1]! - frame.spine[at + SPINE_STRIDE + 1]!,
					frame.spine[at + 2]! - frame.spine[at + SPINE_STRIDE + 2]!,
				),
			);
		}
	}
	expect(longest).toBeLessThan(60);
});

test("after speech the feeling's colour stays a moment, then returns; a new feeling takes over directly", () => {
	const motion = createRibbonMotion();
	const joy = run(motion, 3, saying({ emotion: "joy" }));
	const rest = colour(settled(quiet));
	// Between clauses of one utterance nothing starts again.
	expectSameColour(
		colour(run(motion, 0.3, saying({ emotion: "joy", speaking: false }))),
		colour(joy),
	);
	const held = run(motion, afterglowSeconds - 0.2, quiet);
	expectSameColour(colour(held), colour(joy));
	expectSameColour(colour(run(motion, 10, quiet)), rest);

	// Joy straight into sadness: the red channel only falls, it never passes through a resting hue.
	const next = createRibbonMotion();
	run(next, 3, saying({ emotion: "joy" }));
	let last = 2;
	for (let i = 0; i < 72; i++) {
		const red = next.step(tick, saying({ emotion: "sadness" }), "standard")
			.start[4]!;
		expect(red).toBeLessThanOrEqual(last);
		last = red;
	}
	expect(last).toBeCloseTo(
		colour(settled(saying({ emotion: "sadness" })))[0]!,
		1,
	);
});

test("thinking takes the colour back at once; listening stills the ribbons at once and lets the colour fade", () => {
	const rest = colour(settled(quiet));
	const next = createRibbonMotion();
	run(next, 3, saying({ emotion: "joy" }));
	expectSameColour(colour(run(next, 1, { ...quiet, phase: "thinking" })), rest);

	// A voice conversation listens the moment the agent stops: the afterglow must survive that.
	const voice = createRibbonMotion();
	const joy = run(voice, 3, saying({ emotion: "joy" }));
	const spoken = pace(voice, saying({ emotion: "joy" }));
	const listening = { ...quiet, phase: "listening" } as const;
	run(voice, 0.5, listening);
	expect(pace(voice, listening)).toBeLessThan(spoken * 0.2);
	const heard = run(voice, 0, listening);
	// Half a second and one more: still inside the afterglow.
	expect(colour(heard)[0]).toBeGreaterThan((colour(joy)[0]! + rest[0]!) / 2);
	expect(shown(run(voice, 2, listening))).toEqual(shown(settled(listening)));
	expectSameColour(colour(run(voice, 10, listening)), rest);
});

test("a silent reply leaves no afterglow, even right after a spoken one or when its gesture is called speaking", () => {
	const spoken = createRibbonMotion();
	run(spoken, 3, saying({ emotion: "joy" }));
	const afterSpeech = colour(run(spoken, 1, quiet));
	const shownOnly = createRibbonMotion();
	run(shownOnly, 3, saying({ emotion: "joy", speaking: false }));
	const afterText = colour(run(shownOnly, 1, quiet));
	// The resting teal's red is low: it returns sooner when nothing was spoken.
	expect(afterText[0]).toBeLessThan(afterSpeech[0]! - 0.1);

	// Spoken, then a shown-only reply before the first afterglow is over.
	const both = createRibbonMotion();
	run(both, 3, saying({ emotion: "joy" }));
	run(both, 0.3, quiet);
	run(both, 3, saying({ emotion: "joy", speaking: false }));
	expectSameColour(colour(run(both, 1, quiet)), afterText);
});

test("a value that is not a number never sticks in the ribbons", () => {
	const motion = createRibbonMotion();
	run(motion, 1, saying({ emotion: "joy", level: Number.NaN }));
	motion.step(
		Number.NaN,
		saying({ emotion: "joy", level: Number.NaN }),
		"rich",
	);
	expect(
		motion.step(tick, saying({ anchor: Number.NaN }), "rich").pose.anchor,
	).toBe(0.5);
	const frame = run(motion, 1, saying({ emotion: "joy", level: 1 }));
	for (const values of [
		frame.spine,
		frame.tilt,
		frame.start,
		frame.end,
		frame.light,
		[frame.pose.scale, frame.pose.lift, frame.pose.depth, frame.opacity],
		[frame.halo, frame.dust, frame.clock],
	])
		expect(values.every(Number.isFinite)).toBe(true);
});

test("surprise opens the ribbons once per utterance", () => {
	const motion = createRibbonMotion();
	const surprised = saying({ emotion: "surprise", utterance: "voice:1" });
	const opened = run(motion, 0.15, surprised).pose.scale;
	const closed = run(motion, 4, surprised).pose.scale;
	expect(opened).toBeGreaterThan(closed * 1.15);
	// The next clause of the same utterance does not open them again.
	run(motion, 0.2, { ...surprised, speaking: false });
	expect(run(motion, 0.15, surprised).pose.scale).toBeCloseTo(closed, 2);
	expect(
		run(motion, 0.15, { ...surprised, utterance: "voice:2" }).pose.scale,
	).toBeGreaterThan(closed * 1.15);
});

test("reduced motion keeps the ribbons where they are and changes only the colour, then rests", () => {
	const motion = createRibbonMotion();
	const first = run(motion, 0, { ...quiet, still: true });
	const still = saying({
		emotion: "joy",
		tone: "excited",
		level: 1,
		still: true,
	});
	expect(run(motion, 0.5, still).moving).toBe(true);
	const joy = run(motion, 8, still);
	expect(joy.moving).toBe(false);
	// Colour of the feeling on the very same ribbons: no point laid, nothing turned, moved or swollen.
	for (let i = 0; i < RIBBON_COUNT; i++)
		expectSameColour(
			colour(joy, i),
			colour(settled(saying({ emotion: "joy" })), i),
		);
	expect(joy.spine).toEqual(first.spine);
	expect(joy.tilt).toEqual(first.tilt);
	expect(joy.revision).toBe(first.revision);
	expect(joy.clock).toBe(0);
	expect(joy.pose).toEqual(first.pose);
	expect(shown(joy)).toEqual(shown(settled(quiet)));
	expect(thickness(joy)).toBeCloseTo(thickness(settled(quiet)));
	// The agent stops: the loop is needed again until the colour is back.
	expect(run(motion, 0.2, { ...quiet, still: true }).moving).toBe(true);
	const back = run(motion, 12, { ...quiet, still: true });
	expect(back.moving).toBe(false);
	for (let i = 0; i < RIBBON_COUNT; i++)
		expectSameColour(colour(back, i), colour(settled(quiet), i));
	// Flying ribbons always need their next frame.
	expect(settled(quiet).moving).toBe(true);
});

test("the chosen strength scales how much there is to see, never the colour", () => {
	const at = (strength: Strength) =>
		settled(saying({ emotion: "warmth" }), strength);
	const count = (frame: Seen) => shown(frame).filter(Boolean).length;
	expect(at("subtle").opacity).toBeLessThan(at("standard").opacity);
	expect(at("standard").opacity).toBeLessThan(at("rich").opacity);
	expect(count(at("subtle"))).toBeLessThan(count(at("standard")));
	expect(count(at("standard"))).toBeLessThan(count(at("rich")));
	expect(at("subtle").halo).toBeLessThan(at("rich").halo);
	// Confetti and stars only from "standard" up.
	expect(at("subtle").dust).toBe(0);
	expect(at("standard").dust).toBeGreaterThan(0);
	expect(at("rich").dust).toBeGreaterThan(at("standard").dust);
	expect(colour(at("subtle"))).toEqual(colour(at("rich")));

	// Choosing another strength eases in: no jump in one frame, and the new strength in the end.
	const motion = createRibbonMotion();
	const subtle = run(
		motion,
		6,
		saying({ emotion: "warmth" }),
		"subtle",
	).opacity;
	const next = motion.step(tick, saying({ emotion: "warmth" }), "rich").opacity;
	expect(next).toBeGreaterThan(subtle);
	expect(next - subtle).toBeLessThan(0.1);
	expect(
		run(motion, 6, saying({ emotion: "warmth" }), "rich").opacity,
	).toBeCloseTo(at("rich").opacity, 2);
});

test("the ribbons stay around a figure moved off centre, come nearer in curiosity and draw back in dislike", () => {
	expect(settled(saying({ anchor: 0.3 })).pose.anchor).toBe(0.3);
	expect(settled(saying({ emotion: "curiosity" })).pose.depth).toBeLessThan(
		-50,
	);
	expect(settled(saying({ emotion: "dislike" })).pose.depth).toBeGreaterThan(
		300,
	);
	expect(settled(saying({ emotion: "joy" })).pose.depth).toBeCloseTo(0);
	// Shyness gathers them close and small.
	expect(settled(saying({ emotion: "shy" })).pose.scale).toBeLessThan(0.6);
});

test("the light lent to a 3D figure is the ribbons' own colour, as strong as they are visible", () => {
	const joy = settled(saying({ emotion: "joy" }), "rich");
	// One ribbon of each bundle.
	const each = [0, 1, 2, 3, 6].map((ribbon) => colour(joy, ribbon));
	for (let c = 0; c < 3; c++)
		expect(joy.light[c]).toBeCloseTo(
			each.reduce((sum, rgb) => sum + rgb[c]!, 0) / each.length,
			2,
		);
	expect(joy.light[3]).toBeCloseTo(1);
	// Without a feeling the figure is lit exactly as it is without ribbons.
	expect(settled(quiet, "rich").light[3]).toBeCloseTo(0);
	expect(settled({ ...quiet, phase: "thinking" }, "rich").light[3]).toBeCloseTo(
		0,
	);
	expect(
		settled(saying({ tone: "excited", level: 1 }), "rich").light[3],
	).toBeCloseTo(0);
});

test("between two points the head glides along the path, and leaves no trace in the laid trail", () => {
	const flight = createFlight();
	const centre = () => Array.from(flight.spine.subarray(0, 3));
	const far = (a: number[], b: number[]) =>
		Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
	const laid = centre();
	flight.lead(0.5, 0, 1, 0, 1);
	const half = centre();
	flight.emit(0, 1, 0, 1);
	const next = centre();
	expect(far(laid, half)).toBeGreaterThan(far(laid, next) * 0.3);
	expect(far(half, next)).toBeGreaterThan(far(laid, next) * 0.3);
	// On the way: no detour.
	expect(far(laid, half) + far(half, next)).toBeLessThan(
		far(laid, next) * 1.05,
	);
	const plain = createFlight();
	plain.emit(0, 1, 0, 1);
	expect(Array.from(flight.spine)).toEqual(Array.from(plain.spine));

	// A flight that lays only a few points a second still moves its head on every frame.
	const listening = { ...quiet, phase: "listening" } as const;
	const motion = createRibbonMotion();
	run(motion, 3, listening);
	let moved = 0;
	let before = run(motion, 0, listening);
	for (let i = 0; i < 12; i++) {
		const after = run(motion, 0, listening);
		const now = motion.step(tick, listening, "standard");
		if (far(Array.from(now.spine.subarray(0, 3)), after.spine.slice(0, 3)) > 0)
			moved++;
		before = after;
	}
	expect(moved).toBe(12);
	expect(run(motion, 0, listening).points - before.points).toBeLessThan(3);
});

test("new ribbons come in see-through and in their own colours, never black", () => {
	const motion = createRibbonMotion();
	const first = run(motion, 0, quiet, "rich");
	expect(first.opacity).toBe(0);
	expect(brightness(first)).toBeCloseTo(brightness(settled(quiet, "rich")), 2);
	const soon = run(motion, 0.3, quiet, "rich");
	expect(soon.opacity).toBeGreaterThan(0.1);
	expect(soon.opacity).toBeLessThan(settled(quiet, "rich").opacity);
});

test("a vision sees every laid point where the ribbons' own shaders put it, and at one place in its space however the flight turns, moves or widens", () => {
	const aspect = 16 / 9;
	const motion = createRibbonMotion();
	/** The metres of a unit of the flight, the same at every moment. */
	const lengths: number[] = [];
	for (const [seconds, input] of [
		[2, quiet],
		[3, { ...quiet, anchor: 0.7 }],
		[3, saying({ emotion: "joy", level: 1 })],
		[3, saying({ emotion: "curiosity", anchor: 0.2 })],
		[3, saying({ emotion: "sadness" })],
	] as const) {
		const frame = run(motion, seconds, input);
		const { tilt, pose } = frame;
		const { matrix, eye, near, far } = sightOf(
			{ ...frame, tilt: Float32Array.from(tilt) } as never,
			aspect,
		);
		expect(far / near).toBeCloseTo(10000);
		expect(matrix.slice(12)).toEqual([0, 0, 0, 1]);
		expect([matrix[3], matrix[7], matrix[11]]).toEqual(eye);
		lengths.push(near * pose.scale);
		for (const at of [0, 200, 399]) {
			const from = at * SPINE_STRIDE;
			const point = frame.spine.slice(from, from + 3);
			// As the shaders' `carry`, from the viewer.
			const shown = [0, 1, 2].map((i) =>
				[0, 1, 2].reduce(
					(sum, c) => sum + tilt[c * 3 + i]! * point[c]! * pose.scale,
					0,
				),
			);
			shown[0]! += shiftOf(pose, aspect);
			shown[1]! += pose.lift;
			shown[2]! -= pose.depth + EYE_DISTANCE;
			// The same point where the flight laid it, seen by the vision's eye.
			const away = point.map((v, i) => v * near * pose.scale - eye[i]!);
			const seen = [0, 1, 2].map((c) =>
				[0, 1, 2].reduce((sum, r) => sum + matrix[r * 4 + c]! * away[r]!, 0),
			);
			for (let i = 0; i < 3; i++)
				expect(seen[i]! / near).toBeCloseTo(shown[i]!, 2);
		}
	}
	for (const length of lengths) expect(length).toBeCloseTo(lengths[0]!, 9);
});
