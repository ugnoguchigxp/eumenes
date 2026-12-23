import {
	AdditiveBlending,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	PlaneGeometry,
	ShaderMaterial,
	type IUniform,
} from "three";
import { STRIDE } from "../megacity/kinds";
import type { Company } from "../megacity/town";
import { orbFragment, orbVertex } from "./air-glsl";
import { Kind, type District } from "./kinds";

/** So many at the most, the nearest first, and only so near, in metres. */
const MOST = 240;
const REACH = 170;

/** The mist that glows round every lantern, thicker as the air is. */
export function createOrbs(
	uniforms: Record<string, IUniform>,
): Company<District> {
	const card = new PlaneGeometry(2, 2);
	const geometry = new InstancedBufferGeometry();
	geometry.setIndex(card.index);
	geometry.setAttribute("position", card.getAttribute("position"));
	const lamps = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
	geometry.setAttribute("aLamp", lamps);
	geometry.instanceCount = 0;
	const strength = { value: 0 };
	const material = new ShaderMaterial({
		uniforms: { uOrb: strength },
		vertexShader: orbVertex,
		fragmentShader: orbFragment,
		transparent: true,
		blending: AdditiveBlending,
		depthWrite: false,
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 15;
	return {
		objects: [mesh],
		put(blocks, { eye, base }) {
			const near: { away: number; row: number[] }[] = [];
			for (const { origin, rounds } of blocks)
				for (let i = 0; i < rounds.length; i += STRIDE) {
					if (rounds[i + 7] !== Kind.lantern) continue;
					const [x, z] = [origin[0] + rounds[i]!, origin[1] + rounds[i + 2]!];
					const away = Math.hypot(x - eye[0], z - eye[1]);
					if (away > REACH) continue;
					const high = rounds[i + 5]!;
					const reach = 0.5 + high * 1.05;
					near.push({
						away,
						row: [
							x - base[0],
							rounds[i + 1]! + high * 0.36,
							z - base[1],
							reach,
						],
					});
				}
			const shown = near.sort((a, b) => a.away - b.away).slice(0, MOST);
			lamps.set(shown.flatMap(({ row }) => row));
			lamps.needsUpdate = true;
			geometry.instanceCount = shown.length;
		},
		light({ visibility }) {
			strength.value =
				(uniforms.uLamps!.value as number) *
				Math.min(1, 0.12 + Math.max(0, 1 - visibility / 900) * 1.25);
			mesh.visible = strength.value > 0.004 && geometry.instanceCount > 0;
		},
		dispose() {
			geometry.dispose();
			card.dispose();
			material.dispose();
		},
	};
}
