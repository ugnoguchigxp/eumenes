/**
 * The boat's way over the floor as a line on the map, a point each metre: straight on, swinging
 * from side to side in open water, or along the valleys to a place ahead. And its height over the floor
 * along it. Plain numbers: which way and how high, not when.
 */

/**
 * The boat's speed through the open water, in metres a second: about ten knots. Whatever swims
 * slower is overtaken and left behind.
 */
export const CRUISE = 5.1;
/** How fast the boat turns at the most, in radians a second. */
export const TURNING = 0.045;

export type Track = { x: number[]; z: number[]; heading: number[] };
type Place = { x: number; z: number; heading: number };

export const startTrack = ({ x, z, heading }: Place): Track => ({
	x: [x],
	z: [z],
	heading: [heading],
});
/** How long it is, in metres. */
export const lengthOf = (track: Track) => track.x.length - 1;
export function endOf(track: Track): Place {
	const i = lengthOf(track);
	return { x: track.x[i]!, z: track.z[i]!, heading: track.heading[i]! };
}
function step(track: Track, heading: number) {
	const last = endOf(track);
	track.x.push(last.x + Math.cos(heading));
	track.z.push(last.z + Math.sin(heading));
	track.heading.push(heading);
}

export function straight(track: Track, metres: number) {
	const { heading } = endOf(track);
	for (let i = 0; i < Math.ceil(metres); i++) step(track, heading);
}

const smooth = (t: number) => {
	const u = Math.min(1, Math.max(0, t));
	return u * u * (3 - 2 * u);
};

/** A gentle swing from side to side; `phase` is the dive's own. It begins and ends straight, over 20 m. */
export function swing(track: Track, metres: number, phase: readonly number[]) {
	let { heading } = endOf(track);
	const n = Math.ceil(metres);
	for (let i = 0; i < n; i++) {
		const t = i / CRUISE;
		heading +=
			(TURNING / CRUISE) *
			(0.62 * Math.sin(t / 19 + phase[0]!) +
				0.38 * Math.sin(t / 8.3 + phase[1]!)) *
			smooth(i / 20) *
			smooth((n - i) / 20);
		step(track, heading);
	}
}

/** The curve may bend no more than this for each metre: a little less than the boat can turn. */
const BENDS = (TURNING / CRUISE) * 0.9;
/** Metres between the points that pull the curve aside, and between those its cost is taken at. */
const PULLS = 62;
const LOOKS = 9;

/** How far each point's pull reaches: a cubic spline's bump, `t` points away. */
function bump(t: number) {
	const u = Math.abs(t);
	return u >= 2
		? 0
		: u >= 1
			? (2 - u) ** 3 / 6
			: (4 - 6 * u * u + 3 * u * u * u) / 6;
}

/**
 * On to `to` along the low ground: a smooth curve from the way the track goes to the way `to`
 * goes, pulled aside here and there to where `height` is least on the whole.
 */
