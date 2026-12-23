import {
	BufferGeometry,
	DoubleSide,
	Float32BufferAttribute,
	Mesh,
	ShaderMaterial,
	type IUniform,
} from "three";
import { streamFragment, streamVertex } from "./glsl";
import type { Stream } from "./shape";

/** Brooks and waterfalls (./shape.ts) for a three.js scene; `light` as `streamFragment` wants it. */
export function createSceneStreams(options: {
	uniforms: Record<string, IUniform>;
	light: string;
}) {
	const material = new ShaderMaterial({
		uniforms: options.uniforms,
		vertexShader: streamVertex,
		fragmentShader: streamFragment(options.light),
		transparent: true,
		depthWrite: false,
		side: DoubleSide,
	});
	return {
		build(stream: Stream) {
			const geometry = new BufferGeometry();
			const set = (name: string, values: number[], size: number) =>
				geometry.setAttribute(name, new Float32BufferAttribute(values, size));
			set("position", stream.position, 3);
			set("aFlow", stream.flow, 4);
			set("aFoam", stream.foam, 1);
			geometry.setIndex(stream.index);
			geometry.computeBoundingSphere();
			const mesh = new Mesh(geometry, material);
			// Over the ground and the sea, under what drifts in the air.
			mesh.renderOrder = 20;
			return mesh;
		},
		dispose: () => material.dispose(),
	};
}
