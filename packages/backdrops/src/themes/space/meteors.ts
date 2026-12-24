import {
	DynamicDrawUsage,
	GLSL3,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	RawShaderMaterial,
	Vector3,
	type BufferGeometry,
} from "three";
import type { SpaceCamera, Vec3 } from "./camera";
import { shown, type Layout } from "./layout";
import { laying, precision } from "./passes";
import { MOST_FALLS, meteorLight, type Fall } from "./shower";
import type { StarSystem } from "./systems";

/** Their light at its strongest. */
const brightest = 55 / 255;

const vertex = `${precision}
in vec2 corner;
in vec4 streak;
in vec2 look;
uniform float aspect;
uniform float height;
out vec2 q;
out float light;
void main() {
	// From its tail to its head, about two pixels to each side.
	q = corner;
	light = look.x;
	vec2 along = streak.zw;
	float thin = look.y * 1.9 * 2.0 / height;
	vec2 side = normalize(vec2(-along.y, along.x)) * thin;
	vec2 spot = streak.xy + along * (corner.x * 0.5) + side * corner.y;
	gl_Position = vec4(spot / vec2(aspect, 1.0), 0.0, 1.0);
}`;
const fragment = `${precision}
in vec2 q;
in float light;
uniform vec3 tint;
out vec4 result;
void main() {
	float part = q.x * 0.5 + 0.5;
	// Its head is brightest; the tail thins out behind it.
	float side = q.y / (0.45 + 0.55 * part);
	result = vec4(tint * light * max(0.0, 1.0 - side * side)
		* smoothstep(0.0, 0.75, part) * (1.0 - smoothstep(0.93, 1.0, part)), 0.0);
}`;

/** Meteors that fall into the air of the system's own world, on its night side: short faint streaks. */
export function createMeteors(plane: BufferGeometry) {
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute("corner", plane.getAttribute("corner"));
	geometry.setIndex(plane.index);
	const attribute = (name: string, width: number) => {
		const made = new InstancedBufferAttribute(
			new Float32Array(MOST_FALLS * width),
			width,
		);
		made.setUsage(DynamicDrawUsage);
		geometry.setAttribute(name, made);
		return made;
	};
	const streaks = attribute("streak", 4);
	const looks = attribute("look", 2);
	const material = new RawShaderMaterial({
		glslVersion: GLSL3,
		vertexShader: vertex,
		fragmentShader: fragment,
		uniforms: {
			aspect: { value: 1 },
			height: { value: 1 },
			tint: { value: new Vector3() },
		},
		...laying("add"),
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 4.8;
	return {
		mesh,
		draw(
			system: StarSystem,
			layout: Layout,
			view: SpaceCamera,
			from: Vec3,
			height: number,
			present: number,
			shower: { since: number; falls?: readonly Fall[] } | null,
		) {
			mesh.visible = false;
			if (!shower?.falls?.length || present <= 0) return;
			const own = system.worlds.findIndex((world) => world.role === "main");
			const body = layout.worlds[own];
			const disc = body && shown(view, body, from);
			if (!body || !disc) return;
			const { since, falls } = shower;
			falls.forEach(({ x, y, course: [c, s], length, thick, ...one }, i) => {
				const age = since - one.start;
				streaks.setXYZW(
					i,
					disc.x + x * disc.r + c * age * 0.02,
					disc.y + y * disc.r + s * age * 0.02,
					c * length,
					s * length,
				);
				looks.setXY(i, one.light * meteorLight(age, one.fade), thick);
			});
			mesh.visible = true;
			geometry.instanceCount = falls.length;
			streaks.needsUpdate = looks.needsUpdate = true;
			material.uniforms.aspect!.value = view.aspect;
			material.uniforms.height!.value = height;
			material.uniforms
				.tint!.value.set(1, 0.95, 0.86)
				.multiplyScalar(brightest * present);
		},
		dispose() {
			geometry.dispose();
			material.dispose();
		},
	};
}
