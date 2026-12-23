import {
	BufferGeometry,
	Color,
	Float32BufferAttribute,
	Mesh,
	MeshBasicMaterial,
	PerspectiveCamera,
	PlaneGeometry,
	Points,
	PointsMaterial,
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

/** How many points of a night sky with nothing but stars in it are light, before and once it is a manga's. */
function starsInInk() {
	const renderer = new WebGLRenderer();
	const scene = new Scene();
	scene.background = new Color(0x08080d);
	const places = Array.from({ length: 60 }, (_, i) => [
		((i % 10) - 4.5) * 9,
		(Math.floor(i / 10) - 2.5) * 7,
		-100,
	]);
	const stars = new BufferGeometry();
	stars.setAttribute("position", new Float32BufferAttribute(places.flat(), 3));
	scene.add(
		new Points(
			stars,
			new PointsMaterial({
				size: 2,
				sizeAttenuation: false,
				depthWrite: false,
			}),
		),
	);
	const camera = new PerspectiveCamera(50, width / height, 0.1, 1000);
	camera.updateMatrixWorld();
	const source = new WebGLRenderTarget(width, height);
	source.depthTexture = depthOf(width, height);
	renderer.setRenderTarget(source);
	renderer.render(scene, camera);
	const lightIn = (target: WebGLRenderTarget) => {
		const pixels = new Uint8Array(width * height * 4);
		renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
		return pixels.filter((v, i) => i % 4 === 1 && v > 100).length;
	};
	const pass = createVisionPass(renderer);
	const result = {
		before: lightIn(source),
		after: lightIn(pass.paint("manga", source, { camera, clock: 0 })),
	};
	pass.dispose();
	source.dispose();
	renderer.dispose();
	return result;
}
declare global {
	interface Window {
		crossings: typeof crossings;
		starsInInk: typeof starsInInk;
	}
}
window.crossings = crossings;
window.starsInInk = starsInInk;
