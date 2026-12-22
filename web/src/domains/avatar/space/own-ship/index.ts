import {
	GLSL3,
	Mesh,
	NoBlending,
	PerspectiveCamera,
	RawShaderMaterial,
	Scene,
	Vector2,
	Vector3,
	Vector4,
	type BufferGeometry,
	type CubeTexture,
	type Data3DTexture,
	type WebGLRenderer,
} from "three";
import type { Bridge } from "../../bridge";
import { SPACE_FOV, minus, toView, unit, type Vec3 } from "../camera";
import { lit, type Layout } from "../layout";
import type { StarSystem } from "../systems";
import type { SpaceFrame } from "../voyage";
import { createFrame } from "./frame";
import { buildHull } from "./hull";
import { shipFragment, shipVertex } from "./ship-shader";

/**
 * The ship the viewer flies in: the deck between the cockpit and the projector, the bow ahead, and
 * two posts at the edges. It is drawn last, over space and the tunnel, with the same camera.
 */
export function createOwnShip(
	plane: BufferGeometry,
	grain: Data3DTexture,
	sky: CubeTexture,
) {
	const scene = new Scene();
	const camera = new PerspectiveCamera(
		(SPACE_FOV * 180) / Math.PI,
		1,
		0.5,
		200,
	);
	const material = new RawShaderMaterial({
		glslVersion: GLSL3,
		vertexShader: shipVertex,
		fragmentShader: shipFragment,
		uniforms: {
			grain: { value: grain },
			sky: { value: sky },
			deck: { value: new Vector2(1, 1) },
			eye: { value: 1 },
			sunWay: { value: new Vector3(0, 1, 0) },
			sunlight: { value: new Vector3() },
			world: { value: new Vector4() },
			worldlight: { value: new Vector3() },
			gloom: { value: new Vector3() },
			tunnel: { value: 0 },
			clock: { value: 0 },
			seat: { value: new Vector4() },
			pad: { value: new Vector4() },
		},
		blending: NoBlending,
		side: 2,
	});
	const hull = new Mesh(buildHull(), material);
	hull.frustumCulled = false;
	hull.renderOrder = 10;
	const frame = createFrame(plane);
	scene.add(hull, frame.mesh);

	return {
		scene,
		camera,
		draw(
			renderer: WebGLRenderer,
			{ camera: view, eye, seat, deck, pad }: Bridge,
			moment: SpaceFrame,
			system: StarSystem,
			layout: Layout,
			from: Vec3,
			sunlight: Vec3,
			gloom: Vec3,
		) {
			camera.aspect = view.aspect;
			camera.rotation.x = view.pitch;
			camera.updateProjectionMatrix();
			const { uniforms } = material;
			// The star and the world are gone while the viewer rushes away from them.
			const here = Math.min(1, moment.arrival * 2) * (1 - moment.leaving);
			const own = system.sun.kind === "black-hole" ? 0.35 : 1;
			const strength = here * own;
			const sunWay = unit(minus(layout.sun.at, from));
			const thrown: Vec3 = [
				sunlight[0] * strength,
				sunlight[1] * strength,
				sunlight[2] * strength,
			];
			uniforms.deck!.value.set(deck.left, deck.right);
			uniforms.eye!.value = eye;
			uniforms.sunWay!.value.set(...sunWay);
			uniforms.sunlight!.value.set(...thrown);
			uniforms.gloom!.value.set(...gloom);
			uniforms.tunnel!.value = moment.tunnel;
			uniforms.clock!.value = moment.age;
			uniforms.seat!.value.set(seat.x, seat.z, seat.yaw, 0);
			uniforms.pad!.value.set(
				pad?.x ?? 0,
				pad?.z ?? 0,
				pad?.radius ?? 0,
				pad ? 1 : 0,
			);
			const at = system.worlds.findIndex(({ role }) => role === "main");
			const body = layout.worlds[at];
			const world = system.worlds[at];
			uniforms.worldlight!.value.set(0, 0, 0);
			if (body && world) {
				const way = minus(body.at, from);
				const distance = Math.hypot(...way);
				const wide = Math.asin(Math.min(0.99, body.radius / distance));
				const share =
					here *
					lit(body.at, layout.sun.at, from) *
					Math.min(1, (wide / 0.25) ** 2);
				uniforms.world!.value.set(...unit(way), wide);
				uniforms.worldlight!.value.set(
					world.paint[0][0] * sunlight[0] * share,
					world.paint[0][1] * sunlight[1] * share,
					world.paint[0][2] * sunlight[2] * share,
				);
			}
			frame.place(view.aspect);
			const [x, y] = toView(view, sunWay);
			frame.uniforms.sun!.value.set(x, y);
			frame.uniforms.sunlight!.value.set(...thrown);
			frame.uniforms.gloom!.value.set(...gloom);
			frame.uniforms.tunnel!.value = moment.tunnel;
			renderer.clearDepth();
			renderer.render(scene, camera);
		},
		dispose() {
			hull.geometry.dispose();
			material.dispose();
			frame.dispose();
		},
	};
}
