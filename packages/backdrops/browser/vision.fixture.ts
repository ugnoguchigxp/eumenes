import {
	Mesh,
	MeshBasicMaterial,
	PerspectiveCamera,
	PlaneGeometry,
	Scene,
	WebGLRenderTarget,
	WebGLRenderer,
} from "three";
import { createVisionPass, depthOf } from "../src/parts/vision/three";
import type { Vision } from "../src/parts/vision/kinds";

const [width, height] = [640, 360];

/**
 * An endless plain seen from high up, painted from two places a hair's breadth apart: the share
 * of the picture that is not the same, for each of the places along x.
 */
function crossings(vision: Exclude<Vision, "none">, places: number[]) {
	const renderer = new WebGLRenderer({
		canvas: document.createElement("canvas"),
	});
	renderer.setSize(width, height, false);
	const scene = new Scene();
	const ground = new Mesh(
		new PlaneGeometry(200_000, 200_000),
		new MeshBasicMaterial({ color: 0x808080 }),
	);
	ground.rotation.x = -Math.PI / 2;
	scene.add(ground);
	const camera = new PerspectiveCamera(50, width / height, 1, 60_000);
	camera.position.y = 900;
	camera.rotation.x = -0.5;
	camera.updateMatrixWorld();
	const source = new WebGLRenderTarget(width, height);
	source.depthTexture = depthOf(width, height);
	renderer.setRenderTarget(source);
	renderer.render(scene, camera);
	const pass = createVisionPass(renderer);
	const seenFrom = (x: number) => {
		const view = { camera, eye: [x, 900, 40], clock: 3 };
		pass.turnTo(vision, true, source, view);
		const made = pass.paint(vision, source, view);
		const pixels = new Uint8Array(width * height * 4);
		renderer.readRenderTargetPixels(made, 0, 0, width, height, pixels);
		return pixels;
	};
	const differences = places.map((x) => {
		const [before, after] = [seenFrom(x - 0.01), seenFrom(x + 0.01)];
		// A step or two of 255 is only rounding.
		const moved = before.filter((v, i) => Math.abs(v - after[i]!) > 2);
		return moved.length / before.length;
	});
	const light = seenFrom(places[0]!).reduce(
		(most, v, i) => (i % 4 === 1 ? Math.max(most, v) : most),
		0,
	);
	const error = renderer.getContext().getError();
	pass.dispose();
	source.dispose();
	renderer.dispose();
	return { differences, light, error };
}
declare global {
	interface Window {
		crossings: typeof crossings;
	}
}
window.crossings = crossings;
