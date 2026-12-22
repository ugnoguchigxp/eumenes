/** Across, up and ahead: +x right, +y up, +z the way the viewer flies. */
export type Vec3 = readonly [number, number, number];

/** The one camera of the voyage sees this much from top to bottom. */
export const SPACE_FOV = Math.PI / 6;
export const SPACE_FOCAL = 1 / Math.tan(SPACE_FOV / 2);

/**
 * The one camera everything is drawn with: space, the craft, the viewer's own ship and the cockpit.
 * A place on the screen is measured in half heights from the middle of the area, up and right.
 */
export type SpaceCamera = {
	/** Width over height. */
	aspect: number;
	/** 1 / tan(half the vertical view): how far the screen lies from the eye, in half heights. */
	focal: number;
	/** How far the line of sight points above the way ahead (radians); 0 without a cockpit. */
	pitch: number;
};

export const add = (a: Vec3, b: Vec3): Vec3 => [
	a[0] + b[0],
	a[1] + b[1],
	a[2] + b[2],
];
export const minus = (a: Vec3, b: Vec3): Vec3 => [
	a[0] - b[0],
	a[1] - b[1],
	a[2] - b[2],
];
export const times = (a: Vec3, by: number): Vec3 => [
	a[0] * by,
	a[1] * by,
	a[2] * by,
];
export const dot = (a: Vec3, b: Vec3) =>
	a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: Vec3): Vec3 =>
	times(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

/** From the camera's own axes (right, up, along its line of sight) to the way the viewer flies. */
export function fromView(
	{ pitch }: Pick<SpaceCamera, "pitch">,
	[x, y, z]: Vec3,
): Vec3 {
	const c = Math.cos(pitch);
	const s = Math.sin(pitch);
	return [x, y * c + z * s, z * c - y * s];
}

/** The reverse of `fromView`. */
export function toView(
	{ pitch }: Pick<SpaceCamera, "pitch">,
	[x, y, z]: Vec3,
): Vec3 {
	const c = Math.cos(pitch);
	const s = Math.sin(pitch);
	return [x, y * c - z * s, z * c + y * s];
}

/** The way from the eye through a place on the screen, of length 1. */
export function ray(camera: SpaceCamera, x: number, y: number): Vec3 {
	return fromView(camera, unit([x, y, camera.focal]));
}

/** Where a place shows, and how far it is along the line of sight; null behind the eye. */
export function project(camera: SpaceCamera, at: Vec3) {
	const [x, y, depth] = toView(camera, at);
	if (depth <= 0) return null;
	const scale = camera.focal / depth;
	return { x: x * scale, y: y * scale, depth };
}

/** The point everything comes from: the way ahead on the screen. */
export function ahead({
	focal,
	pitch,
}: SpaceCamera): readonly [number, number] {
	return [0, -focal * Math.tan(pitch)];
}

/** How large a ball shows, in half heights, where it stands in the middle of the view. */
export function shownRadius(focal: number, radius: number, distance: number) {
	// From inside or on the ball it fills the view.
	const part = Math.min(0.999, radius / Math.max(distance, 1e-9));
	return (focal * part) / Math.sqrt(1 - part * part);
}

/** The reverse: the radius of a ball that shows this large at this distance. */
export function trueRadius(focal: number, shown: number, distance: number) {
	return (distance * shown) / Math.hypot(shown, focal);
}

/** A ball's own axes, as seen from the eye: right, up, and back towards the eye. */
export type BallAxes = { right: Vec3; up: Vec3; back: Vec3 };
export function ballAxes(way: Vec3): BallAxes {
	const back = times(unit(way), -1);
	const right = unit(minus([1, 0, 0], times(back, back[0])));
	return { right, up: cross(right, back), back };
}
export const along = ({ right, up, back }: BallAxes, at: Vec3): Vec3 => [
	dot(at, right),
	dot(at, up),
	dot(at, back),
];
/** The reverse of `along`. */
export const outOf = ({ right, up, back }: BallAxes, [x, y, z]: Vec3): Vec3 =>
	add(add(times(right, x), times(up, y)), times(back, z));

/** The axis a world turns round, in its own axes: leaned in the picture and opened towards the eye. */
export const axisOf = (lean: number, open: number): Vec3 => [
	-Math.sin(lean) * Math.cos(open),
	Math.cos(lean) * Math.cos(open),
	Math.sin(open),
];