export function curveTo(
	track: Track,
	to: Place,
	height: (x: number, z: number) => number,
) {
	const from = endOf(track);
	const dx = to.x - from.x;
	const dz = to.z - from.z;
	const far = Math.hypot(dx, dz);
	const side = [-dz / far, dx / far] as const;
	const pulls = Array.from(
		{ length: Math.max(1, Math.round(far / PULLS) - 3) },
		() => 0,
	);
	const apart = 1 / (pulls.length + 3);
	const at = (u: number) => {
		const u3 = u * u * u;
		const u4 = u3 * u;
		const u5 = u4 * u;
		// A quintic: it leaves and comes in with no bend at all.
		const on = 10 * u3 - 15 * u4 + 6 * u5;
		const out = (u - 6 * u3 + 8 * u4 - 3 * u5) * far;
		const into = (-4 * u3 + 7 * u4 - 3 * u5) * far;
		let off = 0;
		for (let i = 0; i < pulls.length; i++)
			off += pulls[i]! * bump(u / apart - (i + 2));
		return [
			from.x +
				dx * on +
				Math.cos(from.heading) * out +
				Math.cos(to.heading) * into +
				side[0] * off,
			from.z +
				dz * on +
				Math.sin(from.heading) * out +
				Math.sin(to.heading) * into +
				side[1] * off,
		] as const;
	};
	const looks = Math.ceil(far / LOOKS);
	const cost = () => {
		let sum = 0;
		let [ax, az] = at(0);
		let [bx, bz] = at(1 / looks);
		for (let i = 2; i <= looks; i++) {
			const [cx, cz] = at(i / looks);
			const ux = bx - ax;
			const uz = bz - az;
			const vx = cx - bx;
			const vz = cz - bz;
			const bend =
				Math.abs(ux * vz - uz * vx) /
				Math.max(1e-6, Math.hypot(ux, uz) * Math.hypot(vx, vz) * LOOKS);
			sum += height(bx, bz) + 4e6 * Math.max(0, bend - BENDS) ** 2 * 100;
			[ax, az, bx, bz] = [bx, bz, cx, cz];
		}
		return sum;
	};
	let least = cost();
	for (const by of [30, 15, 30, 15, 7])
		for (let i = 0; i < pulls.length; i++)
			for (const way of [by, -by]) {
				pulls[i]! += way;
				const now = cost();
				if (now < least) least = now;
				else pulls[i]! -= way;
			}
	// Walked along in steps of a metre, or so nearly that the last ends right at `to`.
	const fine = Math.ceil(far * 4);
	const points = Array.from({ length: fine + 1 }, (_, i) => at(i / fine));
	const long = points.reduce(
		(sum, [x, z], i) =>
			i ? sum + Math.hypot(x - points[i - 1]![0], z - points[i - 1]![1]) : 0,
		0,
	);
	const steps = Math.round(long);
	const pace = long / steps;
	const first = lengthOf(track);
	let gone = 0;
	let { heading } = from;
	for (let i = 1; i <= fine; i++) {
		const [px, pz] = points[i - 1]!;
		const [x, z] = points[i]!;
		const run = Math.hypot(x - px, z - pz);
		const way = Math.atan2(z - pz, x - px);
		heading += Math.atan2(Math.sin(way - heading), Math.cos(way - heading));
		if (gone + run >= pace) {
			const share = (pace - gone) / run;
			track.x.push(px + (x - px) * share);
			track.z.push(pz + (z - pz) * share);
			track.heading.push(heading);
			gone = run * (1 - share);
		} else gone += run;
	}
	// The last step may miss the end by a hair of rounding.
	if (lengthOf(track) - first < steps) {
		track.x.push(to.x);
		track.z.push(to.z);
		track.heading.push(heading);
	}
}

/** The place `metres` along the track. */
export function along(track: Track, metres: number): Place {
	const last = lengthOf(track);
	const at = Math.min(last, Math.max(0, metres));
	const i = Math.min(last - 1, Math.floor(at));
	const f = at - i;
	const v = (list: number[]) => list[i]! + (list[i + 1]! - list[i]!) * f;
	return { x: v(track.x), z: v(track.z), heading: v(track.heading) };
}

/** The steepest the boat goes up over the floor, and down again, metres for each metre on. */
const UP = 0.55;
const DOWN = 0.36;
/** Samples either way over which its height is evened out. */
const EVEN = 5;

/**
 * The lowest smooth way over `need` (how high the boat must be at each sample), the samples
 * `gone` metres along it: never under it, up and down no steeper than the boat goes. From the
 * first sample to the one at `sinks` it comes down through the open water, as steeply as it likes.
 */
export function over(
	need: readonly number[],
	gone: readonly number[],
	sinks: number,
) {
	const y = [...need];
	for (let i = y.length - 2; i >= 0; i--)
		y[i] = Math.max(y[i]!, y[i + 1]! - UP * (gone[i + 1]! - gone[i]!));
	for (let i = sinks + 1; i < y.length; i++)
		y[i] = Math.max(y[i]!, y[i - 1]! - DOWN * (gone[i]! - gone[i - 1]!));
	// The highest within reach of the evening out first, so that nothing is evened out from under it.
	const top = y.map((_, i) => {
		let most = -Infinity;
		for (let k = -EVEN; k <= EVEN; k++)
			most = Math.max(most, y[i + k] ?? -Infinity);
		return most;
	});
	return top.map((_, i) => {
		let sum = 0;
		let weight = 0;
		for (let k = -EVEN; k <= EVEN; k++) {
			const own = 1 + Math.cos((Math.PI * k) / (EVEN + 1));
			sum += own * top[Math.min(top.length - 1, Math.max(0, i + k))]!;
			weight += own;
		}
		return sum / weight;
	});
}
