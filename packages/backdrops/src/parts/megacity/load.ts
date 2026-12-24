import {
	BufferGeometry,
	Euler,
	Float32BufferAttribute,
	Matrix4,
	Mesh,
	Quaternion,
	Vector3,
	type BufferAttribute,
} from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { PropName } from "./kinds";
import { drawnOnto } from "./morph";

const files: Record<PropName, URL> = {
	cooler: new URL("./assets/cooler.glb?no-inline", import.meta.url),
	pod: new URL("./assets/pod.glb?no-inline", import.meta.url),
	lamp: new URL("./assets/lamp.glb?no-inline", import.meta.url),
	vending: new URL("./assets/vending.glb?no-inline", import.meta.url),
	stall: new URL("./assets/stall.glb?no-inline", import.meta.url),
	bin: new URL("./assets/bin.glb?no-inline", import.meta.url),
	pipes: new URL("./assets/pipes.glb?no-inline", import.meta.url),
	cables: new URL("./assets/cables.glb?no-inline", import.meta.url),
	stool: new URL("./assets/stool.glb?no-inline", import.meta.url),
	table: new URL("./assets/table.glb?no-inline", import.meta.url),
	crate: new URL("./assets/crate.glb?no-inline", import.meta.url),
	produce: new URL("./assets/produce.glb?no-inline", import.meta.url),
	bollard: new URL("./assets/bollard.glb?no-inline", import.meta.url),
	cabinet: new URL("./assets/cabinet.glb?no-inline", import.meta.url),
	rail: new URL("./assets/rail.glb?no-inline", import.meta.url),
	planter: new URL("./assets/planter.glb?no-inline", import.meta.url),
	potted: new URL("./assets/potted.glb?no-inline", import.meta.url),
	cargo: new URL("./assets/cargo.glb?no-inline", import.meta.url),
	door: new URL("./assets/door.glb?no-inline", import.meta.url),
	sconce: new URL("./assets/sconce.glb?no-inline", import.meta.url),
	meter: new URL("./assets/meter.glb?no-inline", import.meta.url),
};

/** What a face is made of (scripts/megacity/kit.py, `Stuff`), as ./prop-glsl.ts tells them apart. */
export const Stuff = {
	paint: 0,
	metal: 1,
	steel: 2,
	/** Its grain level, or upright. */
	wood: 3,
	woodUp: 4,
	cloth: 5,
	plastic: 6,
	rubber: 7,
	glass: 8,
	leaf: 9,
	/** Its colour's red and green are a place on the sheet of pictures (./prop-art.ts). */
	picture: 10,
	stone: 11,
} as const;

/** Near by, plainer some way off, and plain from afar. */
export const distances = ["near", "mid", "far"] as const;
export type Distance = (typeof distances)[number];
/**
 * One thing as it is drawn at each distance. Besides `position` (metres) and `normal`, each corner
 * has `aPaint` (its colour as it is to be seen, and how much of the paint it is given shows there)
 * and `aLook` (its `Stuff` and, after the point, how much it shines by itself; how open it lies to
 * light; how much of the thing's own lamps falls on it; how cool those are). And each knows the same
 * of its place on the next plainer shape (./morph.ts).
 */
export type PropShape = Record<Distance, BufferGeometry>;
export type PropShapes<N extends string = PropName> = Record<N, PropShape>;

const seen = (linear: number) =>
	linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;

