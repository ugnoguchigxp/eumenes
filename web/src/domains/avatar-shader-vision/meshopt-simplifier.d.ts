/** three.js ships this copy without types: what of it is used here. */
declare module "three/examples/jsm/libs/meshopt_simplifier.module.js" {
	export const MeshoptSimplifier: {
		ready: Promise<void>;
		/** The indices left, and how far the shape has moved. */
		simplify(
			indices: Uint32Array<ArrayBuffer>,
			positions: Float32Array,
			stride: number,
			targetIndexCount: number,
			targetError: number,
			flags?: "Prune"[],
		): [Uint32Array<ArrayBuffer>, number];
	};
}
