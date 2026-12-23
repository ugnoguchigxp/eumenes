import {
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	PlaneGeometry,
	ShaderMaterial,
	Vector4,
	type IUniform,
} from "three";
import type { Block } from "./kinds";
import { steamFragment, steamVertex } from "./prop-glsl";

/** So many clouds of steam at the most, and only so near, in metres. */
const MOST = 20;
const REACH = 60;

/** Steam over the vents nearest to the eye. */
export function createSteam(uniforms: Record<string, IUniform>) {
	const card = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
	const geometry = new InstancedBufferGeometry();
	geometry.setIndex(card.index);
	geometry.setAttribute("position", card.getAttribute("position"));
	const vents = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
	const seeds = new InstancedBufferAttribute(new Float32Array(MOST), 1);
	geometry.setAttribute("aVent", vents);
	geometry.setAttribute("aSeed", seeds);
	const material = new ShaderMaterial({
		uniforms,
		vertexShader: steamVertex,
		fragmentShader: steamFragment,
		transparent: true,
		depthWrite: false,
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 20;
	return {
		mesh,
		/** `eye` in the world; places count from `base`. */
		put(
			blocks: Iterable<Block>,
			eye: readonly [x: number, z: number],
			base: readonly [number, number],
		) {
			const near: { place: Vector4; seed: number; away: number }[] = [];
			for (const { origin, vents } of blocks)
				for (const { at, height, seed } of vents) {
					const x = origin[0] + at[0];
					const z = origin[1] + at[2];
					const away = Math.hypot(x - eye[0], z - eye[1]);
					if (away > REACH) continue;
					const place = new Vector4(x - base[0], at[1], z - base[1], height);
					near.push({ place, seed, away });
				}
			// The farthest first: they lie one behind the other.
			const shown = near
				.sort((a, b) => a.away - b.away)
				.slice(0, MOST)
				.reverse();
			shown.forEach(({ place, seed }, i) => {
				vents.setXYZW(i, ...place.toArray());
				seeds.setX(i, seed % 97);
			});
			vents.needsUpdate = seeds.needsUpdate = true;
			geometry.instanceCount = shown.length;
			mesh.visible = shown.length > 0;
		},
		dispose() {
			geometry.dispose();
			card.dispose();
			material.dispose();
		},
	};
}
