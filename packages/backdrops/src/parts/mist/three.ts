import {
	DoubleSide,
	Float32BufferAttribute,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	ShaderMaterial,
	Sphere,
	Vector3,
	type IUniform,
} from "three";
import { mistFragment, mistVertex } from "./glsl";
import { ways, type Puff } from "./kinds";

/** Spray and fog (./kinds.ts) for a three.js scene; `light` as `mistFragment` wants it. */
export function createSceneMist(options: {
	uniforms: Record<string, IUniform>;
	light: string;
}) {
	const material = new ShaderMaterial({
		uniforms: options.uniforms,
		vertexShader: mistVertex,
		fragmentShader: mistFragment(options.light),
		transparent: true,
		depthWrite: false,
		side: DoubleSide,
	});
	return {
		build(puffs: readonly Puff[]) {
			const geometry = new InstancedBufferGeometry();
			geometry.setAttribute(
				"position",
				new Float32BufferAttribute(
					[-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0],
					3,
				),
			);
			geometry.setIndex([0, 1, 2, 0, 2, 3]);
			const set = (name: string, values: number[], size: number) =>
				geometry.setAttribute(
					name,
					new InstancedBufferAttribute(new Float32Array(values), size),
				);
			set(
				"aPuff",
				puffs.flatMap(({ at, wide }) => [...at, wide]),
				4,
			);
			set(
				"aWay",
				puffs.flatMap(({ thick, how, turn }) => [thick, ways[how], turn]),
				3,
			);
			geometry.instanceCount = puffs.length;
			const middle = new Vector3();
			for (const { at } of puffs)
				middle.addScaledVector(new Vector3(...at), 1 / puffs.length);
			geometry.boundingSphere = new Sphere(
				middle,
				Math.max(
					0,
					...puffs.map(
						({ at, wide }) => middle.distanceTo(new Vector3(...at)) + wide * 2,
					),
				),
			);
			const mesh = new Mesh(geometry, material);
			mesh.renderOrder = 25;
			return mesh;
		},
		dispose: () => material.dispose(),
	};
}
