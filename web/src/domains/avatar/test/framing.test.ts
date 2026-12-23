import { expect, test } from "bun:test";
import {
	GLB_CHEST_UP_ZOOM,
	GLB_ZOOM_MAX,
	frameGlbFigure,
	type GlbFigure,
} from "../framing";

// A 1.6 m figure whose face is 0.2 m below the top of the hair and slightly left of the body's middle.
const figure: GlbFigure = {
	bottom: 0,
	top: 1.6,
	centerX: 0.02,
	width: 0.7,
	faceX: 0,
	faceY: 1.4,
};
const frame = (zoom: number, x = 0, y = 0, aspect = 1.5) =>
	frameGlbFigure({ zoom, x, y }, aspect, figure);
const top = (zoom: number) => frame(zoom).y + frame(zoom).height / 2;
const bottom = (zoom: number) => frame(zoom).y - frame(zoom).height / 2;

test("100% and below centre the whole figure with a margin", () => {
	const full = frame(1);
	expect(full.height).toBeCloseTo(1.08 * 1.6);
	expect(full.width).toBeCloseTo(full.height * 1.5);
	expect(full.x).toBeCloseTo(0.02);
	expect(full.y).toBeCloseTo(0.8);
	const small = frame(0.5);
	expect(small.height).toBeCloseTo(2 * full.height);
	expect(small.y).toBeCloseTo(0.8);
	// A narrow view fits the figure by its width.
	expect(frame(1, 0, 0, 0.25).height).toBeCloseTo((1.08 * 0.7) / 0.25);
	expect(frame(1, 0, 0, 0.25).y).toBeCloseTo(0.8);
});

test("the chest-up preset leaves room above the hair and ends below the chest", () => {
	const chest = frame(GLB_CHEST_UP_ZOOM);
	expect(chest.height).toBeCloseTo((1.08 * 1.6) / GLB_CHEST_UP_ZOOM);
	expect(top(GLB_CHEST_UP_ZOOM) - 1.6).toBeCloseTo(0.15 * chest.height);
	// About two thirds of the way up the body.
	expect(bottom(GLB_CHEST_UP_ZOOM) / 1.6).toBeGreaterThan(0.6);
	expect(bottom(GLB_CHEST_UP_ZOOM) / 1.6).toBeLessThan(0.7);
	expect(chest.x).toBeCloseTo(0);
});

test("zooming in never loses the head and ends on the face", () => {
	let headroom = top(1) - 1.6;
	let previousBottom = bottom(1);
	for (let zoom = 1.05; zoom <= GLB_ZOOM_MAX; zoom += 0.05) {
		const view = frame(zoom);
		// The framing moves without jumps.
		expect(bottom(zoom)).toBeGreaterThan(previousBottom);
		expect(Math.abs(top(zoom) - 1.6 - headroom)).toBeLessThan(0.03);
		previousBottom = bottom(zoom);
		headroom = top(zoom) - 1.6;
		// The face stays inside the view at every zoom.
		expect(top(zoom)).toBeGreaterThan(1.4);
		expect(bottom(zoom)).toBeLessThan(1.4);
		// Until the view is shorter than the head, the hair is never cut.
		if (view.height > 0.6) expect(top(zoom)).toBeGreaterThan(1.6);
	}
	const close = frame(GLB_ZOOM_MAX);
	expect(close.y).toBeCloseTo(1.4);
	expect(close.x).toBeCloseTo(0);
});

test("offsets move the figure by a share of the view, right and down being positive", () => {
	const base = frame(2);
	const moved = frame(2, 0.1, -0.2);
	expect(moved.x).toBeCloseTo(base.x - 0.1 * base.width);
	expect(moved.y).toBeCloseTo(base.y - 0.2 * base.height);
	expect(moved.height).toBeCloseTo(base.height);
});
