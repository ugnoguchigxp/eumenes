import { afterEach, expect, test, vi } from "bun:test";
import { drawingRatio } from "../src/parts/pixels";

afterEach(() => vi.unstubAllGlobals());

test("up to 2560×1440 pixels keep the screen's own density; a larger area is drawn at that many", () => {
	vi.stubGlobal("devicePixelRatio", 2);
	// A laptop's chat area: one and a half times, as before.
	expect(drawingRatio(1280, 800, 1.5)).toBe(1.5);
	expect(drawingRatio(1512, 982, 1.5)).toBe(1.5);
	// A 6K screen (3008×1692 at twice the density) draws about as many pixels as a 2.5K one.
	const ratio = drawingRatio(3008, 1692, 1.5);
	expect(3008 * ratio * 1692 * ratio).toBeCloseTo(2560 * 1440, -2);
	vi.stubGlobal("devicePixelRatio", 1);
	expect(drawingRatio(2560, 1440, 1.5)).toBe(1);
	expect(drawingRatio(0, 0, 1.5)).toBe(1);
});
