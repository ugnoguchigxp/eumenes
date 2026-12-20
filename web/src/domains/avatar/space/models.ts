import {
	ACESFilmicToneMapping,
	DirectionalLight,
	HemisphereLight,
	Mesh,
	MeshBasicMaterial,
	PCFSoftShadowMap,
	SphereGeometry,
	OrthographicCamera,
	Scene,
	WebGLRenderer,
	type Material,
	type Object3D,
} from "three";
import { disposeObject } from "../../../components/domains/glb-scene";
import { buildCraft } from "./craft";
import {
	othersInView,
	passage,
	photosphereRadius,
	type Traffic,
} from "./traffic";
import { passing, type SpaceFrame } from "./voyage";

type Pose = NonNullable<ReturnType<typeof passage>>["main"];
function placeModel(model: Object3D, pose: Pose) {
	model.position.set(pose.x, pose.y, pose.z);
	model.rotation.set(pose.pitch, pose.yaw, pose.roll, "ZXY");
	model.scale.setScalar(pose.span);
}

/** Every material of one craft. */
function eachMaterial(model: Object3D, use: (material: Material) => void) {
	model.traverse((part) => {
		const material = (part as { material?: Material | Material[] }).material;
		if (Array.isArray(material)) material.forEach(use);
		else if (material) use(material);
	});
}

/**
 * How much of one craft shows, on top of the whole canvas's own fading. Each craft has materials
 * of its own, so this touches nothing else. A craft that shows whole is drawn as a solid one,
 * except one made see-through from the start (`userData.seeThrough`).
 */
function showModel(model: Object3D, opacity: number) {
	model.visible = opacity > 0;
	if (!model.visible || model.userData.opacity === opacity) return;
	model.userData.opacity = opacity;
	const fading = opacity < 1 || model.userData.seeThrough === true;
	eachMaterial(model, (material) => {
		if (material.transparent !== fading) material.needsUpdate = true;
		material.transparent = fading;
		material.opacity = opacity;
	});
}

/** Built after the facility and its ship, one a frame, so that no frame waits long for them. */
const othersPerFrame = 1;

