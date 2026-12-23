import { createBackdropPost } from "@eumenes/backdrops/parts/post";
import type { Look, Vision } from "@eumenes/backdrops/parts/vision/kinds";
import {
	LinearSRGBColorSpace,
	NoToneMapping,
	PerspectiveCamera,
	Scene,
	WebGLRenderer,
} from "three";
import type { RibbonFrame } from "./motion";
import { VIEW_ANGLE, sightOf } from "./view";

/** What the ribbons' own drawing does here, in the canvas's context. */
type Drawing = {
	/** The whole picture, straight to the screen. */
	draw(frame: RibbonFrame, width: number, height: number): void;
	/** Only what has depth, into the target that is bound. */
	drawSolids(frame: RibbonFrame, width: number, height: number): void;
};

/**
 * The ribbons painted anew in a vision, as the other themes are (@eumenes/backdrops/parts/vision).
 * three.js draws beside the ribbons' own WebGL in the same context, and each starts from a clean
 * state after the other.
 */
export function createRibbonVision(
	canvas: HTMLCanvasElement,
	context: WebGL2RenderingContext,
	ribbons: Drawing,
) {
	const renderer = new WebGLRenderer({ canvas, context });
	// The colours are the screen's own throughout: nothing converts them on the way.
	renderer.outputColorSpace = LinearSRGBColorSpace;
	renderer.toneMapping = NoToneMapping;
	renderer.autoClear = false;
	renderer.setClearColor(0x000000, 0);
	const look: Look = { vision: "none" };
	const camera = new PerspectiveCamera(VIEW_ANGLE);
	camera.matrixAutoUpdate = false;
	const empty = new Scene();
	let frame: RibbonFrame;
	const post = createBackdropPost(renderer, look, undefined, () => {
		renderer.resetState();
		ribbons.draw(frame, canvas.width, canvas.height);
	});

	function drawSolids() {
		const target = renderer.getRenderTarget();
		renderer.resetState();
		renderer.setRenderTarget(target);
		ribbons.drawSolids(frame, canvas.width, canvas.height);
		renderer.resetState();
		renderer.setRenderTarget(target);
		// Nothing more, but three.js then makes one picture of the target's samples.
		renderer.render(empty, camera);
	}

	return {
		resize(pixels: number) {
			renderer.setSize(canvas.width, canvas.height, false);
			post.resize(canvas.width / pixels, canvas.height / pixels, pixels);
		},
		/** Until a newly chosen vision is ready, the picture stays as it was. */
		draw(next: RibbonFrame, vision: Vision, still: boolean) {
			frame = next;
			look.vision = vision;
			const aspect = canvas.width / canvas.height;
			const sight = sightOf(frame, aspect);
			camera.matrix.fromArray(sight.matrix).transpose();
			camera.aspect = aspect;
			camera.near = sight.near;
			camera.far = sight.far;
			camera.updateProjectionMatrix();
			// Nothing tells three.js of a matrix that is set by hand.
			camera.updateMatrixWorld(true);
			renderer.resetState();
			post.render(drawSolids, {
				bloomStrength: 0,
				bloomThreshold: 1,
				still,
				view: {
					camera,
					eye: sight.eye,
					clock: frame.clock,
					painted: [1, 0],
					// A dark line round every dot of a thin ribbon would leave nothing of its colour.
					figure: { keen: 0 },
				},
			});
		},
		dispose() {
			post.dispose();
			renderer.dispose();
		},
	};
}
