import {
	DoubleSide,
	Mesh,
	ShaderMaterial,
	Vector3,
	type WebGLRenderer,
} from "three";
import { createSunShadows, type ShadowMap } from "../sun-shadows";
import type { TreeKit } from "../trees/kit";
import type { Atmosphere } from "./sky";

/** The near town and woods outside the window, a texel to 7.6 cm. */
export const trainShadowMap: ShadowMap = {
	size: 2048,
	half: 78,
	away: 140,
	far: 300,
	soft: 0.16,
	lift: 0.06,
	bias: 0.03,
};
/** From the window straight out to the middle of the map. */
const OUT = -68;
const CHUNK_REACH = 160;

const solidShadowVertex = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aSize;
attribute vec4 aGrid;
void main() {
	float kind = floor(aSize.w + 0.5);
	float flags = floor(aGrid.w + 0.5);
	float isClear = mod(floor(flags / 32.0), 2.0);
	if (kind == 3.0 || kind == 7.0 || (kind == 5.0 && isClear > 0.5)) {
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		return;
	}
	vec3 p = position;
#ifdef PRISM
	if (aAt.w > 0.5) p = vec3(p.z, p.y, -p.x);
	float turn = 0.0;
#else
	float turn = aAt.w;
#endif
	vec3 local = p * aSize.xyz;
	float c = cos(turn);
	float s = sin(turn);
	local.xy = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
	vec4 world = modelMatrix * vec4(local + aAt.xyz, 1.0);
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const solidShadowFragment = /* glsl */ `
void main() {
	gl_FragColor = vec4(1.0);
}
`;

export type ShadowSource = {
	mesh: Mesh;
	prism?: boolean;
};

/**
 * The sun's shadows on the land outside the window (../sun-shadows.ts), cast by the near town and
 * the near trees.
 */
export function createTrainShadows(
	renderer: WebGLRenderer,
	shared: Record<string, { value: unknown }>,
	trees: TreeKit["draws"],
) {
	const shadows = createSunShadows(renderer, shared, trainShadowMap);
	const { casters } = shadows;
	const boxMat = new ShaderMaterial({
		vertexShader: solidShadowVertex,
		fragmentShader: solidShadowFragment,
		side: DoubleSide,
	});
	const prismMat = new ShaderMaterial({
		defines: { PRISM: "1" },
		vertexShader: solidShadowVertex,
		fragmentShader: solidShadowFragment,
		side: DoubleSide,
	});

	const treeWrappers = trees.map(({ mesh: src, shadow }) => {
		const dst = new Mesh(src.geometry, shadow);
		dst.frustumCulled = false;
		dst.visible = src.visible;
		casters.add(dst);
		return { src, dst };
	});
	const solidWrappers = new Map<Mesh, Mesh>();

	const focus = new Vector3(0, 0, OUT);
	const origin = new Vector3();

	return {
		/** `distance`: how far along the line the window is, from which the places are counted. */
		update(distance: number, light: Atmosphere, nearbySolids: ShadowSource[]) {
			if (!shadows.aim(light, focus, origin.set(distance, 0, 0))) return;

			for (const entry of treeWrappers) {
				entry.dst.geometry = entry.src.geometry;
				entry.dst.visible = entry.src.visible;
				entry.dst.position.copy(entry.src.position);
			}

			const active = new Set<Mesh>();
			for (const source of nearbySolids) {
				if (Math.abs(source.mesh.position.x + 40) > CHUNK_REACH) continue;
				active.add(source.mesh);
				let dst = solidWrappers.get(source.mesh);
				if (!dst) {
					dst = new Mesh(
						source.mesh.geometry,
						source.prism ? prismMat : boxMat,
					);
					dst.frustumCulled = false;
					casters.add(dst);
					solidWrappers.set(source.mesh, dst);
				}
				dst.geometry = source.mesh.geometry;
				dst.position.copy(source.mesh.position);
				dst.visible = source.mesh.visible;
			}
			for (const [src, dst] of solidWrappers) {
				if (!active.has(src)) {
					casters.remove(dst);
					solidWrappers.delete(src);
				}
			}

			shadows.draw();
		},
		dispose() {
			solidWrappers.clear();
			boxMat.dispose();
			prismMat.dispose();
			shadows.dispose();
		},
	};
}
export type TrainShadows = ReturnType<typeof createTrainShadows>;
