import {
	AnimationMixer,
	ClampToEdgeWrapping,
	DataTexture,
	DataUtils,
	HalfFloatType,
	LinearFilter,
	Matrix4,
	RGBAFormat,
	Vector4,
	type Bone,
} from "three";
import type { ClipName } from "./kinds";
import type { Rig } from "./load";

/**
 * A creature's motions written into a small picture, so that one draw shows many of a kind, each at
 * its own moment (./glsl.ts reads it). A block of rows is one motion of one build: `STEPS` moments
 * of it and the first again, that it comes round. Three picture elements across are one bone's
 * matrix, its upper three rows; it takes a corner as the file packs it to its place in the pose.
 */
export const STEPS = 32;
export const ROWS = STEPS + 1;

/** How one animal is built otherwise than the next: the girth of its body, how long the limb that a named bone begins is, how large all that hangs on one is. */
export type Build = {
	girth?: number;
	long?: Readonly<Record<string, number>>;
	all?: Readonly<Record<string, number>>;
};

/** The numbers of the picture: motions in the order of `clips`, and in each the builds. */
export function bakePoses(
	{ root, skeleton, clips }: Rig,
	motions: readonly ClipName[],
	builds: readonly Build[] = [{}],
) {
	const { bones } = skeleton;
	const width = bones.length * 3;
	const height = ROWS * motions.length * builds.length;
	const data = new Uint16Array(width * height * 4);
	const mixer = new AnimationMixer(root);
	const m = new Matrix4();
	const wide = new Matrix4();
	const stretch = new Matrix4();
	/** The way from a bone to the next of its chain, or none. */
	const ahead = (bone: Bone) => bone.children[0]?.position.clone().normalize();
	const named = (name: string) => {
		const bone = bones.find((each) => each.name === name);
		if (!bone) throw new Error(`creature_bone: ${name}`);
		return bone;
	};
	const auto = bones.map((bone) => bone.matrixAutoUpdate);
	for (const bone of bones) bone.matrixAutoUpdate = false;
	const rest = bones.map((bone) => ({
		position: bone.position.clone(),
		quaternion: bone.quaternion.clone(),
		scale: bone.scale.clone(),
	}));
	let row = 0;
	for (const motion of motions) {
		const clip = clips[motion];
		if (!clip) throw new Error(`creature_motion: ${motion}`);
		// (What one motion moves and the next does not goes back to rest.)
		bones.forEach((bone, i) => {
			bone.position.copy(rest[i]!.position);
			bone.quaternion.copy(rest[i]!.quaternion);
			bone.scale.copy(rest[i]!.scale);
		});
		const action = mixer.clipAction(clip).play();
		for (const { girth = 1, long = {}, all = {} } of builds) {
			wide.makeScale(1, girth, girth);
			const longer = Object.entries(long).map(([name, by]) => {
				const bone = named(name);
				const d = ahead(bone);
				if (!d) throw new Error(`creature_bone: ${name} ends its chain`);
				return { bone, d, by: by - 1 };
			});
			const larger = Object.entries(all).map(([name, by]) => ({
				bone: named(name),
				by,
			}));
			for (let step = 0; step < STEPS; step++, row++) {
				mixer.setTime((clip.duration * step) / STEPS);
				for (const bone of bones) bone.updateMatrix();
				for (const { bone, d, by } of longer)
					bone.matrix.multiply(
						stretch.set(
							...([
								1 + by * d.x * d.x,
								by * d.x * d.y,
								by * d.x * d.z,
								0,
								by * d.y * d.x,
								1 + by * d.y * d.y,
								by * d.y * d.z,
								0,
								by * d.z * d.x,
								by * d.z * d.y,
								1 + by * d.z * d.z,
								0,
								0,
								0,
								0,
								1,
							] as const),
						),
					);
				for (const { bone, by } of larger)
					bone.matrix.multiply(stretch.makeScale(by, by, by));
				root.updateMatrixWorld(true);
				bones.forEach((bone, i) => {
					m.multiplyMatrices(bone.matrixWorld, skeleton.boneInverses[i]!);
					const e = m.premultiply(wide).elements;
					const at = (row * width + i * 3) * 4;
					for (let r = 0; r < 3; r++)
						for (let c = 0; c < 4; c++)
							data[at + r * 4 + c] = DataUtils.toHalfFloat(e[c * 4 + r]!);
				});
			}
			const first = (row - STEPS) * width * 4;
			data.copyWithin(row * width * 4, first, first + width * 4);
			row++;
		}
		action.stop();
	}
	mixer.uncacheRoot(root);
	bones.forEach((bone, i) => {
		bone.matrixAutoUpdate = auto[i]!;
	});
	return { data, width, height };
}

/** The same as a picture on the graphics card, with what the shader needs to read it. */
export function createPoses(
	rig: Rig,
	motions: readonly ClipName[],
	builds: readonly Build[] = [{}],
) {
	const { data, width, height } = bakePoses(rig, motions, builds);
	const texture = new DataTexture(
		data,
		width,
		height,
		RGBAFormat,
		HalfFloatType,
	);
	texture.magFilter = texture.minFilter = LinearFilter;
	texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
	texture.needsUpdate = true;
	return {
		/** To be put among a material's uniforms (./glsl.ts). */
		uniforms: {
			uPoses: { value: texture },
			uPoseGrid: {
				value: new Vector4(1 / width, 1 / height, builds.length, ROWS),
			},
		},
		/** How long each motion takes, seconds. */
		seconds: motions.map((motion) => rig.clips[motion]!.duration),
		dispose: () => texture.dispose(),
	};
}
