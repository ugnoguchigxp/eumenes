import {
	BufferGeometry,
	DynamicDrawUsage,
	InstancedBufferAttribute,
	InstancedMesh,
	type Scene,
	type ShaderMaterial,
} from "three";
import { shapeNames, type Part, type ShapeName } from "../parts";
import { creatures } from "../../../parts/creatures/kinds";
import {
	castsShadow,
	FAR,
	farShape,
	growthShapeNames,
	isModelled,
	type ModelledShape,
	plainUnder,
} from "./kinds";
import type { Modelled, ModelledShapes } from "./modelled";
import { modelledBoxes } from "./sizes";

/**
 * The parts of the sight and of the tiles round the eye, drawn as one instanced mesh a shape, and a
 * second for its glass, or for its far shape where it was modelled with one. The meshes stay: each
 * set of parts is packed once into numbers, and only those are copied over when the sets change or
 * the eye has gone on far enough for what is near to be far.
 * Near, a part has its own shape and throws what shadows it may; far off, a plainer shape stands
 * for it, or none.
 */

/** The narrowest growth that throws a shadow, in metres. */
const SHADE = 0.7;
/** Room a mesh is made with, and how much more than is needed when it has to grow. */
const ROOM = 1024;
const SPARE = 1.5;

/** Where each instance attribute lies in a packed part, and its width. */
const MATRIX = 0;
const COLOUR = 16;
const GLOW = 19;
const EMIT = 23;
const SWAY = 26;
const FLOATS = 30;

/** Whether a part throws a shadow: never, only while it is near, or always. */
const Shade = { never: 0, near: 1, always: 2 } as const;

/** One set of parts ready to be copied into the meshes. */
export type PartChunk = {
	count: number;
	data: Float32Array;
	/** For each part: its mesh near, its mesh far (-1: not drawn there), and its `Shade`. */
	kinds: Int16Array;
	/** For each part: where it is, and how far it reaches from there. */
	spheres: Float32Array;
};

const growth = new Set<ShapeName>(growthShapeNames);
const meshOf = (shape: ShapeName, second: boolean) =>
	shapeNames.indexOf(shape) * 2 + (second ? 1 : 0);

/** The mesh a part is drawn in near by, and the one far off (-1: none). */
export function meshesOf({ shape, glass }: Part, size: number, keeps: boolean) {
	const stand = keeps ? undefined : farShape[shape];
	if (!isModelled(shape)) {
		const near = meshOf(shape, glass);
		if (stand === null) return [near, -1] as const;
		return [near, stand ? meshOf(stand, glass) : near] as const;
	}
	const far = meshOf(shape, creatures[shape].far > 0 && !keeps);
	const near = size < (plainUnder[shape] ?? 0) ? far : meshOf(shape, false);
	return [near, stand === null ? -1 : far] as const;
}

/**
 * Packs `parts`. What a sight is built of (`sight`) keeps its shape at any distance and always
 * throws its shadow; only the growth on it is treated as growth is.
 */
export function packParts(parts: readonly Part[], sight: boolean): PartChunk {
	const count = parts.length;
	const data = new Float32Array(count * FLOATS);
	const kinds = new Int16Array(count * 3);
	const spheres = new Float32Array(count * 4);
	parts.forEach((part, i) => {
		const at = i * FLOATS;
		const m = part.matrix;
		data.set(m, at + MATRIX);
		// (The files hold their shapes in true proportions, not filling the box.)
		if (isModelled(part.shape))
			modelledBoxes[part.shape].forEach((span, axis) => {
				for (let k = axis * 4; k < axis * 4 + 3; k++)
					data[at + MATRIX + k]! /= span;
			});
		data.set(part.colour, at + COLOUR);
		data.set([part.glow, part.pattern, part.pulse, part.wear], at + GLOW);
		data.set(part.emit, at + EMIT);
		data.set([part.sway, part.swayTop, part.crust, part.skin], at + SWAY);
		const size = Math.max(
			Math.hypot(m[0]!, m[1]!, m[2]!),
			Math.hypot(m[4]!, m[5]!, m[6]!),
			Math.hypot(m[8]!, m[9]!, m[10]!),
		);
		const structural = sight && !growth.has(part.shape);
		const [near, far] = meshesOf(part, size, structural);
		kinds[i * 3] = near;
		kinds[i * 3 + 1] = far;
		kinds[i * 3 + 2] = part.glass
			? Shade.never
			: structural
				? Shade.always
				: castsShadow.has(part.shape) && size >= SHADE
					? Shade.near
					: Shade.never;
		spheres.set([m[12]!, m[13]!, m[14]!, size / 2], i * 4);
	});
	return { count, data, kinds, spheres };
}

/** The instance attributes beside the matrices and colours, by name: where each lies in a packed part. What was modelled has none. */
type Extras = readonly (readonly [name: string, from: number, width: number])[];
const extras: Extras = [
	["aGlow", GLOW, 4],
	["aEmit", EMIT, 3],
	["aSway", SWAY, 4],
];

