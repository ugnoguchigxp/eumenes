import {
	PerspectiveCamera,
	Scene,
	Vector3,
	WebGLRenderer,
	type ShaderMaterial,
} from "three";
import { done, drawAhead, pause } from "../compile-ahead";
import { createSceneRange } from "../mountains/three";
import { createBackdropPost } from "../post";
import { bubbleLayer, bubblesAbout } from "./bubbles";
import { floorAt } from "./ground";
import type { Dive, Leg } from "./dive";
import { drawPictures } from "./growth/cards";
import { poseAt, type Pose } from "./journey";
import { bodied, createLife, LIFE_STRIDE } from "./life";
import type { Optics } from "./optics/optics";
import { seaStock, setSeaMassif } from "./relief";
import { createSeaFloor } from "./scene-floor";
import { setBackground, setLamps, setLight, setSpecks } from "./scene-frame";
import {
	backgroundLayer,
	glassPane,
	heavenLayer,
	lifeLayer,
	sharedUniforms,
	speckLayer,
} from "./scene-layers";
import { createSeaLight } from "./scene-light";
import { createShoals } from "./shoal/layer";
import { surfaceLayer } from "./surface";

const FOV = 55;
/** Milliseconds of making pictures and shapes before the page gets its turn. */
const MAKING = 8;
/** One frame of the voyage, as the scene draws it. */
export type SeaFrame = {
	time: number;
	/** Seconds since the last frame; 0 for a still picture. */
	step: number;
	dive: Dive;
	pose: Pose;
	leg: Leg;
	optics: Optics;
	still: boolean;
};

export function createSeaScene(canvas: HTMLCanvasElement, seed: number) {
	const renderer = new WebGLRenderer({
		canvas,
		// The post pass smooths the edges in its own target; the canvas only takes full-screen passes.
		antialias: false,
		alpha: false,
		powerPreference: "low-power",
	});
	// Should anything after the context fail, the context is given back, not left open.
	try {
		return buildSea(renderer, seed);
	} catch (error) {
		renderer.dispose();
		renderer.forceContextLoss();
		throw error;
	}
}

/** The highest the floor stands of a few places under the eye, ahead and to its sides. */
function highestNear(dive: Dive, eye: Vector3, forward: Vector3) {
	let most = -Infinity;
	for (const [ahead, out] of [
		[0, 0],
		[25, 0],
		[50, 0],
		[35, 30],
		[35, -30],
	] as const)
		most = Math.max(
			most,
			floorAt(
				dive.floor,
				eye.x + forward.x * ahead - forward.z * out,
				eye.z + forward.z * ahead + forward.x * out,
			),
		);
	return most;
}

/** Runs `work` to its end, the page getting its turn every few milliseconds. */
async function inTurns<T>(work: Generator<unknown, T>) {
	// Its first step comes after a turn too, so that nothing before adds to it.
	await pause();
	let since = performance.now();
	let step = work.next();
	while (!step.done) {
		if (performance.now() - since > MAKING) {
			await pause();
			since = performance.now();
		}
		step = work.next();
	}
	return step.value;
}

