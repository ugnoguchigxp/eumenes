import {
	DoubleSide,
	FrontSide,
	MirroredRepeatWrapping,
	ShaderMaterial,
	Vector3,
	type BufferGeometry,
} from "three";
import { creatures } from "../../../parts/creatures/kinds";
import { tryCreature, type Creature } from "../../../parts/creatures/load";
import { createPoses } from "../../../parts/creatures/poses";
import type { Lit } from "../scene-layers";
import { modelledShaders } from "../shaders/modelled";
import { depthOnly } from "../shaders/parts";
import { modelledShapeNames, type ModelledShape } from "./kinds";
import { CORAL_LIGHT, coralMeans, muted, patterned } from "./sizes";

/** What was modelled, read from its files and ready to be drawn as parts (./parts-layer.ts). */

export type Modelled = {
	near: BufferGeometry;
	/** The plainer shape for far off, if it has one. */
	far: BufferGeometry | undefined;
	material: ShaderMaterial;
	shadow: ShaderMaterial;
	dispose(): void;
};
export type ModelledShapes = Partial<Record<ModelledShape, Modelled>>;

/** Reads all of them side by side. A file that is missing or unfit leaves its shape out, and nothing else. */
export async function loadModelled(shared: Lit): Promise<ModelledShapes> {
	const read = await Promise.all(
		modelledShapeNames.map(
			async (shape) =>
				[
					shape,
					await tryCreature(shape, (creature) =>
						prepared(shape, creature, shared),
					),
				] as const,
		),
	);
	return Object.fromEntries(read.filter(([, modelled]) => modelled));
}

function prepared(
	shape: ModelledShape,
	creature: Creature,
	shared: Lit,
): Modelled {
	const { near, far, rig, colours, bumps, thin } = creature;
	const { clips } = creatures[shape];
	// The one motion it has on the spot.
	const motion = clips.includes("idle") ? "idle" : clips[0];
	const poses = rig && motion && createPoses(rig, [motion]);
	const mean = coralMeans[shape];
	const tone = mean?.map((v) => CORAL_LIGHT / v) ?? muted[shape] ?? [1, 1, 1];
	const pattern = patterned[shape];
	if (pattern)
		for (const picture of [colours, bumps])
			// (Laid over it more than once, it runs on without a seam.)
			if (picture) picture.wrapS = picture.wrapT = MirroredRepeatWrapping;
	const options = {
		uniforms: {
			...shared,
			...poses?.uniforms,
			uTurn: { value: poses?.seconds[0] ?? 1 },
			uTone: { value: new Vector3(...tone) },
			uPattern: { value: new Vector3(...(pattern ?? [])) },
			uColours: { value: colours ?? null },
			uBumps: { value: bumps ?? null },
		},
		defines: {
			...(poses && { MOVES: "" }),
			...(colours && { PICTURED: "" }),
			...(bumps && { BUMPS: "" }),
			...(pattern && { PATTERNED: "" }),
		},
		vertexShader: modelledShaders.vertex,
		side: thin ? DoubleSide : FrontSide,
	};
	const material = new ShaderMaterial({
		...options,
		fragmentShader: modelledShaders.fragment,
	});
	const shadow = new ShaderMaterial({ ...options, fragmentShader: depthOnly });
	return {
		near,
		far,
		material,
		shadow,
		dispose() {
			creature.dispose();
			poses?.dispose();
			material.dispose();
			shadow.dispose();
		},
	};
}
