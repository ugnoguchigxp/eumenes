import * as T from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { z } from "zod";

const pair = z.tuple([z.number(), z.number()]).refine(([a, b]) => a !== b);
const node = { node: z.int().nonnegative(), name: z.string().optional() };
const profile = z.object({
	version: z.literal(1),
	sha256: z.string().regex(/^[a-f0-9]{64}$/i),
	focus: z.tuple([z.number(), z.number(), z.number()]).optional(),
	portraitHeight: z.number().positive().optional(),
	follow: z.string().min(1).optional(),
	expressionNodes: z.array(z.int().nonnegative()).min(1).optional(),
	motions: z
		.array(
			z.object({
				key: z.string().min(1),
				label: z.string().min(1),
				group: z.enum(["emotion", "motion"]),
				clip: z.string().min(1),
			}),
		)
		.optional(),
	inputs: z
		.array(
			z.object({
				id: z.string().trim().min(1),
				label: z.string().trim().min(1),
				range: pair.refine(
					([min, max]) => min < max && Number.isFinite(max - min),
				),
				default: z.number(),
				dropMm: z.number().positive().optional(),
				targets: z
					.array(
						z.union([
							z.strictObject({
								...node,
								axis: z.enum(["X", "Y", "Z"]),
								degrees: pair,
							}),
							z.strictObject({
								...node,
								morph: z.int().nonnegative(),
								negativeMorph: z.int().nonnegative().optional(),
								targetName: z.string().optional(),
								weights: pair.optional(),
							}),
						]),
					)
					.min(1),
			}),
		)
		.min(1),
});
export type Profile = z.infer<typeof profile>;
export type Axis = "x" | "y" | "z";
export type Range = [number, number];

export async function fingerprint(bytes: ArrayBuffer) {
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");
}

export function parseProfile(data: unknown, hash: string) {
	const parsed = profile.safeParse(data);
	if (!parsed.success)
		throw Error(
			"対応表の形式を確認してください。version 1 の JSON が必要です。",
		);
	const { sha256, inputs } = parsed.data;
	if (sha256.toLowerCase() !== hash)
		throw Error(
			"対応表と GLB が一致しません。同じファイル用の対応表を選んでください。",
		);
	const ids = new Set<string>();
	const targets = new Set<string>();
	for (const input of inputs) {
		if (
			ids.has(input.id) ||
			input.default < input.range[0] ||
			input.default > input.range[1]
		)
			throw Error("対応表の入力 ID または初期値を確認してください。");
		ids.add(input.id);
		for (const t of input.targets) {
			const members = "axis" in t ? [t.axis] : [t.morph, t.negativeMorph];
			for (const member of members) {
				if (member === undefined) continue;
				const key = `${t.node}/${member}`;
				if (targets.has(key)) throw Error("対応表で同じ対象が重複しています。");
				targets.add(key);
			}
		}
	}
	return parsed.data;
}

export type Control = {
	id: string;
	label: string;
	range: Range;
	default: number;
	read: () => number;
	write: (value: number) => void;
	measure?: (value: number) => string;
};
type Binding = Pick<Control, "read" | "write" | "range">;
const unit: Range = [0, 1];

function morph(
	mesh: T.Mesh,
	index: number,
	range: Range,
	negative?: number,
): Binding {
	const values = mesh.morphTargetInfluences;
	if (
		!values ||
		values[index] === undefined ||
		(negative !== undefined && values[negative] === undefined)
	)
		throw Error("指定されたシェイプキーが見つかりません。");
	return {
		range,
		read: () =>
			(values[index] ?? 0) -
			(negative === undefined ? 0 : (values[negative] ?? 0)),
		write: (v) => {
			values[index] = negative === undefined ? v : Math.max(0, v);
			if (negative !== undefined) values[negative] = Math.max(0, -v);
		},
	};
}

