import {
	DirectionalLight,
	HemisphereLight,
	Mesh,
	MeshBasicMaterial,
	OrthographicCamera,
	Scene,
	SpotLight,
	Vector3,
} from "three";
import { PROJECTOR, projectorScale } from "@eumenes/backdrops/themes/space";
import {
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import type { GlbFigure, GlbFrame } from "../framing";
import { sampler, type FlightAsset } from "./flight-rig";
import { keepProps, type PrepareProps, type Props } from "./keep-props";

/** The rim light the projector shares with the cockpit. */
export const rimLight = () => {
	const rim = new DirectionalLight(0x71deff, 2.5);
	rim.position.set(1, 2.4, 3.6);
	return rim;
};

/** The hologram's projector with the lights on it, in a scene of its own. */
export function createProjector({ scene: base, animations }: FlightAsset) {
	const loop = animations.find((c) => c.name === "motion_projector_loop")!;
	const motion = sampler(base, animations);
	const scene = new Scene();
	const fill = new DirectionalLight(0xffead8, 1.3);
	fill.position.set(-0.8, 2.12, 1.05);
	scene.add(
		base,
		new HemisphereLight(0x9aa8c4, 0xb4d3d8, 0.95),
		fill,
		rimLight(),
	);
	const beam = base.getObjectByName("ApertureLight");
	const glow = new Set<MeshBasicMaterial>();
	base.traverse((node) => {
		if (
			node instanceof Mesh &&
			node.material instanceof MeshBasicMaterial &&
			node.material.transparent
		)
			glow.add(node.material);
	});
	return {
		base,
		scene,
		/** Its light at this moment, the stronger the more `pulse` there is in what the figure says. */
		pose(clock: number, pulse: number) {
			motion.seek(loop.name, clock % loop.duration);
			if (beam instanceof SpotLight) beam.intensity = 0.041 * (1 + pulse);
			for (const m of glow) m.opacity = 0.83 + 0.17 * pulse;
		},
		dispose: motion.dispose,
	};
}

/** The figure and the part of its plane that shows: the projector stands under its soles. */
export type Footing = { figure: GlbFigure; frame: GlbFrame };

/** The projector is seen from this far above, in radians. */
const tilt = 0.19;
/** How far off its camera stands; it changes nothing but what it can see. */
const away = 5;

/** The projector alone, under a figure that has no ship to stand in. */
function createPedestal(
	model: FlightAsset,
	shaders: readonly AvatarShaderPlugin[],
): Props<{ clock: number }, Footing> {
	const projector = createProjector(model);
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 2 * away);
	camera.rotation.x = -tilt;
	const paint = createAvatarShading(model.scene, shaders);
	return {
		prepare: paint.prepare,
		draw(renderer, { clock }, { figure, frame }, shading, pulse) {
			projector.pose(clock, pulse);
			const { width, height } = frame;
			const scale = projectorScale(width / height);
			projector.base.scale.setScalar(scale);
			camera.left = -width / 2;
			camera.right = width / 2;
			camera.top = height / 2;
			camera.bottom = -height / 2;
			// Where its light begins shows where the figure's own camera shows the soles.
			camera.position
				.set(frame.x - figure.centerX, frame.y - figure.bottom, away)
				.applyEuler(camera.rotation)
				.add(new Vector3(0, PROJECTOR.light * scale, 0));
			camera.updateProjectionMatrix();
			// Of the shadings only those that dress the whole are for it.
			paint(paint.resolve(shading).whole ? shading : undefined);
			paint.render({
				renderer,
				scene: projector.scene,
				camera,
				time: clock,
				zoom: 1,
				pulse: 0,
				warmth: 0,
			});
			// The figure has a camera of its own and stands before all of it.
			renderer.clearDepth();
		},
		dispose() {
			paint.dispose();
			projector.dispose();
		},
	};
}

export const createProjectorStage = (
	shaders: readonly AvatarShaderPlugin[],
	prepare?: PrepareProps<Footing>,
) =>
	keepProps(
		["hologram-base"],
		([base]) => createPedestal(base!, shaders),
		prepare,
	);
