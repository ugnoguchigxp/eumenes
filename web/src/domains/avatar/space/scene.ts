import {
	Camera,
	LinearSRGBColorSpace,
	Mesh,
	NoToneMapping,
	PerspectiveCamera,
	Scene,
	WebGLRenderer,
	type Material,
} from "three";
import { createBackdropPost } from "../post";
import { SPACE_FOV, unit, type SpaceCamera, type Vec3 } from "./camera";
import type { Bridge } from "../bridge";
import { createFleet } from "./fleet";
import { eye, type Layout } from "./layout";
import { createOwnShip } from "./own-ship";
import { createGrain, planeGeometry } from "./passes";
import { createRocks } from "./rocks";
import { createShowpiece } from "./showpiece";
import { createSky } from "./sky";
import { createStars } from "./stars";
import { createSun } from "./sun";
import { createTunnel } from "./tunnel";
import type { StarSystem } from "./systems";
import type { Traffic } from "./traffic";
import type { SpaceFrame } from "./voyage";
import { createWorlds } from "./worlds";

const bloom = { bloomStrength: 0.32, bloomThreshold: 0.72 };

/** The light the sky itself sheds: that of its band and of its clouds of gas, by how much of it they fill. */
function gloomOf({ sky }: StarSystem): Vec3 {
	const sum = [0.022, 0.026, 0.036].map((dark, i) => {
		const gas = sky.clouds.reduce(
			(light, { emission, reflection, reach, density }) =>
				light + (emission[i]! + reflection[i]!) * reach * density,
			0,
		);
		return dark + 0.02 * sky.band.glow + 0.07 * gas;
	});
	return sum as unknown as Vec3;
}

/**
 * All of space in one picture: the sky, the star or a showpiece, the worlds, the debris and the
 * tunnel, drawn in that order into one target with room for light brighter than the screen, and
 * brought to the screen by the backdrops' common last step.
 */
export function createSpaceScene(canvas: HTMLCanvasElement) {
	const renderer = new WebGLRenderer({
		canvas,
		alpha: false,
		antialias: false,
		depth: false,
		stencil: false,
	});
	renderer.toneMapping = NoToneMapping;
	// The colours are the screen's own throughout: nothing converts them on the way.
	renderer.outputColorSpace = LinearSRGBColorSpace;
	renderer.autoClear = false;
	const post = createBackdropPost(renderer);
	/** For what is worked out flat: it looks at nothing. */
	const flat = new Camera();
	const camera = new PerspectiveCamera(
		(SPACE_FOV * 180) / Math.PI,
		1,
		0.5,
		30000,
	);
	const scene = new Scene();
	const plane = planeGeometry();
	const grain = createGrain();
	const sky = createSky(renderer, plane, grain, flat);
	const stars = createStars(plane);
	const sun = createSun(plane, grain);
	const showpiece = createShowpiece(renderer, plane, flat);
	const worlds = createWorlds(renderer, plane, grain, flat);
	const rocks = createRocks(plane, grain);
	const fleet = createFleet(renderer, scene);
	const tunnel = createTunnel(renderer, plane, grain, flat);
	const ship = createOwnShip(plane, grain, sky.picture);
	const outside = [
		sky.mesh,
		...stars.meshes,
		sun.mesh,
		showpiece.mesh,
		...worlds.meshes,
		rocks.mesh,
	];
	scene.add(...outside, tunnel.mesh);
	let width = 1;
	let height = 1;
	let ratio = 1;

	return {
		/**
		 * Builds every program before the first picture, beside the browser's other work where it
		 * can: the page does not stand still for them.
		 */
		async compile() {
			const others: Material[] = [
				sky.material,
				worlds.skins.material,
				...showpiece.materials,
				...(tunnel.materials as Material[]),
			];
			const easel = new Scene();
			for (const material of others) easel.add(new Mesh(plane, material));
			fleet.prepare();
			await Promise.all([
				renderer.compileAsync(scene, camera),
				renderer.compileAsync(easel, flat),
				renderer.compileAsync(ship.scene, ship.camera),
			]);
			fleet.prepared();
		},
		resize(across: number, up: number, pixels: number) {
			ratio = pixels;
			width = Math.max(1, Math.round(across * pixels));
			height = Math.max(1, Math.round(up * pixels));
			renderer.setSize(width, height, false);
			post.resize(width, height, 1);
		},
		draw(
			frame: SpaceFrame,
			view: SpaceCamera,
			layout: Layout,
			traffic: Traffic,
			/** The viewer's own ship; null where the figure has no cockpit. */
			bridge: Bridge | null,
		) {
			const { system } = frame;
			const from = eye(layout, frame);
			const { colour } = system.sun;
			const brightest = Math.max(...colour);
			// The star's light on what it falls on: white, a third of the way to the star's own colour.
			const sunlight = colour.map(
				(channel) => 0.65 + (0.35 * channel) / brightest,
			) as unknown as Vec3;
			const gloom = gloomOf(system);
			// Setting off, the last of the system is gone as the tunnel takes over.
			const gone = Math.max(0, frame.leaving - 0.6) / 0.4;
			const present =
				Math.min(1, frame.arrival * 4) * (1 - gone * gone * (3 - 2 * gone));
			const covered = frame.tunnel >= 1;
			for (const mesh of outside) mesh.visible = false;
			sky.follow(system, unit(layout.sun.at), covered, !frame.moving);
			worlds.follow(frame, layout, view, height);
			if (frame.arrival <= 0) showpiece.prepare(system);
			if (!covered) {
				sky.mesh.visible = true;
				sky.view(view);
				stars.draw(frame, system, view, height, ratio);
				sun.draw(system, layout, view, from, frame.clock, present);
				showpiece.draw(
					system,
					layout,
					view,
					from,
					frame.clock,
					present,
					height,
				);
				worlds.draw(
					system,
					layout,
					view,
					from,
					frame,
					sunlight,
					gloom,
					present,
					height,
				);
				rocks.draw(frame, system, view, layout.sun.at, sunlight, height);
			}
			camera.aspect = view.aspect;
			camera.rotation.x = view.pitch;
			camera.updateProjectionMatrix();
			fleet.draw(frame, system, layout, traffic, view, from, sunlight, height);
			tunnel.draw(frame, view, width, height);
			post.render(() => {
				renderer.render(scene, camera);
				if (bridge)
					ship.draw(
						renderer,
						bridge,
						frame,
						system,
						layout,
						from,
						sunlight,
						gloom,
					);
			}, bloom);
		},
		dispose() {
			for (const part of [
				sky,
				stars,
				sun,
				showpiece,
				worlds,
				rocks,
				fleet,
				tunnel,
				ship,
				post,
				plane,
				grain,
				renderer,
			])
				part.dispose();
		},
		/** Gives the context back, and with it everything that was made in it. */
		loseContext() {
			renderer.forceContextLoss();
		},
	};
}
export type SpaceScene = ReturnType<typeof createSpaceScene>;