/** Lists of numbers that grow into one shape. */
function gathered() {
	const [position, normal, paint, look, index] = [
		[] as number[],
		[] as number[],
		[] as number[],
		[] as number[],
		[] as number[],
	];
	const at = new Vector3();
	return {
		/**
		 * Puts the triangles `corners` of `mesh` down, moved by `to`; how open it is there, and how much of
		 * the thing's lamps it gets.
		 */
		add(
			mesh: Mesh,
			corners: ArrayLike<number>,
			to?: Matrix4,
			open = 1,
			lit = 1,
		) {
			const from = mesh.geometry;
			const need = (name: string, size: number) => {
				const attribute = from.getAttribute(name);
				if (attribute?.itemSize !== size)
					throw new Error(`${mesh.name} has no ${name} of ${size}`);
				return attribute;
			};
			const [places, normals] = [need("position", 3), need("normal", 3)];
			const [colours, looks] = [need("color", 4), need("_look", 4)];
			// All the file's shapes share one list of corners: only this one's are taken.
			const taken = new Map<number, number>();
			for (let k = 0; k < corners.length; k++) {
				const i = corners[k]!;
				const there = taken.get(i);
				index.push(there ?? position.length / 3);
				if (there !== undefined) continue;
				taken.set(i, position.length / 3);
				at.fromBufferAttribute(places, i).applyMatrix4(mesh.matrixWorld);
				if (to) at.applyMatrix4(to);
				position.push(at.x, at.y, at.z);
				at.fromBufferAttribute(normals, i);
				if (to) at.transformDirection(to);
				else at.normalize();
				normal.push(at.x, at.y, at.z);
				const kind = Math.round(looks.getX(i) * 255);
				const plain = kind >> 4 === Stuff.picture;
				for (const v of [colours.getX(i), colours.getY(i), colours.getZ(i)])
					paint.push(plain ? v : seen(v));
				paint.push(colours.getW(i));
				look.push(
					(kind >> 4) + (kind & 15) / 16,
					looks.getY(i) * open,
					Math.min(1, looks.getZ(i) * lit),
					looks.getW(i),
				);
			}
		},
		shape() {
			const out = new BufferGeometry();
			for (const [name, values, size] of [
				["position", position, 3],
				["normal", normal, 3],
				["aPaint", paint, 4],
				["aLook", look, 4],
			] as const)
				out.setAttribute(name, new Float32BufferAttribute(values, size));
			out.setIndex(index);
			return out;
		},
	};
}

/** Where a piece that stands in a thing over and over is put, out of the file's thousandths. */
function placeOf(row: number[]) {
	const [x, y, z, turn, lean, size, open, lit] = row.map((v) => v / 1000) as [
		number,
		number,
		number,
		number,
		number,
		number,
		number,
		number,
	];
	return {
		open,
		lit,
		to: new Matrix4().compose(
			new Vector3(x, y, z),
			new Quaternion().setFromEuler(new Euler(lean, turn, 0, "YXZ")),
			new Vector3().setScalar(size),
		),
	};
}

/** Reads one thing's file. */
export async function readProp(
	name: string,
	bytes: ArrayBuffer,
): Promise<PropShape> {
	const { scene, parser } = await new GLTFLoader()
		.setMeshoptDecoder(MeshoptDecoder)
		.parseAsync(bytes, "");
	scene.updateMatrixWorld(true);
	const part = (called: string) => {
		const mesh = scene.getObjectByName(`${name}_${called}`);
		if (!(mesh instanceof Mesh)) throw new Error(`${name} has no ${called}`);
		return mesh;
	};
	/** What stands in the thing over and over (scripts/megacity/glb.ts). */
	const pieces = (parser.json.extras?.pieces ?? undefined) as
		| {
				corners: number;
				places: number;
				/** Where its triangles begin and how many corners they have, near by and then some way off, and at how many places it stands. */
				parts: [number, number, number, number, number][];
		  }
		| undefined;
	const numbers = async (accessor: number) =>
		((await parser.getDependency("accessor", accessor)) as BufferAttribute)
			.array;
	const [corners, places] = pieces
		? await Promise.all([numbers(pieces.corners), numbers(pieces.places)])
		: [];
	const shape = (distance: Distance) => {
		const all = gathered();
		const whole = part(distance);
		all.add(whole, whole.geometry.getIndex()!.array);
		if (distance === "far" || !pieces || !corners || !places)
			return all.shape();
		let row = 0;
		for (const [from, count, midFrom, midCount, times] of pieces.parts) {
			const triangles =
				distance === "near"
					? corners.slice(from, from + count)
					: corners.slice(midFrom, midFrom + midCount);
			for (let i = 0; i < times; i++, row++) {
				const { to, open, lit } = placeOf(
					Array.from(places.slice(row * 8, row * 8 + 8)),
				);
				all.add(whole, triangles, to, open, lit);
			}
		}
		return all.shape();
	};
	const read = { near: shape("near"), mid: shape("mid"), far: shape("far") };
	drawnOnto(read.near, read.mid);
	drawnOnto(read.mid, read.far);
	drawnOnto(read.far, read.far);
	scene.traverse((o) => {
		if (o instanceof Mesh) o.geometry.dispose();
	});
	return read;
}

/** Fetches them all. The caller disposes of the shapes. */
export async function fetchProps<N extends string>(
	files: Readonly<Record<N, URL>>,
) {
	const read = async ([name, url]: [string, URL]) => {
		const answer = await fetch(url);
		if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
		return [name, await readProp(name, await answer.arrayBuffer())] as const;
	};
	return Object.fromEntries(
		await Promise.all(Object.entries<URL>(files).map(read)),
	) as PropShapes<N>;
}
/** The city's. */
export const loadProps = () => fetchProps(files);
