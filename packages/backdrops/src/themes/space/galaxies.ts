import {
	Vector2,
	Vector3,
	Vector4,
	type BufferGeometry,
	type Data3DTexture,
} from "three";
import { project, type SpaceCamera } from "./camera";
import type { Layout } from "./layout";
import { createPlane, grainChunk } from "./passes";
import { FAR_GALAXIES, type StarSystem } from "./systems";

/** A galaxy far off: a bright middle in a leaned disc of light, the nearest with a hint of arms. */
const galaxyFragment = `
uniform vec4 place;
uniform vec4 look;
uniform vec2 own;
uniform vec3 warm;
uniform vec3 cool;
${grainChunk}
void main() {
	vec2 from = at - place.xy;
	float c = cos(look.x);
	float s = sin(look.x);
	vec2 p = vec2(c * from.x + s * from.y, (c * from.y - s * from.x) / look.y) / place.z;
	float far = length(p);
	if (far > 1.0) discard;
	float turn = atan(p.y, p.x);
	float mist = 0.7 + 0.6 * noise(vec3(p * 5.0, own.x));
	float arms = 0.5 + 0.5 * cos(2.0 * (turn - 3.4 * log(far + 0.12) + own.x));
	float disc = exp(-far * 3.4) * mist * mix(1.0, 0.45 + 1.1 * arms, look.z * smoothstep(0.08, 0.3, far));
	// The middle is a ball: it is not leaned with the disc.
	float core = exp(-square(length(from) / (place.z * 0.13)));
	// A lane of dust along the nearer side of one that is seen almost from its edge.
	float lane = 1.0 - 0.45 * (1.0 - smoothstep(0.2, 0.45, look.y)) * exp(-square((p.y - 0.12) / 0.16)) * (1.0 - smoothstep(0.2, 0.8, far));
	vec3 light = mix(warm, cool, smoothstep(0.05, 0.55, far)) * disc * 0.62 * lane + warm * core * 0.5;
	result = vec4(light * (1.0 - smoothstep(0.6, 1.0, far)) * place.w, 0.0);
}`;

/** The galaxies far off among the stars, each in a small rectangle of its own. */
export function createGalaxies(geometry: BufferGeometry, grain: Data3DTexture) {
	const planes = Array.from({ length: FAR_GALAXIES }, () =>
		createPlane(
			geometry,
			1.5,
			galaxyFragment,
			{
				grain: { value: grain },
				place: { value: new Vector4() },
				look: { value: new Vector4() },
				own: { value: new Vector2() },
				warm: { value: new Vector3(0.86, 0.74, 0.58) },
				cool: { value: new Vector3(0.5, 0.58, 0.72) },
			},
			"add",
		),
	);
	return {
		meshes: planes.map(({ mesh }) => mesh),
		draw(system: StarSystem, layout: Layout, view: SpaceCamera, shows: number) {
			for (const { mesh } of planes) mesh.visible = false;
			if (shows <= 0) return;
			let next = 0;
			system.things.forEach(({ kind, reach, seed, arms }, i) => {
				const spot = kind === "galaxy" && project(view, layout.things[i]!);
				const plane = planes[next];
				if (!spot || !plane) return;
				next++;
				plane.put(spot.x, spot.y, reach, reach, view.aspect);
				const { place, look, own } = plane.uniforms;
				const [lean, open] = [seed * 3.7, 0.22 + 0.55 * ((seed * 5.3) % 1)];
				place!.value.set(spot.x, spot.y, reach, shows);
				look!.value.set(
					lean,
					arms ? Math.max(open, 0.45) : open,
					arms ? 1 : 0,
					0,
				);
				own!.value.set(seed, 0);
			});
		},
		dispose() {
			for (const plane of planes) plane.dispose();
		},
	};
}