/** One transparent canvas for the current system. The sky keeps drawing without it. */
export function createModels(sky: HTMLCanvasElement, onLost?: () => void) {
	const renderer = new WebGLRenderer({ alpha: true, antialias: true });
	renderer.toneMapping = ACESFilmicToneMapping;
	renderer.toneMappingExposure = 0.72;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = PCFSoftShadowMap;
	renderer.shadowMap.autoUpdate = false;
	const canvas = renderer.domElement;
	canvas.className = "avatar-space-models";
	canvas.setAttribute("aria-hidden", "true");
	canvas.style.opacity = "0";
	const scene = new Scene();
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 12);
	camera.position.z = 5;
	const key = new DirectionalLight(0xffffff, 1.85);
	key.castShadow = true;
	key.shadow.mapSize.set(512, 512);
	key.shadow.bias = -0.0015;
	key.shadow.normalBias = 0.015;
	const hemi = new HemisphereLight(0xd3e0fc, 0x8598bd, 1.15);
	const rim = new DirectionalLight(0x9ab8e8, 0.55);
	scene.add(key, key.target, hemi, rim);
	let lost = false;
	let disposed = false;
	let aspect = 1;
	let current: SpaceFrame | undefined;
	let plan: Traffic | undefined;
	let landmark: Object3D | undefined;
	let ship: Object3D | undefined;
	/** The rest of the system's craft, in the order of the plan; undefined until built. */
	let others: (Object3D | undefined)[] = [];
	let unbuilt = 0;

	function release() {
		for (const model of [landmark, ship, ...others]) {
			if (!model) continue;
			scene.remove(model);
			disposeObject(model);
		}
		landmark = ship = undefined;
		others = [];
		unbuilt = 0;
	}
	function whenLost() {
		lost = true;
		onLost?.();
	}
	function dispose() {
		if (disposed) return;
		disposed = true;
		canvas.removeEventListener("webglcontextlost", whenLost);
		canvas.remove();
		release();
		renderer.dispose();
		if (!lost) renderer.forceContextLoss();
	}
	function resize() {
		if (disposed || lost) return;
		aspect = sky.width / sky.height;
		camera.left = -aspect;
		camera.right = aspect;
		camera.updateProjectionMatrix();
		renderer.setSize(sky.width, sky.height, false);
	}
	function paint() {
		if (disposed || lost || !current || !plan) return;
		// An empty WebGL buffer may be opaque before three.js renders the first scene.
		const pose = landmark || ship ? passage(plan, current, aspect) : null;
		const around = othersInView(plan, current, aspect);
		let showing = false;
		for (const [i, model] of others.entries()) {
			const where = around[i];
			if (!model) continue;
			if (where) {
				placeModel(model, where);
				showing = true;
			}
			showModel(model, where?.opacity ?? 0);
		}
		// The canvas fades the whole system in and out; each craft fades by itself beyond that.
		const whole = 0.86 * current.arrival * (1 - current.leaving);
		canvas.style.opacity = String(pose || showing ? whole : 0);
		if (landmark) {
			if (pose) placeModel(landmark, pose.main);
			showModel(
				landmark,
				pose && whole > 0 ? Math.min(1, pose.opacity / whole) : 0,
			);
		}
		if (ship) {
			if (pose?.vessel) placeModel(ship, pose.vessel);
			showModel(ship, pose?.vessel ? 1 : 0);
		}
		if (!pose && !showing) return;
		const { sun, haze, worlds } = current.system;
		const scale = passing(current);
		const lit = pose?.main ?? { x: 0, y: 0, span: 1, z: 0 };
		key.position.set(
			sun.x * aspect * scale - lit.x,
			sun.y * scale - lit.y,
			sun.depth,
		);
		key.color.setRGB(...sun.colour);
		const primary = worlds[0];
		const planetTint = primary?.air?.colour ?? primary?.paint?.[0];
		const pR = planetTint ? planetTint[0]! : haze.far[0];
		const pG = planetTint ? planetTint[1]! : haze.far[1];
		const pB = planetTint ? planetTint[2]! : haze.far[2];
		const planetMix = planetTint ? 0.34 : 0;
		hemi.color.setRGB(
			sun.colour[0] * 0.45 + haze.near[0] * 0.55,
			sun.colour[1] * 0.45 + haze.near[1] * 0.55,
			sun.colour[2] * 0.45 + haze.near[2] * 0.55,
		);
		hemi.groundColor.setRGB(
			(haze.far[0] * 0.72 + 0.14) * (1 - planetMix) + pR * planetMix,
			(haze.far[1] * 0.72 + 0.14) * (1 - planetMix) + pG * planetMix,
			(haze.far[2] * 0.72 + 0.18) * (1 - planetMix) + pB * planetMix,
		);
		rim.position.set(-key.position.x, -key.position.y * 0.6, 2.2);
		rim.color.setRGB(
			(haze.near[0] * 0.6 + sun.colour[0] * 0.4) * (1 - planetMix * 0.65) +
				pR * planetMix * 0.65,
			(haze.near[1] * 0.6 + sun.colour[1] * 0.4) * (1 - planetMix * 0.65) +
				pG * planetMix * 0.65,
			(haze.near[2] * 0.6 + sun.colour[2] * 0.4) * (1 - planetMix * 0.65) +
				pB * planetMix * 0.65,
		);
		if (landmark && landmark.visible && pose?.main) {
			const span = Math.max(0.25, pose.main.span * 1.6);
			key.target.position.set(pose.main.x, pose.main.y, pose.main.z);
			key.shadow.camera.left = -span;
			key.shadow.camera.right = span;
			key.shadow.camera.top = span;
			key.shadow.camera.bottom = -span;
			key.shadow.camera.near = 0.2;
			key.shadow.camera.far = 12;
			key.shadow.camera.updateProjectionMatrix();
			renderer.shadowMap.needsUpdate = true;
		}
		try {
			renderer.render(scene, camera);
		} catch {
			// A broken model renderer must not reach AvatarStage's failure path for the sky.
			dispose();
		}
	}
	/** The facility and the ship are built from the system's numbers, at once: no file is fetched. */
	function build(next: Traffic) {
		others = next.others.map(() => undefined);
		unbuilt = others.length;
		if (!next.landmark) return;
		try {
			landmark = buildCraft(next.landmark, next.design);
			landmark.traverse((child) => {
				if (child instanceof Mesh) {
					child.castShadow = true;
					child.receiveShadow = true;
				}
			});
			if (next.landmark === "Swarm") {
				// The sky supplies the visible star. Only depth hides collectors behind its disc.
				const occluder = new Mesh(
					new SphereGeometry(photosphereRadius, 32, 16),
					new MeshBasicMaterial({ colorWrite: false }),
				);
				occluder.castShadow = false;
				occluder.receiveShadow = false;
				occluder.renderOrder = -1;
				landmark.add(occluder);
			}
			scene.add(landmark);
			if (next.ship) {
				ship = buildCraft(next.ship, next.shipDesign);
				scene.add(ship);
			}
		} catch (error) {
			// A craft that cannot be built leaves the sky running without it, but says why: a bug
			// here would otherwise only show as an empty sky.
			console.error(
				"voyage: a craft could not be built",
				next.landmark,
				next.ship,
				error,
			);
		}
	}
	/**
	 * The rest of the system's craft, a few a frame; all at once for a still picture, which has no
	 * later frame. One that cannot be built is left out.
	 */
	function buildOthers(all: boolean) {
		if (!plan) return;
		for (
			let built = 0;
			unbuilt > 0 && (all || built < othersPerFrame);
			built++
		) {
			const i = others.length - unbuilt--;
			const other = plan.others[i]!;
			try {
				const model = buildCraft(other.kind, other.design);
				model.visible = false;
				// These fade in and out often: see-through from the start, their shaders are not
				// compiled again each time one begins or ends a fade.
				model.userData.seeThrough = true;
				eachMaterial(model, (material) => {
					material.transparent = true;
				});
				others[i] = model;
				scene.add(model);
			} catch (error) {
				console.error("voyage: a craft could not be built", other.kind, error);
			}
		}
	}
	canvas.addEventListener("webglcontextlost", whenLost);
	sky.after(canvas);
	return {
		resize,
		dispose,
		get lost() {
			return lost;
		},
		draw(frame: SpaceFrame, next: Traffic) {
			if (disposed || lost) return;
			if (plan !== next) {
				release();
				plan = next;
				build(plan);
			}
			buildOthers(!frame.moving);
			current = frame;
			paint();
		},
	};
}
