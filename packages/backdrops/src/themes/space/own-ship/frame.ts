import { Vector2, Vector3, type BufferGeometry } from "three";
import { createPlane } from "../passes";

/**
 * Two slim posts of the canopy at the left and right edge of a wide picture, leaning in towards the
 * top. They cover almost nothing: they only say that there is a ship round the viewer.
 */
const frameFragment = `
uniform float aspect;
uniform vec2 sun;
uniform vec3 sunlight;
uniform vec3 gloom;
uniform float tunnel;
void main() {
	float side = at.x < 0.0 ? -1.0 : 1.0;
	float half_ = 0.0095 * aspect;
	// The foot of the post is at the edge, its head a little inside.
	float middle = aspect * (0.992 - 0.017 * (at.y + 1.0));
	float u = (abs(at.x) - middle) / half_;
	float pixel = fwidth(at.x) / half_;
	float solid = 1.0 - smoothstep(1.0 - pixel, 1.0, abs(u));
	if (solid <= 0.0) discard;
	vec3 n = vec3(side * u, 0.0, sqrt(max(0.0, 1.0 - u * u)));
	// A flat face with rounded edges, and a seal along its inner side.
	vec3 paint = mix(vec3(0.15, 0.175, 0.24), vec3(0.06, 0.07, 0.09), smoothstep(-0.45, -0.6, u));
	paint *= 1.0 - 0.45 * (1.0 - smoothstep(0.006, 0.006 + fwidth(at.y), abs(mod(at.y + 1.0, 0.5) - 0.25)));
	float lit = max(0.0, dot(n, normalize(vec3(sun, 0.35))));
	vec3 light = sunlight * (0.9 * lit + 0.5 * pow(max(0.0, 1.0 - n.z), 3.0) * step(0.0, n.x * sun.x)) * (1.0 - tunnel)
		+ gloom * 2.0 + vec3(0.56, 0.68, 0.84) * tunnel * (0.3 + 0.7 * smoothstep(0.2, -0.9, u));
	result = vec4(paint * light * 1.4, 1.0) * solid;
}`;

/** The narrowest area, width over height, in which the posts stand. */
const widest = 1.2;

export function createFrame(geometry: BufferGeometry) {
	const plane = createPlane(geometry, 12, frameFragment, {
		sun: { value: new Vector2() },
		sunlight: { value: new Vector3() },
		gloom: { value: new Vector3() },
		tunnel: { value: 0 },
	});
	return {
		mesh: plane.mesh,
		uniforms: plane.uniforms,
		place(aspect: number) {
			plane.put(0, 0, aspect, 1, aspect);
			plane.mesh.visible = aspect >= widest;
		},
		dispose: plane.dispose,
	};
}
