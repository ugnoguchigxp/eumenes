import {
	ACESFilmicToneMapping,
	DirectionalLight,
	HemisphereLight,
	Mesh,
	MeshBasicMaterial,
	SphereGeometry,
	OrthographicCamera,
	Scene,
	WebGLRenderer,
	type Object3D,
} from "three";
import {
	disposeObject,
	parseEmbeddedGlb,
} from "../../../components/domains/glb-scene";
import {
	passage,
	photosphereRadius,
	type Asset,
	type Traffic,
} from "./traffic";
import { passing, type SpaceFrame } from "./voyage";

type Pose = NonNullable<ReturnType<typeof passage>>["main"];
function placeModel(model: Object3D, pose: Pose) {
	model.position.set(pose.x, pose.y, pose.z);
	model.rotation.set(pose.pitch, pose.yaw, pose.roll, "ZXY");
	model.scale.setScalar(pose.span);
}

/** One transparent canvas for the current system. The sky keeps drawing without it. */
export function createModels(sky: HTMLCanvasElement, onLost?: () => void) {
	const renderer = new WebGLRenderer({ alpha: true, antialias: true });
	renderer.toneMapping = ACESFilmicToneMapping;
	renderer.toneMappingExposure = 0.78;
	const canvas = renderer.domElement;
	canvas.className = "avatar-space-models";
	canvas.setAttribute("aria-hidden", "true");
	canvas.style.opacity = "0";
	const scene = new Scene();
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 12);
	camera.position.z = 5;
	const key = new DirectionalLight(0xffffff, 1.85);
	scene.add(key, new HemisphereLight(0xd3e0fc, 0x8598bd, 1.15));
	let lost = false;
	let disposed = false;
	let aspect = 1;
	let current: SpaceFrame | undefined;
	let plan: Traffic | undefined;
	let pending: AbortController | undefined;
	let landmark: Object3D | undefined;
	let ship: Object3D | undefined;

	function release() {
		pending?.abort();
		for (const model of [landmark, ship]) {
			if (!model) continue;
			scene.remove(model);
			disposeObject(model);
		}
		landmark = ship = undefined;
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
		canvas.style.opacity = String(pose?.opacity ?? 0);
		if (!pose) return;
		if (landmark) placeModel(landmark, pose.main);
		if (ship && pose.vessel) placeModel(ship, pose.vessel);
		const { sun } = current.system;
		const scale = passing(current);
		key.position.set(
			sun.x * aspect * scale - pose.main.x,
			sun.y * scale - pose.main.y,
			sun.depth,
		);
		key.color.setRGB(...sun.colour);
		try {
			renderer.render(scene, camera);
		} catch {
			// A broken model renderer must not reach AvatarStage's failure path for the sky.
			dispose();
		}
	}
	async function load(name: Asset, signal: AbortSignal) {
		try {
			const response = await fetch(`/backdrops/${name}.glb`, { signal });
			if (!response.ok) return;
			const bytes = await response.arrayBuffer();
			if (signal.aborted) return;
			const { scene: model } = await parseEmbeddedGlb(bytes);
			if (signal.aborted || lost) {
				disposeObject(model);
				return;
			}
			if (name === "Swarm") {
				// The sky supplies the visible star. Only depth hides sails behind its disc.
				const occluder = new Mesh(
					new SphereGeometry(photosphereRadius, 32, 16),
					new MeshBasicMaterial({ colorWrite: false }),
				);
				occluder.renderOrder = -1;
				model.add(occluder);
			}
			if (name === plan?.landmark) landmark = model;
			else ship = model;
			scene.add(model);
			// Reduced motion has no next animation frame. Use the exact same frozen clock.
			paint();
		} catch {
			// One missing or cancelled file leaves the other model and the voyage running.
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
				pending = new AbortController();
				void load(plan.landmark, pending.signal);
				if (plan.ship) void load(plan.ship, pending.signal);
			}
			current = frame;
			paint();
		},
	};
}
