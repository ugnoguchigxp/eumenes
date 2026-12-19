import { AnimationAction, Mesh, Scene } from "three";

/** Observe the weights and mouth actually sent to Three.js, only in the browser fixture. */
export function observeAvatar() {
	const weights: Record<string, number> = {};
	let mouthOpen: number | undefined;
	let head = 0;
	let matrix: number[] = [];
	const weight = AnimationAction.prototype.setEffectiveWeight;
	AnimationAction.prototype.setEffectiveWeight = function (value) {
		weights[this.getClip().name] = value;
		return weight.call(this, value);
	};
	const before = Scene.prototype.onBeforeRender;
	Scene.prototype.onBeforeRender = function (...args) {
		const camera = args[2];
		matrix = camera.projectionMatrix
			.clone()
			.multiply(camera.matrixWorldInverse)
			.toArray();
		this.traverse((node) => {
			if (node.name === "Head_JNT") head = node.rotation.x;
			if (!(node instanceof Mesh)) return;
			const dict = node.morphTargetDictionary;
			const index = dict?.Talk ?? dict?.ParamMouthOpenY;
			if (index !== undefined) mouthOpen = node.morphTargetInfluences?.[index];
		});
		before.apply(this, args);
	};
	return () => ({ mouthOpen, head, weights, matrix });
}