type Mesh = {
	mesh: InstancedMesh;
	shadow: InstancedMesh | undefined;
	extras: Extras;
	room: number;
};

/** The same corners in a geometry of its own, which the instances' numbers can join. */
function sharing(from: BufferGeometry) {
	const geometry = new BufferGeometry();
	geometry.setIndex(from.getIndex());
	for (const [name, attribute] of Object.entries(from.attributes))
		geometry.setAttribute(name, attribute);
	return geometry;
}

export function createPartLayer(
	scene: Scene,
	casters: Scene,
	shapes: Record<Exclude<ShapeName, ModelledShape>, BufferGeometry>,
	materials: Record<"solid" | "glass" | "shadow", ShaderMaterial>,
) {
	const meshes: (Mesh | undefined)[] = [];
	/** What was modelled, once it has been read. */
	let modelled: ModelledShapes = {};
	const kindsCount = shapeNames.length * 2;
	/** Of each mesh, how many parts throw shadows and how many do not; then where the next goes. */
	const casting = new Int32Array(kindsCount);
	const rest = new Int32Array(kindsCount);
	/** For each part shown: its mesh times two, plus one if it throws a shadow; -1: left out. */
	let chosen = new Int32Array(4096);
	let visible = true;
	let remade = 0;

	const attribute = (room: number, width: number) =>
		new InstancedBufferAttribute(
			new Float32Array(room * width),
			width,
		).setUsage(DynamicDrawUsage);

	function drop({ mesh, shadow }: Mesh) {
		scene.remove(mesh);
		shadow?.removeFromParent();
		mesh.geometry.dispose();
		mesh.dispose();
		shadow?.dispose();
	}

	function make(kind: number, room: number): Mesh {
		const shape = shapeNames[kind >> 1]!;
		const second = kind % 2 === 1;
		return isModelled(shape)
			? makeModelled(modelled[shape]!, second, room)
			: makeBuilt(shapes[shape], second, room);
	}

	function makeModelled(from: Modelled, far: boolean, room: number): Mesh {
		const geometry = sharing(far ? from.far! : from.near);
		const mesh = placed(new InstancedMesh(geometry, from.material, room));
		scene.add(mesh);
		return { mesh, shadow: shadowOf(mesh, from.shadow), extras: [], room };
	}

	function makeBuilt(from: BufferGeometry, glass: boolean, room: number): Mesh {
		const geometry = from.clone();
		for (const [name, , width] of extras)
			geometry.setAttribute(name, attribute(room, width));
		const mesh = placed(
			new InstancedMesh(
				geometry,
				glass ? materials.glass : materials.solid,
				room,
			),
		);
		if (glass) mesh.renderOrder = 2;
		scene.add(mesh);
		const shadow = glass ? undefined : shadowOf(mesh, materials.shadow);
		return { mesh, shadow, extras, room };
	}

	function placed(mesh: InstancedMesh) {
		mesh.instanceMatrix.setUsage(DynamicDrawUsage);
		mesh.instanceColor = attribute(mesh.count, 3);
		mesh.frustumCulled = false;
		return mesh;
	}

	/** The same instances, of which only the first ones: those that throw shadows. */
	function shadowOf(mesh: InstancedMesh, material: ShaderMaterial) {
		const shadow = new InstancedMesh(mesh.geometry, material, mesh.count);
		shadow.instanceMatrix = mesh.instanceMatrix;
		shadow.instanceColor = mesh.instanceColor;
		shadow.frustumCulled = false;
		casters.add(shadow);
		return shadow;
	}

	function show() {
		for (const made of meshes) {
			if (!made) continue;
			made.mesh.visible = visible && made.mesh.count > 0;
			if (made.shadow) made.shadow.visible = visible && made.shadow.count > 0;
		}
	}

	/** Has a mesh from the start, empty: its program is then made before the first picture, not when the first of its kind comes by. */
	function ready(kind: number) {
		const made = make(kind, ROOM);
		made.mesh.count = 0;
		if (made.shadow) made.shadow.count = 0;
		meshes[kind] = made;
	}
	for (const glass of [false, true]) ready(meshOf("dome", glass));
	show();

	/** Whether a mesh's shape could not be read: nothing is drawn of it. */
	const lost = (kind: number) => {
		const shape = shapeNames[kind >> 1]!;
		return isModelled(shape) && !modelled[shape];
	};
	let missing = Array.from({ length: kindsCount }, (_, kind) => lost(kind));

	/** Decides how each part is shown from `eye`, and counts them by mesh. */
	function choose(
		chunks: readonly PartChunk[],
		eye: { x: number; y: number; z: number },
	) {
		const total = chunks.reduce((sum, chunk) => sum + chunk.count, 0);
		if (total > chosen.length) chosen = new Int32Array(total * 2);
		casting.fill(0);
		rest.fill(0);
		let n = 0;
		for (const { count, kinds, spheres } of chunks)
			for (let i = 0; i < count; i++, n++) {
				const x = spheres[i * 4]! - eye.x;
				const y = spheres[i * 4 + 1]! - eye.y;
				const z = spheres[i * 4 + 2]! - eye.z;
				const reach = FAR + spheres[i * 4 + 3]!;
				const near = x * x + y * y + z * z <= reach * reach;
				const kind = kinds[i * 3 + (near ? 0 : 1)]!;
				const shade = kinds[i * 3 + 2]!;
				if (kind < 0 || missing[kind]) {
					chosen[n] = -1;
					continue;
				}
				const casts = shade === Shade.always || (shade === Shade.near && near);
				(casts ? casting : rest)[kind]!++;
				chosen[n] = kind * 2 + (casts ? 1 : 0);
			}
	}

	function copy(
		from: Float32Array,
		at: number,
		to: Float32Array,
		slot: number,
		width: number,
	) {
		const start = slot * width;
		for (let k = 0; k < width; k++) to[start + k] = from[at + k]!;
	}

	/** Writes what was chosen into the meshes, those that throw shadows first in each. */
	function write(chunks: readonly PartChunk[]) {
		// The next free place of those that throw shadows, and of the others after them.
		const next = new Int32Array(kindsCount);
		const after = casting.slice();
		let n = 0;
		for (const { count, data } of chunks)
			for (let i = 0; i < count; i++, n++) {
				const code = chosen[n]!;
				if (code < 0) continue;
				const kind = code >> 1;
				const slot = code & 1 ? next[kind]!++ : after[kind]!++;
				const { mesh, extras: own } = meshes[kind]!;
				const at = i * FLOATS;
				const matrices = mesh.instanceMatrix.array as Float32Array;
				copy(data, at + MATRIX, matrices, slot, 16);
				copy(
					data,
					at + COLOUR,
					mesh.instanceColor!.array as Float32Array,
					slot,
					3,
				);
				for (const [name, offset, width] of own)
					copy(
						data,
						at + offset,
						mesh.geometry.getAttribute(name).array as Float32Array,
						slot,
						width,
					);
			}
	}

	/** Sends to the card only what is in use. */
	function send(buffer: InstancedBufferAttribute, instances: number) {
		buffer.clearUpdateRanges();
		if (!instances) return;
		buffer.addUpdateRange(0, instances * buffer.itemSize);
		buffer.needsUpdate = true;
	}

	return {
		/** Takes in what was modelled, once it has been read. */
		add(read: ModelledShapes) {
			modelled = read;
			missing = missing.map((_, kind) => lost(kind));
			for (const shape of shapeNames) {
				const from = isModelled(shape) && modelled[shape];
				if (!from) continue;
				ready(meshOf(shape, false));
				if (from.far) ready(meshOf(shape, true));
			}
			show();
		},
		/** Fills the meshes with the parts of `chunks` as they are seen from `eye`. */
		fill(
			chunks: readonly PartChunk[],
			eye: { x: number; y: number; z: number },
		) {
			choose(chunks, eye);
			for (let kind = 0; kind < kindsCount; kind++) {
				const need = casting[kind]! + rest[kind]!;
				let made = meshes[kind];
				if (need > (made?.room ?? 0)) {
					if (made) {
						drop(made);
						remade++;
					}
					made = meshes[kind] = make(
						kind,
						Math.max(ROOM, Math.ceil(need * SPARE)),
					);
				}
				if (!made) continue;
				made.mesh.count = need;
				if (made.shadow) made.shadow.count = casting[kind]!;
			}
			write(chunks);
			for (const made of meshes) {
				if (!made) continue;
				const { mesh, extras: own } = made;
				send(mesh.instanceMatrix, mesh.count);
				send(mesh.instanceColor!, mesh.count);
				for (const [name] of own)
					send(
						mesh.geometry.getAttribute(name) as InstancedBufferAttribute,
						mesh.count,
					);
			}
			show();
		},
		set visible(on: boolean) {
			if (on === visible) return;
			visible = on;
			show();
		},
		/** Parts drawn, those of them in the shadows' maps, their triangles, and meshes made anew. */
		get counts() {
			let parts = 0;
			let shades = 0;
			let triangles = 0;
			for (const made of meshes) {
				if (!made) continue;
				const { geometry, count } = made.mesh;
				const faces =
					(geometry.index?.count ?? geometry.getAttribute("position").count) /
					3;
				parts += count;
				shades += made.shadow?.count ?? 0;
				triangles += faces * count;
			}
			return { parts, shades, triangles, remade };
		},
		dispose() {
			for (const made of meshes) if (made) drop(made);
			meshes.length = 0;
			for (const each of Object.values(modelled)) each.dispose();
		},
	};
}
