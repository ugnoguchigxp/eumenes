import {
	BufferGeometry,
	DoubleSide,
	Float32BufferAttribute,
	Mesh,
	ShaderMaterial,
	type IUniform,
} from "three";
import { workFragment, workVertex } from "./glsl";
import type { Works } from "./shape";

/** What people have built by a path (./shape.ts), for a three.js scene; `light` as `workFragment` wants it. */
export function createSceneWorks(options: {
	uniforms: Record<string, IUniform>;
	light: string;
}) {
	const material = new ShaderMaterial({
		uniforms: options.uniforms,
		vertexShader: workVertex,
		fragmentShader: workFragment(options.light),
		side: DoubleSide,
	});
	return {
		build(works: Works) {
			const geometry = new BufferGeometry();
			const set = (name: string, values: number[], size: number) =>
				geometry.setAttribute(name, new Float32BufferAttribute(values, size));
			set("position", works.position, 3);
			set("normal", works.normal, 3);
			set("aLook", works.look, 4);
			set("aGrain", works.grain, 2);
			geometry.setIndex(works.index);
			geometry.computeBoundingSphere();
			return new Mesh(geometry, material);
		},
		dispose: () => material.dispose(),
	};
}
