/**
 * The wind over the land, the same for all that it carries: it blows one way, in gusts, `wind` metres a second
 * on the mean (./atmosphere.ts). Worked out from the time alone, how far it has gone too: whoever knows since
 * when a thing has been in the air knows where it is, with nothing to be kept from one picture to the next.
 */

/** Which way it blows, along x and z: the way the grass bends (../grass/shaders.ts). */
export const heading = [0.898, 0.44] as const;
/** Its gusts are waves upon each other: how much stronger each makes it at the most, how fast it goes, and where it begins. */
export const gusts = [
	{ share: 0.45, rate: 0.21, from: 0 },
	{ share: 0.3, rate: 0.53, from: 1.7 },
	{ share: 0.2, rate: 1.31, from: 4.1 },
] as const;
/** A gust comes over the land this many metres a second: what stands further down the wind has it later. */
export const GUST_SPEED = 8;

const TURN = Math.PI * 2;
/** Where each of the waves stands at `clock` seconds. */
export const wavesAt = (clock: number) =>
	gusts.map(({ rate, from }) => (rate * clock + from) % TURN);

/** How strong it was `ago` seconds before its waves stood at `waves`: 1 on the mean. */
export const gustThen = (waves: readonly number[], ago: number) =>
	gusts.reduce(
		(sum, { share, rate }, i) => sum + share * Math.sin(waves[i]! - rate * ago),
		1,
	);
/** How far it has gone since then, in seconds of its mean. */
export const goneSince = (waves: readonly number[], ago: number) =>
	gusts.reduce(
		(sum, { share, rate }, i) =>
			sum -
			(share / rate) * (Math.cos(waves[i]!) - Math.cos(waves[i]! - rate * ago)),
		ago,
	);

/** Seconds from one of the moments that `createPast` keeps to the next. */
const STEP = 0.5;
/**
 * What the wind and the rain were over the last `seconds`, for what was let go meanwhile: it goes on as it
 * was let go, whatever the weather turns to. Kept at moments that stay where they are in time, so that one
 * who asks for the same moment again, later on, is told the same.
 */
export function createPast(seconds: number) {
	const rows = Math.ceil(seconds / STEP) + 2;
	/** Two numbers for each moment, the wind and the rain; a moment has the place of its number, going round. */
	const values = new Float32Array(rows * 2);
	let last = Number.POSITIVE_INFINITY;
	return {
		rows,
		values,
		/** Where `clock` is among the rows. */
		row: 0,
		/** The weather at `clock` seconds. If no time has gone by since the last call, it was never another. */
		keep(clock: number, wind: number, rain: number) {
			const now = Math.floor(clock / STEP);
			const before = Math.floor(last / STEP);
			const first = clock <= last ? now + 2 - rows : before + 2;
			// The moment to come is as it is now, until it has come.
			for (
				let i = Math.max(now + 2 - rows, Math.min(first, now + 1));
				i <= now + 1;
				i++
			)
				values.set([wind, rain], (((i % rows) + rows) % rows) * 2);
			last = clock;
			this.row = clock / STEP - Math.floor(clock / STEP / rows) * rows;
		},
	};
}
/** `weatherThen(ago)`: the wind and the rain so many seconds ago, from a past's `values` and `row`. */
export const pastGlsl = (rows: number) => /* glsl */ `
uniform vec2 uPast[${rows}];
uniform float uPastRow;
vec2 weatherThen(float ago) {
	float row = uPastRow - ago * ${(1 / STEP).toFixed(1)} + ${rows}.0;
	int i = int(row);
	return mix(uPast[i % ${rows}], uPast[(i + 1) % ${rows}], fract(row));
}
`;

const three = (of: (gust: (typeof gusts)[number]) => number) =>
	`vec3(${gusts.map((gust) => of(gust).toFixed(4)).join(", ")})`;
/** The same for the shaders. */
export const windGlsl = /* glsl */ `
const vec3 GUST_RATES = ${three(({ rate }) => rate)};
float gustThen(vec3 waves, float ago) {
	return 1.0 + dot(${three(({ share }) => share)}, sin(waves - GUST_RATES * ago));
}
float goneSince(vec3 waves, float ago) {
	return ago - dot(${three(({ share, rate }) => share / rate)}, cos(waves) - cos(waves - GUST_RATES * ago));
}
`;
