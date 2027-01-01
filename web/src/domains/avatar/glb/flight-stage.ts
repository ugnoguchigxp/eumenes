import {
	Color,
	DirectionalLight,
	Group,
	HemisphereLight,
	PerspectiveCamera,
	PointLight,
	Scene,
	Vector3,
} from "three";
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
import { keepProps, type PrepareProps, type Props } from "./keep-props";
import { createProjector, rimLight } from "./projector-stage";

/** The colour of the ship's own lamps, as in its shader: pale teal, calmed with grey. */
const LOW_LIGHT = 0x84bcc4;

/** What the theme behind lends the ship, and how the ship lies under the picture. */
export type Berth = { light: ArrayLike<number>; bridge: Bridge };

function createDeck(
	maid: FlightAsset,
	controls: FlightAsset,
	base: FlightAsset,
	shaders: readonly AvatarShaderPlugin[],
): Props<FlightFrame, Berth> {
	const rig = flightRig(maid, controls);
	const projector = createProjector(base);
	const stage = new Scene();
	// The camera space and the deck are drawn with: all of it stands on the one ship.
	const camera = new PerspectiveCamera(
		(SPACE_FOV * 180) / Math.PI,
		1,
		0.1,
		120,
	);
	const cockpit = new Group();
	// A shader that dresses the whole ship draws both scenes as one.
	const ship = new Scene().add(stage, projector.scene);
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
	const rim = rimLight();
	const panels = new PointLight(0x43ecff, 0.07, 1.16);
	const amber = new Color(0xffe2cc);
	const star = new Color();
	panels.position.set(0.025, 1.1, 0.5);
	floor.position.set(0.5, -2.2, -1.5);
	// Its lights turn with the cockpit.
	cockpit.add(controls.scene, rig.pilot, sun, sun.target, rim, rim.target);
	cockpit.add(panels, floor, floor.target, ...lamps);
	stage.add(cabin, cockpit);
	// Share the actual cabin lights with the surfaces that have no lights of their own.
	const keyDirection = new Vector3();
	const ambientSky = cabin.color.clone().multiplyScalar(cabin.intensity);
	const ambientGround = cabin.groundColor
		.clone()
		.multiplyScalar(cabin.intensity);
	const paint = createAvatarShading(
		rig.pilot,
		shaders,
		() => {
			keyDirection
				.copy(sun.position)
				.sub(sun.target.position)
				.applyQuaternion(cockpit.quaternion)
				.normalize();
			return { keyDirection, ambientSky, ambientGround, pulse: 0 };
		},
		[controls.scene, base.scene],
	);
	return {
		prepare: paint.prepare,
		draw(renderer, sample, { light, bridge }, shading, pulse) {
			const { camera: view, eye, seat, pad } = bridge;
			const { tunnel, clock } = sample;
			rig.pose(sample);
			projector.pose(clock, pulse);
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
				if (!whole) renderer.render(projector.scene, camera);
				// The hologram has a camera of its own and hangs before all of it.
				renderer.clearDepth();
			} finally {
				renderer.autoClear = clear;
			}
		},
		dispose() {
			paint.dispose();
			rig.dispose();
			projector.dispose();
		},
	};
}

/** The ship of the voyage with its pilot, while this maid is on the space theme. */
export const createFlightStage = (
	maid: FlightAsset,
	shaders: readonly AvatarShaderPlugin[],
	prepare?: PrepareProps<Berth>,
) =>
	keepProps(
		["cockpit", "hologram-base"],
		([controls, base]) => createDeck(maid, controls!, base!, shaders),
		prepare,
	);