function buildSea(renderer: WebGLRenderer, seed: number) {
	const post = createBackdropPost(renderer);
	const scene = new Scene();
	const camera = new PerspectiveCamera(FOV, 1, 0.15, 900);
	camera.rotation.order = "YXZ";
	const own = sharedUniforms();
	const light = createSeaLight(renderer, own);
	const shared = light.uniforms;
	const hills = createSceneRange(renderer, seaStock, setSeaMassif);
	const floor = createSeaFloor(scene, light.casters, shared, hills);
	const heaven = heavenLayer(scene, renderer);
	const { backUniforms, background, full } = backgroundLayer(
		scene,
		shared,
		heaven.sky,
	);
	const surface = surfaceLayer(
		scene,
		renderer,
		shared,
		backUniforms,
		heaven.sky,
	);

	const life = createLife(seed);
	const { lifeMeshes, bodies } = lifeLayer(scene, light.casters, shared);
	const shoals = createShoals(scene, shared);
	const { specks, speckGeometry, speckUniforms } = speckLayer(
		scene,
		shared,
		seed,
	);
	const bubbles = bubbleLayer(scene, shared, seed);
	const { pane, glassUniforms } = glassPane(scene, full);

	let width = 1;
	let height = 1;
	let pixels = 1;
	const forward = new Vector3();
	const right = new Vector3();

	/** Sets the eye where the boat is, rocking on the waves afloat and barely below. Returns its yaw. */
	function aim(
		{ pose, time, still }: SeaFrame,
		afloat: boolean,
		swell: number,
	) {
		const rock = afloat ? 1 : 0.2;
		const roll =
			rock * (0.038 * Math.sin(time * 0.9) + 0.012 * Math.sin(time * 1.7)) -
			(still ? 0 : pose.roll);
		const tilt = rock * 0.024 * Math.sin(time * 0.7 + 2);
		// Upright pictures are narrow: they turn farther to what is passed, and look lower, so
		// that the way ahead comes out over the figure's head.
		const upright = width < height;
		const yaw =
			pose.heading +
			(upright ? Math.max(-0.7, Math.min(0.7, pose.look * 2)) : pose.look);
		const pitch = pose.pitch + tilt - (upright ? 0.105 : 0);
		const bob = afloat && pose.y > -1.5 ? swell * 0.8 : 0;
		camera.position.set(pose.x, pose.y + bob, pose.z);
		camera.rotation.set(
			pitch,
			Math.atan2(-Math.cos(yaw), -Math.sin(yaw)),
			roll,
		);
		camera.updateMatrixWorld();
		forward.set(
			Math.cos(yaw) * Math.cos(pitch),
			Math.sin(pitch),
			Math.sin(yaw) * Math.cos(pitch),
		);
		right.set(-Math.sin(yaw), 0, Math.cos(yaw));
		return yaw;
	}

	return {
		renderer,
		/** Has the floor's hills made off the page's thread: nothing is drawn, nor any dive worked out, before. */
		raise: hills.make,
		/**
		 * Draws the pictures of the soft growth and makes its shapes, then the waves seen and those
		 * that bend the light, the page going on meanwhile.
		 */
		async fill() {
			floor.plant(await inTurns(drawPictures()));
			await inTurns(floor.grow());
			await pause();
			for (const { make } of [surface, light]) {
				make();
				await done(renderer);
			}
		},
		resize(w: number, h: number, ratio: number) {
			width = Math.max(1, w);
			height = Math.max(1, h);
			pixels = ratio;
			renderer.setPixelRatio(ratio);
			renderer.setSize(width, height, false);
			post.resize(width, height, ratio);
			camera.aspect = width / height;
			camera.updateProjectionMatrix();
			// Point sizes are in metres: so many pixels per metre at one metre away.
			speckUniforms.uScale.value =
				(height * ratio) / (2 * Math.tan((FOV * Math.PI) / 360));
			bubbles.uniforms.uScale.value = speckUniforms.uScale.value;
			light.picture.set(Math.floor(width * ratio), Math.floor(height * ratio));
			speckUniforms.uHalf.value.copy(light.picture).multiplyScalar(0.5);
		},
		/**
		 * Builds every program `frame` needs before the first picture, beside the browser's other
		 * work where it can: the page does not stand still for them.
		 */
		async compile(frame: SeaFrame) {
			// The tiles first, a step at a time, not all in the drawing that follows.
			await inTurns(floor.lay(frame.dive, frame.pose.x, frame.pose.z));
			return drawAhead(renderer, () => this.draw(frame));
		},
		draw(frame: SeaFrame) {
			const { optics, dive, leg, time } = frame;
			const build = floor.use(dive);
			// The boat rocks on the waves afloat, and barely below.
			const afloat =
				leg.stage === "surface" ||
				leg.stage === "breach" ||
				leg.stage === "submerge";
			const swell =
				0.1 * Math.sin(time * 1.3) + 0.06 * Math.sin(time * 2.1 + 1);
			const yaw = aim(frame, afloat, swell);

			const eye = camera.position;
			const depth = Math.max(0, -eye.y);
			setLight(own, camera, forward, right, time, optics);
			const nearLine = Math.abs(eye.y - swell) < 1.4 && afloat;
			const air = !nearLine && eye.y > 0;
			own.uBreach.value = nearLine ? 1 : 0;
			own.uLevel.value = swell;
			setLamps(own, build.lamps);

			heaven.update(optics.sky.sky, time, frame.still, air && !nearLine);
			setBackground(backUniforms, camera, optics, {
				air,
				depth,
				dive,
			});
			surface.update(eye, yaw, time, optics.sky, {
				air: air || nearLine,
				water: !air,
			});

			// The floor and what stands on it only while the boat is near enough to see them.
			const above = eye.y - highestNear(dive, eye, forward);
			// As far as anything is seen, and the lamps' light comes.
			const seen = Math.min(60, optics.silhouette[1] * 1.25);
			const near = !air && above < seen + 70;
			floor.show(dive, eye, near, near && above < seen + 30, time, frame.still);

			// The animals: none while afloat.
			const herds = life.update(
				frame.step,
				{
					x: eye.x,
					y: eye.y,
					z: eye.z,
					yaw,
					depth,
					visibility: seen,
					time,
				},
				dive,
				near && above < seen + 20,
			);
			for (const kind of bodied) {
				const { mesh, geometry, buffer, shadow: cast } = lifeMeshes[kind];
				const herd = herds[kind];
				mesh.visible = !air && herd.count > 0;
				if (cast) cast.visible = mesh.visible;
				geometry.instanceCount = herd.count;
				if (herd.count) {
					(buffer.array as Float32Array).set(
						herd.data.subarray(0, herd.count * LIFE_STRIDE),
					);
					buffer.needsUpdate = true;
				}
			}

			if (air) shoals.hide();
			else {
				shoals.update({
					dive,
					haunts: build.haunts,
					eye,
					time,
					step: frame.step,
					near,
					tuna: herds.tuna,
				});
			}

			specks.visible = !air;
			speckUniforms.uAnchor.value.set(
				eye.x,
				-40 * Math.log(1 + depth / 40),
				eye.z,
			);
			setSpecks(speckUniforms, optics, build.sources, near);
			const before = poseAt(dive, time - 0.25);
			const after = poseAt(dive, time + 0.25);
			speckUniforms.uGoes.value
				.set(after.x - before.x, 0, after.z - before.z)
				.multiplyScalar(frame.still ? 0 : 2 / 48);
			const sinceBreach = time - dive.breach;
			bubbles.mesh.visible = !air;
			bubbles.update(
				dive,
				build.sources,
				eye,
				bubblesAbout(depth, leg, time, shoals.within(time)),
				near,
			);
			glassUniforms.uTime.value = time;
			glassUniforms.uAspect.value = camera.aspect;
			glassUniforms.uAbove.value.set(...optics.sky.horizon);
			glassUniforms.uBelow.value.set(...optics.sky.skyTop).multiplyScalar(0.3);
			glassUniforms.uDrops.value =
				air && sinceBreach > 0 ? Math.max(0, 1 - (sinceBreach - 3) / 16) : 0;
			if (!air)
				light.draw({
					camera,
					forward,
					optics,
					depth,
					floorDepth: near ? -floorAt(dive.floor, eye.x, eye.z) : depth + 40,
					time,
					still: frame.still,
				});
			const bloomStrength = air ? 0.24 : 0.3;
			const bloomThreshold = air ? 0.82 : 0.64;
			post.render(
				() => {
					renderer.render(scene, camera);
				},
				{ bloomStrength, bloomThreshold },
			);
		},
		/** For tests and the scene's own checks: how many fish, parts and tiles are in use. */
		get counts() {
			return { fish: shoals.fish, ...floor.counts };
		},
		get size() {
			return [width, height, pixels] as const;
		},
		dispose() {
			hills.stop();
			hills.dispose();
			floor.dispose();
			light.dispose();
			for (const kind of bodied) {
				lifeMeshes[kind].geometry.dispose();
				(lifeMeshes[kind].mesh.material as ShaderMaterial).dispose();
				lifeMeshes[kind].shadow?.material.dispose();
				bodies[kind].dispose();
			}
			shoals.dispose();
			speckGeometry.dispose();
			(specks.material as ShaderMaterial).dispose();
			bubbles.dispose();
			full.dispose();
			(background.material as ShaderMaterial).dispose();
			(pane.material as ShaderMaterial).dispose();
			surface.dispose();
			heaven.dispose();
			post.dispose();
			renderer.dispose();
		},
	};
}
export type SeaScene = ReturnType<typeof createSeaScene>;
