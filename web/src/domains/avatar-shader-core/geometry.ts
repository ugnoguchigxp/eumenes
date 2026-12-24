import {
	Float32BufferAttribute,
	Vector3,
	type BufferAttribute,
	type BufferGeometry,
	type InterleavedBufferAttribute,
} from "three";

type VertexAttribute = BufferAttribute | InterleavedBufferAttribute;

/**
 * Averages the normals of coincident vertices (within 0.1 mm), so a layer pushed
 * out along them stays closed across hard edges and UV seams.
 */
export function smoothVertexNormals(
	position: VertexAttribute,
	normal: VertexAttribute,
): Float32BufferAttribute {
	const count = position.count;
	const leader = new Int32Array(count);
	const firstByKey = new Map<string, number>();
	const sum = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) {
		const key = `${Math.round(position.getX(i) * 1e4)},${Math.round(position.getY(i) * 1e4)},${Math.round(position.getZ(i) * 1e4)}`;
		let first = firstByKey.get(key);
		if (first === undefined) {
			first = i;
			firstByKey.set(key, i);
		}
		leader[i] = first;
		sum[first * 3] = (sum[first * 3] ?? 0) + normal.getX(i);
		sum[first * 3 + 1] = (sum[first * 3 + 1] ?? 0) + normal.getY(i);
		sum[first * 3 + 2] = (sum[first * 3 + 2] ?? 0) + normal.getZ(i);
	}
	const out = new Float32Array(count * 3);
	const n = new Vector3();
	for (let i = 0; i < count; i++) {
		const first = leader[i] ?? i;
		n.set(
			sum[first * 3] ?? 0,
			sum[first * 3 + 1] ?? 0,
			sum[first * 3 + 2] ?? 0,
		);
		if (n.lengthSq() > 1e-12) n.normalize();
		else n.set(normal.getX(i), normal.getY(i), normal.getZ(i));
		out[i * 3] = n.x;
		out[i * 3 + 1] = n.y;
		out[i * 3 + 2] = n.z;
	}
	return new Float32BufferAttribute(out, 3);
}

/**
 * Gives back a layer's geometry that is made of another's attributes and some of its `own`. Only those
 * are taken off the graphics card: the rest is the mesh's it lies on, and of whoever else is drawn
 * with it, as the maid at the helm and the one who speaks are.
 */
export function disposeLayerGeometry(
	geometry: BufferGeometry,
	...own: string[]
) {
	geometry.attributes = Object.fromEntries(
		Object.entries(geometry.attributes).filter(([name]) => own.includes(name)),
	);
	geometry.index = null;
	geometry.dispose();
}
