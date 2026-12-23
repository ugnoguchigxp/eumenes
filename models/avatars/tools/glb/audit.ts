import type { Accessor, Document, Primitive } from "@gltf-transform/core";

const hash = (data: Buffer) =>
	new Bun.CryptoHasher("sha256").update(data).digest("hex");

function accessorData(accessor: Accessor | null) {
	let array = accessor?.getArray();
	// Sparse accessors reconstruct omitted values as positive zero.
	if (
		array instanceof Float32Array &&
		array.some((value) => Object.is(value, -0))
	)
		array = array.map((value) => (value === 0 ? 0 : value));
	return accessor && array
		? [
				accessor.getType(),
				accessor.getComponentType(),
				accessor.getNormalized(),
				hash(Buffer.from(array.buffer, array.byteOffset, array.byteLength)),
			]
		: null;
}

// The meshopt triangle codec may rotate the three corners within each triangle.
function indexData(primitive: Primitive) {
	const array = primitive.getIndices()?.getArray();
	if (!array) return null;
	const indices = Uint32Array.from(array);
	if (primitive.getMode() === 4) {
		for (let i = 0; i < indices.length; i += 3) {
			const a = indices[i] ?? 0;
			const b = indices[i + 1] ?? 0;
			const c = indices[i + 2] ?? 0;
			if (b < a && b <= c) indices.set([b, c, a], i);
			else if (c <= a && c < b) indices.set([c, a, b], i);
		}
	}
	return hash(Buffer.from(indices.buffer));
}

export function geometryData(document: Document) {
	const attributes = (
		object: Pick<Primitive, "listSemantics" | "getAttribute">,
	) =>
		object
			.listSemantics()
			.sort()
			.map((semantic) => [
				semantic,
				accessorData(object.getAttribute(semantic)),
			]);
	return document
		.getRoot()
		.listMeshes()
		.map((mesh) => [
			mesh.getName(),
			mesh
				.listPrimitives()
				.map((primitive) => [
					primitive.getMode(),
					indexData(primitive),
					attributes(primitive),
					primitive.listTargets().map(attributes),
				]),
		]);
}

export function motionData(document: Document) {
	const root = document.getRoot();
	const nodes = new Map(root.listNodes().map((node, index) => [node, index]));
	return {
		animations: root.listAnimations().map((clip) => [
			clip.getName(),
			clip.listChannels().map((track) => {
				const sampler = track.getSampler();
				const node = track.getTargetNode();
				return [
					node && nodes.get(node),
					track.getTargetPath(),
					sampler?.getInterpolation(),
					accessorData(sampler?.getInput() ?? null),
					accessorData(sampler?.getOutput() ?? null),
				];
			}),
		]),
		skins: root.listSkins().map((skin) => {
			const skeleton = skin.getSkeleton();
			return [
				skeleton && nodes.get(skeleton),
				skin.listJoints().map((joint) => nodes.get(joint)),
				accessorData(skin.getInverseBindMatrices()),
			];
		}),
	};
}

export function imageData(document: Document) {
	return document
		.getRoot()
		.listTextures()
		.map((texture) => {
			const image = texture.getImage();
			return (
				image && [texture.getMimeType(), hash(Buffer.from(image))].join(":")
			);
		})
		.sort();
}

export function geometryBounds(primitives: Primitive[]) {
	return primitives.map((primitive) => {
		const position = primitive.getAttribute("POSITION");
		const values = position?.getArray();
		if (!(values instanceof Float32Array) || !position?.getCount())
			throw Error("形状には32ビット浮動小数点の POSITION が必要です。");
		const indices = primitive.getIndices()?.getArray();
		const count = indices?.length ?? position.getCount();
		const low = [Infinity, Infinity, Infinity],
			high = [-Infinity, -Infinity, -Infinity];
		for (let i = 0; i < count; i++) {
			const offset = 3 * (indices?.[i] ?? i);
			for (let axis = 0; axis < 3; axis++) {
				const value = values[offset + axis] ?? NaN;
				low[axis] = Math.min(low[axis] ?? Infinity, value);
				high[axis] = Math.max(high[axis] ?? -Infinity, value);
			}
		}
		const bounds = [...low, ...high];
		if (!bounds.every(Number.isFinite))
			throw Error("GLB の位置または頂点番号が不正です。");
		return { mode: primitive.getMode(), count, bounds };
	});
}
