import {
	DoubleSide,
	Mesh,
	ShaderMaterial,
	Vector3,
	type WebGLRenderer,
} from "three";
import { createSunShadows, type ShadowMap } from "../../parts/sun-shadows";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import type { TreeKit } from "../../parts/trees/kit";

/** The road ahead of the walker, a texel to 4.7 cm. */
export const walkShadowMap: ShadowMap = {
	size: 1536,
	half: 36,
	away: 95,
	far: 195,
	soft: 0.08,
	lift: 0.03,
	bias: 0.02,
};
/** Metres ahead of the eye to the middle of the map. */
export const AHEAD = 22;

const fixtureShadowVertex = /* glsl */ `
void main() {
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fixtureShadowFragment = /* glsl */ `
void main() {
	gl_FragColor = vec4(1.0);
}
`;

/**
 * The sun's shadows on the road ahead of the walker (../../parts/sun-shadows.ts), cast by the near trees,
 * their leaves cut out, and by what stands by the road.
 */
export function createWalkShadows(
	renderer: WebGLRenderer,
	shared: Record<string, { value: unknown }>,
	trees: TreeKit["draws"],
) {
	const shadows = createSunShadows(renderer, shared, walkShadowMap);
	const { casters } = shadows;
	const fixtureShadowMat = new ShaderMaterial({
		vertexShader: fixtureShadowVertex,
		fragmentShader: fixtureShadowFragment,
		side: DoubleSide,
	});

	const fixtureWrappers = new Map<Mesh, Mesh>();
	const focus = new Vector3();
	const origin = new Vector3();

	return {
		/** `base`: where the places are counted from, x and z in the land. */
		update(
			eyeLocal: Vector3,
			forward: Vector3,
			base: readonly [number, number],
			light: Atmosphere,
			nearbyFixtures: Mesh[],
		) {
			focus.copy(eyeLocal).addScaledVector(forward, AHEAD);
			if (!shadows.aim(light, focus, origin.set(base[0], 0, base[1]))) return;

			for (const { mesh, caster } of trees) {
				// (More kinds of tree come as one goes.)
				if (!caster.parent) casters.add(caster);
				caster.position.copy(mesh.position);
			}

			const activeSet = new Set(nearbyFixtures);
			for (const [src, dst] of fixtureWrappers) {
				if (!activeSet.has(src)) {
					casters.remove(dst);
					fixtureWrappers.delete(src);
				}
			}
			for (const src of nearbyFixtures) {
				let dst = fixtureWrappers.get(src);
				if (!dst) {
					dst = new Mesh(src.geometry, fixtureShadowMat);
					dst.frustumCulled = false;
					casters.add(dst);
					fixtureWrappers.set(src, dst);
				}
				dst.geometry = src.geometry;
				src.getWorldPosition(dst.position);
				dst.visible = src.visible;
			}
			shadows.draw();
		},
		dispose() {
			fixtureWrappers.clear();
			fixtureShadowMat.dispose();
			shadows.dispose();
		},
	};
}
