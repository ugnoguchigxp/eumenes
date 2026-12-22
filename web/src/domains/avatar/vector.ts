/** Points and directions as three numbers: what the parts work shapes out with. */
export type V = readonly [number, number, number];

export const add = (a: V, b: V, k = 1): V => [
	a[0] + b[0] * k,
	a[1] + b[1] * k,
	a[2] + b[2] * k,
];
export const sub = (a: V, b: V): V => add(a, b, -1);
export const scale = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: V) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V): V => scale(a, 1 / (length(a) || 1));
export const cross = (a: V, b: V): V => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0],
];
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, low = 0, high = 1) =>
	Math.min(high, Math.max(low, x));

/** From 0 at `a` to 1 at `b`, gently at both ends. */
export function smooth(a: number, b: number, x: number) {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
}

/** Two directions square to `d` and to each other. */
export function across(d: V): [V, V] {
	const a = unit(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
	return [a, cross(d, a)];
}

/** The direction `angle` away from `d`, turned `turn` round it from `a` towards `b`. */
export function leaning(d: V, a: V, b: V, angle: number, turn: number): V {
	const side = add(scale(a, Math.cos(turn)), b, Math.sin(turn));
	return unit(add(scale(d, Math.cos(angle)), side, Math.sin(angle)));
}

/** A direction at random, every one as likely. */
export function anyway(random: () => number): V {
	const y = random() * 2 - 1;
	const turn = random() * Math.PI * 2;
	const flat = Math.sqrt(1 - y * y);
	return [Math.cos(turn) * flat, y, Math.sin(turn) * flat];
}
