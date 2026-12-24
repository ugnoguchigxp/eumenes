import { Vector2, Vector3, type MeshStandardMaterial } from "three";
import type { Vec3 } from "./camera";

/** three.js looks along -z where the voyage flies along +z. */
export const placed = (at: Vec3, into = new Vector3()) =>
	into.set(at[0], at[1], -at[2]);

/** The world's disc on the screen that hides a craft, shared by all its materials. */
export type Hide = { value: Vector3 };
/** The area's shape and half its height in pixels, for every dressed material. */
export const area = { value: new Vector2(1, 1) };

/**
 * Fits the material of a craft or a rock to the common picture: its light is brought to the screen's
 * own scale, which the last step expects, and what lies behind a world's disc is left out.
 */
export function dress(
	material: MeshStandardMaterial,
	hide: Hide,
	/** Rough stone: what the sky sheds on it comes mostly from above, so that it keeps a shape in the shade. */
	stony = false,
) {
	material.onBeforeCompile = (shader) => {
		shader.uniforms.uHide = hide;
		shader.uniforms.uArea = area;
		shader.fragmentShader = shader.fragmentShader
			.replace(
				"void main() {",
				`uniform vec3 uHide;
uniform vec2 uArea;
void main() {
	if (uHide.z > 0.0
		&& length(gl_FragCoord.xy / uArea.y - vec2(uArea.x, 1.0) - uHide.xy) < uHide.z) discard;`,
			)
			.replace(
				"#include <opaque_fragment>",
				`#include <opaque_fragment>
	gl_FragColor.rgb = pow(max(gl_FragColor.rgb, vec3(0.0)), vec3(0.45454545));`,
			);
		if (stony)
			shader.fragmentShader = shader.fragmentShader.replace(
				"#include <lights_fragment_end>",
				`#include <lights_fragment_end>
	reflectedLight.indirectDiffuse *= 0.1 + 0.85 * pow(0.5 + 0.5 * normal.y, 2.0);`,
			);
	};
	material.customProgramCacheKey = () =>
		stony ? "voyage-stone" : "voyage-craft";
}