function rotation(
	node: T.Object3D,
	rest: T.Quaternion,
	axis: Axis,
	range: Range,
): Binding {
	// Work in the original local basis, preserving the other two animated axes.
	const angles = () =>
		new T.Euler().setFromQuaternion(
			rest.clone().invert().multiply(node.quaternion),
		);
	return {
		range,
		read: () => T.MathUtils.radToDeg(angles()[axis]),
		write: (v) => {
			const euler = angles();
			euler[axis] = T.MathUtils.degToRad(v);
			node.quaternion
				.copy(rest)
				.multiply(new T.Quaternion().setFromEuler(euler));
		},
	};
}

export function controlRig({ scene, parser }: GLTF) {
	const nodes = new Map<number, T.Object3D>();
	const rest = new Map<T.Object3D, T.Quaternion>();
	const raw: Control[] = [];
	scene.traverse((o) => {
		const index = parser.associations.get(o)?.nodes;
		if (index !== undefined) {
			nodes.set(index, o);
			rest.set(o, o.quaternion.clone());
		}
		if (!(o instanceof T.Mesh)) return;
		for (const [key, i] of Object.entries(o.morphTargetDictionary ?? {})) {
			const target = morph(o, i, unit);
			raw.push({
				...target,
				id: `${raw.length + 1} · ${key}`,
				label: [o.name, key].filter(Boolean).join(" / "),
				default: target.read(),
			});
		}
	});

	function mapped(input: Profile["inputs"][number]): Control {
		const bindings: Binding[] = [];
		const degrees: Range = [0, 0];
		for (const t of input.targets) {
			const node = nodes.get(t.node);
			const basis = node && rest.get(node);
			if (
				!node ||
				!basis ||
				(t.name !== undefined && parser.json.nodes[t.node]?.name !== t.name)
			)
				throw Error(`「${input.label}」のノードが一致しません。`);
			if ("axis" in t) {
				bindings.push(
					rotation(node, basis, t.axis.toLowerCase() as Axis, t.degrees),
				);
				degrees[0] += t.degrees[0];
				degrees[1] += t.degrees[1];
				continue;
			}
			// A glTF node with several primitives is loaded as a group of meshes.
			const meshes =
				node instanceof T.Mesh
					? [node]
					: node.children.filter(
							(o) =>
								o instanceof T.Mesh &&
								parser.associations.get(o)?.nodes === undefined,
						);
			if (!meshes.length)
				throw Error(`「${input.label}」に対応するメッシュがありません。`);
			for (const mesh of meshes) {
				if (
					!(mesh instanceof T.Mesh) ||
					(t.targetName !== undefined &&
						mesh.morphTargetDictionary?.[t.targetName] !== t.morph)
				)
					throw Error(`「${input.label}」のシェイプキーが一致しません。`);
				bindings.push(morph(mesh, t.morph, t.weights ?? unit, t.negativeMorph));
			}
		}
		const first = bindings[0];
		if (!first) throw Error("操作対象がありません。");
		const { id, label, range, dropMm } = input;
		const ratio = (v: number) =>
			T.MathUtils.inverseLerp(...range, T.MathUtils.clamp(v, ...range));
		return {
			id,
			label,
			range,
			default: input.default,
			read: () =>
				T.MathUtils.lerp(
					...range,
					T.MathUtils.inverseLerp(...first.range, first.read()),
				),
			write: (v) => {
				for (const binding of bindings)
					binding.write(T.MathUtils.lerp(...binding.range, ratio(v)));
			},
			measure:
				dropMm !== undefined
					? (v) =>
							`${(dropMm * T.MathUtils.lerp(...first.range, ratio(v))).toFixed(3)} mm`
					: input.targets.every((t) => "axis" in t)
						? (v) => `${T.MathUtils.lerp(...degrees, ratio(v)).toFixed(2)}°`
						: undefined,
		};
	}
	return { raw, map: (profile: Profile) => profile.inputs.map(mapped) };
}
