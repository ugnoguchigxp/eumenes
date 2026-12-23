/** How water goes that nothing holds: straight on, while the ring turns away under it. */
import { RADIUS, SPIN } from "./kinds";

/** How far a drop has gone aside, against the ring's turn, that has fallen from `top` metres up to `h`. */
export function aside(top: number, h: number) {
	const from = RADIUS - top;
	const gone = Math.sqrt(Math.max(0, (RADIUS - h) ** 2 - from * from)) / from;
	return RADIUS * (gone - Math.atan(gone));
}
/** A jet thrown straight up from the floor to `high` metres, `count` moments of it from the spout to where it lands: metres aside, with the ring's turn, and up. */
export function thrown(high: number, count: number) {
	const along = SPIN * RADIUS;
	const up = along * Math.sqrt((1 - high / RADIUS) ** -2 - 1);
	const lasts = (2 * RADIUS * up) / (along * along + up * up);
	return Array.from({ length: count }, (_, i) => {
		const t = (i / (count - 1)) * lasts;
		const [x, y] = [along * t, RADIUS - up * t];
		return [
			(Math.atan2(x, y) - SPIN * t) * RADIUS,
			Math.max(0, RADIUS - Math.hypot(x, y)),
		] as const;
	});
}
