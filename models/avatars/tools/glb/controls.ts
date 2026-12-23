import type { GLTF } from "@gltf-transform/core";
import { z } from "zod";
import { parseProfile } from "./profile";

const nodeRef = z.union([z.string().min(1), z.int().nonnegative()]);
const settings = z.looseObject({
	expressionNodes: z.array(nodeRef).optional(),
	inputs: z.array(
		z.looseObject({
			targets: z.array(
				z.looseObject({
					name: z.string().optional(),
					node: nodeRef.optional(),
					morph: z.int().nonnegative().optional(),
					targetName: z.string().optional(),
					negativeMorph: z.int().nonnegative().optional(),
					negativeTargetName: z.string().optional(),
				}),
			),
		}),
	),
});

export const embeddedHash = "0".repeat(64);

function uniqueIndex(values: readonly unknown[], name: string, label: string) {
	const index = values.indexOf(name);
	if (index < 0 || index !== values.lastIndexOf(name))
		throw Error(`${label}「${name}」を一意に特定できません。`);
	return index;
}

export function resolveControls(value: unknown, json: GLTF.IGLTF) {
	const parsed = settings.parse(value);
	const nodes = json.nodes ?? [];
	const names = nodes.map((node) => node.name);
	function nodeIndex(ref: z.infer<typeof nodeRef> | undefined) {
		const index =
			typeof ref === "string" ? uniqueIndex(names, ref, "ノード") : ref;
		if (index === undefined || !nodes[index])
			throw Error("対応表のノードを GLB で特定できません。");
		return index;
	}

	const profile = parseProfile(
		{
			...parsed,
			sha256: embeddedHash,
			expressionNodes: parsed.expressionNodes?.map(nodeIndex),
			inputs: parsed.inputs.map((input) => ({
				...input,
				targets: input.targets.map(({ negativeTargetName, ...target }) => {
					const node = nodeIndex(target.name ?? target.node);
					if ("axis" in target) return { ...target, node };
					const meshIndex = nodes[node]?.mesh;
					const mesh =
						meshIndex === undefined ? undefined : json.meshes?.[meshIndex];
					const names = mesh?.extras?.targetNames;
					const shapeKeys = Array.isArray(names) ? names : [];
					const morph =
						target.targetName === undefined
							? target.morph
							: uniqueIndex(shapeKeys, target.targetName, "シェイプキー");
					const negativeMorph =
						negativeTargetName === undefined
							? target.negativeMorph
							: uniqueIndex(
									shapeKeys,
									negativeTargetName,
									"負方向のシェイプキー",
								);
					const count = mesh?.primitives[0]?.targets?.length ?? 0;
					if (
						morph === undefined ||
						morph >= count ||
						(negativeMorph !== undefined && negativeMorph >= count)
					)
						throw Error("対応表のシェイプキーが GLB にありません。");
					return { ...target, node, morph, negativeMorph };
				}),
			})),
		},
		embeddedHash,
	);
	if (profile.follow !== undefined)
		uniqueIndex(names, profile.follow, "追従ノード");
	for (const motion of profile.motions ?? [])
		uniqueIndex(
			(json.animations ?? []).map((animation) => animation.name),
			motion.clip,
			"モーション",
		);
	const { sha256: _, ...controls } = profile;
	return controls;
}
