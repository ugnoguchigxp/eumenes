import { WebGLRenderer } from "three";

/** The one renderer that the walk's scenes, one after another, draw with on `canvas`. */
export function createWalkRenderer(canvas: HTMLCanvasElement) {
	return new WebGLRenderer({
		canvas,
		// The post pass smooths the edges in its own target; the canvas only takes full-screen passes.
		antialias: false,
		alpha: false,
		powerPreference: "low-power",
	});
}
