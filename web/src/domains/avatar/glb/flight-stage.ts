import {
	Color,
	DirectionalLight,
	Group,
	HemisphereLight,
	Mesh,
	MeshBasicMaterial,
	PerspectiveCamera,
	PointLight,
	Scene,
	SpotLight,
	type WebGLRenderer,
} from "three";
import {
	disposeObject,
	parseEmbeddedGlb,
} from "../../../components/domains/glb-scene";
import {
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import {
	PROJECTOR,
	SPACE_FOV,
	type Bridge,
	type FlightFrame,
} from "@eumenes/backdrops/themes/space";
import { flightRig, type FlightAsset } from "./flight-rig";

/** The colour of the ship's own lamps, as in its shader: pale teal, calmed with grey. */
const LOW_LIGHT = 0x84bcc4;

function createDeck(
	maid: FlightAsset,
	controls: FlightAsset,
	base: FlightAsset,
	shaders: readonly AvatarShaderPlugin[],
) {
	const rig = flightRig(maid, controls, base);
	const stage = new Scene();
	const projection = new Scene();
	// The camera space and the deck are drawn with: all of it stands on the one ship.
	const camera = new PerspectiveCamera(
		(SPACE_FOV * 180) / Math.PI,
		1,
		0.1,
		120,
	);
	const cockpit = new Group();
	// A shader that dresses the whole ship draws both scenes as one.
	const ship = new Scene().add(stage, projection);
	const paint = createAvatarShading(rig.pilot, shaders, undefined, [
		controls.scene,
		base.scene,
	]);
	// The ship's own lamps lie low: the cockpit is lit from the floor more than from above, and the
	// less the higher a part of it is.
	const cabin = new HemisphereLight(0x7d87a2, 0xa9cdd2, 0.55);
	const floor = new DirectionalLight(LOW_LIGHT, 1.5);
	const lamps = [
		[0, -0.35, 0.1, 3.5],
		[0.8, -0.45, -1.5, 11],
		[-0.8, -0.45, -1.5, 11],
	].map(([x, y, z, strength]) => {
		const lamp = new PointLight(LOW_LIGHT, strength, 4);
		lamp.position.set(x!, y!, z!);
		return lamp;
	});
	const sun = new DirectionalLight(0xffe2cc, 1.7);
	const rim = new DirectionalLight(0x71deff, 2.5);
	const panels = new PointLight(0x43ecff, 0.07, 1.16);
	const amber = new Color(0xffe2cc);
	const star = new Color();
	panels.position.set(0.025, 1.1, 0.5);
	rim.position.set(1, 2.4, 3.6);
	floor.position.set(0.5, -2.2, -1.5);
	// Its lights turn with the cockpit.
	cockpit.add(controls.scene, rig.pilot, sun, sun.target, rim, rim.target);
	cockpit.add(panels, floor, floor.target, ...lamps);
	stage.add(cabin, cockpit);
	const fill = new DirectionalLight(0xffead8, 1.3);
	fill.position.set(-0.8, 2.12, 1.05);
	projection.add(
		base.scene,
		new HemisphereLight(0x9aa8c4, 0xb4d3d8, 0.95),
		fill,
		rim.clone(),
	);
	const beam = base.scene.getObjectByName("ApertureLight");
	const glow = new Set<MeshBasicMaterial>();
	base.scene.traverse((node) => {
		if (
			node instanceof Mesh &&
			node.material instanceof MeshBasicMaterial &&
			node.material.transparent
		)
			glow.add(node.material);
	});
	return {
		prepare: paint.prepare,
		draw(
			renderer: WebGLRenderer,
			sample: FlightFrame,
			light: ArrayLike<number>,
			shading: string | undefined,
			{ camera: view, eye, seat, pad }: Bridge,
			pulse: number,
		) {
			const { tunnel, clock } = sample;
			rig.pose(sample);
			camera.aspect = view.aspect;
			camera.position.y = eye;
			camera.rotation.x = view.pitch;
			camera.updateProjectionMatrix();
			cockpit.position.set(seat.x, 0, -seat.z);
			cockpit.rotation.y = Math.PI - seat.yaw;
			base.scene.visible = !!pad;
			if (pad) {
				base.scene.position.set(pad.x, 0, -pad.z);
				base.scene.scale.setScalar(pad.radius / PROJECTOR.radius);
			}
			star.setRGB(light[0]!, light[1]!, light[2]!);
			sun.color.copy(amber).lerp(star, light[3]!);
			sun.position.set(-2 - (light[4] ?? 0), 3.2 + (light[5] ?? 0), -2.4);
			sun.intensity = 0.55 - 0.3 * tunnel;
			rim.intensity = 1.3 + 2.2 * tunnel;
			panels.intensity = 0.07 + 0.11 * tunnel;
			if (beam instanceof SpotLight) beam.intensity = 0.041 * (1 + pulse);
			for (const m of glow) m.opacity = 0.83 + 0.17 * pulse;
			const { whole } = paint.resolve(shading);
			paint(shading === "hologram" ? "standard" : shading);
			paint.render({
				renderer,
				scene: whole ? ship : stage,
				camera,
				time: clock,
				zoom: 1,
				pulse: 0,
				warmth: 0,
			});
			const clear = renderer.autoClear;
			renderer.autoClear = false;
			try {
				if (!whole) renderer.render(projection, camera);
				// The hologram has a camera of its own and hangs before all of it.
				renderer.clearDepth();
			} finally {
				renderer.autoClear = clear;
			}
		},
		dispose() {
			paint.dispose();
			rig.dispose();
		},
	};
}

/** Draws the cockpit and the projector once, for `prepare`. */
type Rehearsal = (
	renderer: WebGLRenderer,
	light: ArrayLike<number>,
	shading: string | undefined,
	bridge: Bridge,
) => void;

/** Accessory GLBs live only while this maid is on the space theme. The
 * speaker keeps its own mixer and works even if the props are unavailable. */
export function createFlightStage(
	maid: FlightAsset,
	shaders: readonly AvatarShaderPlugin[],
	/** Has the programs of what `draw` draws made before the cockpit is first shown, and the shading. */
	prepare: (
		draw: Rehearsal,
		shade: (shading: string) => Promise<void>,
	) => Promise<unknown> = async () => {},
) {
	let controller: AbortController | undefined;
	let deck: ReturnType<typeof createDeck> | undefined;
	let frame: FlightFrame | undefined;
	let missing = false;
	let seated = false;
	const props = new Set<FlightAsset>();
	function release() {
		controller?.abort();
		controller = undefined;
		seated = false;
		deck?.dispose();
		deck = undefined;
		for (const model of props) disposeObject(model.scene);
		props.clear();
	}
	async function load(name: string, signal: AbortSignal) {
		const response = await fetch("/avatars/" + name + ".glb", { signal });
		if (!response.ok) throw new Error("Flight prop unavailable: " + name);
		const bytes = await response.arrayBuffer();
		signal.throwIfAborted();
		const model = await parseEmbeddedGlb(bytes);
		if (signal.aborted) {
			disposeObject(model.scene);
			signal.throwIfAborted();
		}
		props.add(model);
		return model;
	}
	return {
		get active() {
			return seated;
		},
		/** The props could not be loaded: the figure stands before space without a ship. */
		get missing() {
			return missing;
		},
		/** Has made what a shading needs of the ship, if there is one. */
		async prepare(shading: string) {
			await deck?.prepare(shading);
		},
		setFlight(next: FlightFrame | undefined, redraw: () => void) {
			const previous = frame;
			frame = next;
			if (!next) {
				if (previous) release();
				return;
			}
			// Request once on entry, even when a prop is unavailable.
			if (previous) return;
			missing = false;
			controller = new AbortController();
			const { signal } = controller;
			void Promise.all([load("cockpit", signal), load("hologram-base", signal)])
				.then(async ([controls, base]) => {
					if (signal.aborted) return;
					const made = (deck = createDeck(maid, controls, base, shaders));
					await prepare(
						(renderer, light, shading, bridge) =>
							made.draw(renderer, next, light, shading, bridge, 0),
						made.prepare,
					);
					if (signal.aborted) return;
					seated = true;
					redraw();
				})
				.catch(() => {
					if (signal.aborted) return;
					release();
					missing = true;
					redraw();
				});
		},
		draw(
			renderer: WebGLRenderer,
			light: ArrayLike<number>,
			shading: string | undefined,
			bridge: Bridge,
			pulse: number,
		) {
			if (frame) deck?.draw(renderer, frame, light, shading, bridge, pulse);
		},
		dispose() {
			frame = undefined;
			release();
		},
	};
}
