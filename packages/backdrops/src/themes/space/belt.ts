import {
	BufferAttribute,
	BufferGeometry,
	GLSL3,
	Points,
	RawShaderMaterial,
	Vector2,
	Vector3,
} from "three";
import { createRandom } from "../../parts/backdrop-gl";
import { fromView, project, type SpaceCamera, type Vec3 } from "./camera";
import { BELT_PACE, GRAINS_AWAY, type StandingBelt } from "./extras";
import { coasting, lit } from "./layout";
import { laying, precision } from "./passes";
import { hidden, rushed } from "./traffic";
import type { SpaceFrame } from "./voyage";

const GRAINS = 1400;

const vertex = `${precision}
in vec3 place;
in vec3 look;
uniform vec2 view;
uniform vec2 lens;
uniform float nearer;
uniform float pixels;
uniform vec3 tint;
out vec3 shade;
void main() {
	vec3 p = vec3(place.xy, place.z - nearer);
	vec3 v = vec3(p.x, p.y * view.x - p.z * view.y, p.z * view.x + p.y * view.y);
	gl_Position = v.z > 0.02 ? vec4(v.xy * lens, 0.0, v.z) : vec4(2.0, 2.0, 0.0, 1.0);
	gl_PointSize = look.x * pixels;
	shade = tint * look.y * vec3(1.0 + look.z, 1.0, 1.0 - look.z);
}`;
const fragment = `${precision}
in vec3 shade;
out vec4 result;
void main() {
	float solid = 1.0 - smoothstep(0.22, 0.5, length(gl_PointCoord - 0.5));
	result = vec4(shade, 1.0) * solid;
}`;

/** The band of a belt as it is seen far off: so many grains, lit by the star. */
export function createGrains() {
	const geometry = new BufferGeometry();
	const places = new BufferAttribute(new Float32Array(GRAINS * 3), 3);
	const looks = new BufferAttribute(new Float32Array(GRAINS * 3), 3);
	geometry.setAttribute("place", places);
	geometry.setAttribute("look", looks);
	geometry.setDrawRange(0, GRAINS);
	const material = new RawShaderMaterial({
		glslVersion: GLSL3,
		vertexShader: vertex,
		fragmentShader: fragment,
		uniforms: {
			view: { value: new Vector2(1, 0) },
			lens: { value: new Vector2(1, 1) },
			nearer: { value: 0 },
			pixels: { value: 1 },
			tint: { value: new Vector3() },
		},
		...laying("cover"),
	});
	const mesh = new Points(geometry, material);
	mesh.frustumCulled = false;
	// Before the worlds, behind everything that passes near by.
	mesh.renderOrder = 4.9;
	let strewn: StandingBelt | null = null;

	/** Lays the grains along the band, as the camera it was composed for sees it. */
	function strew(belt: StandingBelt, camera: SpaceCamera) {
		const { extra, at, wide } = belt;
		const random = createRandom(belt.seed);
		const bell = () => random() + random() + random() - 1.5;
		const { x, y } = project(camera, at)!;
		const [c, s] = [Math.cos(extra.tilt), Math.sin(extra.tilt)];
		for (let i = 0; i < GRAINS; i++) {
			const on = (random() * 2 - 1) * 1.7 * Math.max(1, camera.aspect);
			// It is thicker here and thinner there.
			const swell = 0.75 + 0.35 * Math.sin(on * 3.1 + extra.tilt * 40);
			const off = bell() * wide * 1.35 * swell;
			places.setXYZ(
				i,
				...fromView(camera, [
					(x + c * on - s * off) / camera.focal,
					(y + s * on + c * off) / camera.focal,
					1,
				]),
			);
			looks.setXYZ(
				i,
				1.2 + 2 * random() ** 3,
				0.4 + 0.6 * random(),
				(random() - 0.4) * 0.2,
			);
		}
		places.needsUpdate = looks.needsUpdate = true;
	}

	return {
		mesh,
		draw(
			frame: SpaceFrame,
			belt: StandingBelt | null,
			camera: SpaceCamera,
			view: SpaceCamera,
			sun: Vec3,
			sunlight: Vec3,
			height: number,
		) {
			mesh.visible = !!belt && !hidden(frame);
			if (!belt || !mesh.visible) return;
			if (strewn !== belt) strew(belt, camera);
			strewn = belt;
			const at = material.uniforms;
			at.view!.value.set(Math.cos(view.pitch), Math.sin(view.pitch));
			at.lens!.value.set(view.focal / view.aspect, view.focal);
			at.nearer!.value =
				(coasting(frame) * BELT_PACE) / GRAINS_AWAY + rushed(frame);
			at.pixels!.value = Math.max(0.7, height / 1080);
			// Dust throws light on as well as back: against the star it is not dark.
			const day = 0.5 + 0.5 * lit(belt.at, sun, [0, 0, 0]);
			at.tint!.value.set(
				0.74 * day * sunlight[0],
				0.68 * day * sunlight[1],
				0.6 * day * sunlight[2],
			);
		},
		dispose() {
			geometry.dispose();
			material.dispose();
		},
	};
}
