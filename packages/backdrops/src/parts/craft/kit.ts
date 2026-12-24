import {
	BufferAttribute,
	BoxGeometry,
	BufferGeometry,
	Color,
	CylinderGeometry,
	DoubleSide,
	Euler,
	Group,
	LatheGeometry,
	Matrix4,
	Mesh,
	MeshStandardMaterial,
	Quaternion,
	SRGBColorSpace,
	Vector2,
	Vector3,
	type Texture,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Rgb } from "../colour";
import type { Dice } from "./dice";
import type { Finish, MaterialLook, Palette } from "./palette";
import { cells, land, plates, windows } from "./pictures";

/** Where a part goes: moved, then turned (radians, in the order Z, X, Y as the models are), then stretched. */
export type Place = {
	at?: readonly [number, number, number];
	turn?: readonly [number, number, number];
	size?: readonly [number, number, number];
	/** Instead of `turn`: the way the part's own +Z is to face (a collector facing its star). */
	face?: readonly [number, number, number];
	/** With `face`: the way the part's own +X is to lie (a panel's edge along its orbit). */
	along?: readonly [number, number, number];
};

/**
 * How the plating's picture is laid on a part: "box" projects it from the side the face looks to,
 * at the same size everywhere; [u, v] keeps the part's own layout, repeated so many times across
 * and up (a band of windows round a ring, the land in a colony's windows).
 */
export type Lay = "box" | readonly [number, number];

/** Panels of the plating's picture per unit of length, in the builder's units (about 2 long). */
const platesPerUnit = 2.2;

const matrix = new Matrix4();
const turned = new Euler();
const scratch = new Vector3();
const facing = new Quaternion();
const ahead = new Vector3(0, 0, 1);

function placed(geometry: BufferGeometry, where: Place, lay: Lay) {
	let part = geometry.index ? geometry.toNonIndexed() : geometry.clone();
	if (part !== geometry) geometry.dispose();
	for (const name of Object.keys(part.attributes))
		if (name !== "position" && name !== "normal" && name !== "uv")
			part.deleteAttribute(name);
	if (!part.getAttribute("normal")) part.computeVertexNormals();
	const own = part.getAttribute("uv");
	if (Array.isArray(lay) && own) {
		const [across, up] = lay as readonly [number, number];
		for (let i = 0; i < own.count; i++)
			own.setXY(i, own.getX(i) * across, own.getY(i) * up);
	}
	const size = where.size ?? [1, 1, 1];
	const turn = where.turn ?? [0, 0, 0];
	const at = where.at ?? [0, 0, 0];
	if (where.face && where.along) {
		const z = new Vector3(...where.face).normalize();
		const x = new Vector3(...where.along);
		x.addScaledVector(z, -x.dot(z)).normalize();
		matrix.makeBasis(x, new Vector3().crossVectors(z, x), z);
	} else if (where.face) {
		facing.setFromUnitVectors(ahead, scratch.set(...where.face).normalize());
		matrix.makeRotationFromQuaternion(facing);
	} else {
		turned.set(turn[0], turn[1], turn[2], "ZXY");
		matrix.makeRotationFromEuler(turned);
	}
	matrix
		.scale(scratch.set(size[0], size[1], size[2]))
		.setPosition(at[0], at[1], at[2]);
	part.applyMatrix4(matrix);
	if (lay === "box" || !own) {
		const position = part.getAttribute("position");
		const normal = part.getAttribute("normal");
		const uv = new Float32Array(position.count * 2);
		// One face at a time, from the side it looks to: the three corners agree on the side.
		for (let face = 0; face < position.count; face += 3) {
			let x = 0;
			let y = 0;
			let z = 0;
			for (let corner = face; corner < face + 3; corner++) {
				x += Math.abs(normal.getX(corner));
				y += Math.abs(normal.getY(corner));
				z += Math.abs(normal.getZ(corner));
			}
			for (let corner = face; corner < face + 3; corner++) {
				const px = position.getX(corner);
				const py = position.getY(corner);
				const pz = position.getZ(corner);
				const [u, v] =
					x >= y && x >= z ? [pz, py] : y >= z ? [px, pz] : [px, py];
				uv[corner * 2] = u * platesPerUnit;
				uv[corner * 2 + 1] = v * platesPerUnit;
			}
		}
		part.setAttribute("uv", new BufferAttribute(uv, 2));
	}
	return part;
}

/** A box, its middle at the origin. */
export function box(width: number, height: number, depth: number) {
	return new BoxGeometry(width, height, depth);
}

/**
 * A tube along Z from `back` (+Z) to `front` (−Z): its radius at the back and at the front, the
 * number of sides, and whether its ends are open (an engine's bell).
 */
export function tube(
	back: number,
	front: number,
	length: number,
	sides = 16,
	open = false,
	from = 0,
	sweep = Math.PI * 2,
) {
	const made = new CylinderGeometry(
		back,
		front,
		length,
		sides,
		1,
		open,
		from,
		sweep,
	).rotateX(Math.PI / 2);
	if (sides > 8) return made;
	// Few sides are flat faces, not a round tube: each face is lit as one.
	const faceted = made.toNonIndexed();
	made.dispose();
	faceted.computeVertexNormals();
	return faceted;
}

/**
 * A ring round the Y axis with a rectangular section: its radius to the middle of the section,
 * the section's width (outwards) and height; with `sweep` only that much of the way round.
 */
export function wheel(
	radius: number,
	width: number,
	height: number,
	segments = 64,
	from = 0,
	sweep = Math.PI * 2,
) {
	const inner = radius - width / 2;
	const outer = radius + width / 2;
	const corners = [
		new Vector2(inner, -height / 2),
		new Vector2(outer, -height / 2),
		new Vector2(outer, height / 2),
		new Vector2(inner, height / 2),
	];
	// Each face of the section on its own, so that the edges stay sharp.
	const faces = corners.map(
		(corner, i) =>
			new LatheGeometry([corner, corners[(i + 1) % 4]!], segments, from, sweep),
	);
	const ring = mergeGeometries(faces, false)!;
	for (const face of faces) face.dispose();
	return ring;
}

/** The outside of a ring round the Y axis alone, as a band: windows, a stripe. */
export function band(
	radius: number,
	height: number,
	segments = 64,
	from = 0,
	sweep = Math.PI * 2,
) {
	return new CylinderGeometry(
		radius,
		radius,
		height,
		segments,
		1,
		true,
		from,
		sweep,
	);
}

/** No hull throws back more than this share of the light. */
const mostThrown = 0.6;
function paint(colour: Rgb) {
	const made = new Color().setRGB(...colour, SRGBColorSpace);
	const most = Math.max(made.r, made.g, made.b);
	return most > mostThrown ? made.multiplyScalar(mostThrown / most) : made;
}

/**
 * How the finished parts are fitted: the longest side 2 round the middle of them all; round the
 * builder's own origin, the farthest corner 1 away; or left in the builder's own measure.
 */
export type Fit = "box" | "origin" | "own";

/** The parts of one craft, gathered by finish, to be merged and fitted to the common size. */
export class Kit {
	private readonly parts = new Map<Finish, BufferGeometry[]>();

	add(
		geometry: BufferGeometry,
		finish: Finish,
		where: Place = {},
		lay: Lay = "box",
	) {
		const list = this.parts.get(finish) ?? [];
		list.push(placed(geometry, where, lay));
		this.parts.set(finish, list);
	}

	/** The same part again, mirrored across the middle (x to −x). */
	mirrored(
		make: () => BufferGeometry,
		finish: Finish,
		where: Place,
		lay: Lay = "box",
	) {
		const at = where.at ?? [0, 0, 0];
		const turn = where.turn ?? [0, 0, 0];
		// Made once, so that both sides have the same shape even where it is drawn by chance.
		const made = make();
		const indexed = made.index ? made.toNonIndexed() : made.clone();
		// The part itself is reflected (a wing reaches out on both sides), and each face turned
		// back to front so that it still faces outwards.
		const reflected = indexed.applyMatrix4(new Matrix4().makeScale(-1, 1, 1));
		for (const name of Object.keys(reflected.attributes)) {
			const attribute = reflected.getAttribute(name);
			const width = attribute.itemSize;
			const values = attribute.array;
			for (let face = 0; face < attribute.count; face += 3)
				for (let k = 0; k < width; k++) {
					const one = (face + 1) * width + k;
					const two = (face + 2) * width + k;
					const kept = values[one]!;
					values[one] = values[two]!;
					values[two] = kept;
				}
		}
		this.add(made, finish, where, lay);
		this.add(
			reflected,
			finish,
			{
				...where,
				at: [-at[0], at[1], at[2]],
				turn: [turn[0], -turn[1], -turn[2]],
				...(where.face && {
					face: [-where.face[0], where.face[1], where.face[2]],
				}),
				...(where.along && {
					along: [-where.along[0], where.along[1], where.along[2]],
				}),
			},
			lay,
		);
	}

	/**
	 * The finished craft: one mesh for each finish, its middle at the origin and its longest side 2,
	 * +Y up and −Z forward, as the facilities and ships have always been placed (see `Fit`).
	 */
	build(look: Palette, roll: Dice, about: Fit = "box") {
		const merged = new Map<Finish, BufferGeometry>();
		const materials: MeshStandardMaterial[] = [];
		try {
			return this.finish(merged, materials, look, roll, about);
		} catch (error) {
			// Nothing of a craft that could not be finished is left on the GPU.
			for (const geometry of merged.values()) geometry.dispose();
			for (const material of materials) {
				material.map?.dispose();
				material.normalMap?.dispose();
				material.roughnessMap?.dispose();
				material.emissiveMap?.dispose();
				material.dispose();
			}
			throw error;
		}
	}

	private finish(
		merged: Map<Finish, BufferGeometry>,
		materials: MeshStandardMaterial[],
		look: Palette,
		roll: Dice,
		about: Fit,
	) {
		for (const [finish, list] of this.parts) {
			const geometry = mergeGeometries(list, false);
			for (const part of list) part.dispose();
			if (geometry) merged.set(finish, geometry);
		}
		this.parts.clear();
		const low = new Vector3(Infinity, Infinity, Infinity);
		const high = new Vector3(-Infinity, -Infinity, -Infinity);
		for (const geometry of merged.values()) {
			geometry.computeBoundingBox();
			low.min(geometry.boundingBox!.min);
			high.max(geometry.boundingBox!.max);
		}
		const middle = low.clone().add(high).multiplyScalar(0.5);
		const span = high.clone().sub(low);
		let scale = 2 / Math.max(span.x, span.y, span.z);
		if (about === "own") {
			middle.set(0, 0, 0);
			scale = 1;
		} else if (about === "origin") {
			// Round a centre of its own (a swarm round its star): that stays put, and the farthest
			// corner from it is 1 away.
			middle.set(0, 0, 0);
			let farthest = 0;
			for (const geometry of merged.values()) {
				const position = geometry.getAttribute("position");
				for (let i = 0; i < position.count; i++)
					farthest = Math.max(
						farthest,
						Math.hypot(position.getX(i), position.getY(i), position.getZ(i)),
					);
			}
			scale = 1 / farthest;
		}
		const pictures = new Map<string, Texture>();
		let plating: ReturnType<typeof plates> | undefined;
		const panels = (which: keyof ReturnType<typeof plates>) => {
			if (!plating) {
				plating = plates(roll);
				for (const [name, made] of Object.entries(plating))
					pictures.set(name, made);
			}
			// Each material holds its own copy, so that disposing one leaves the others' pictures.
			return plating[which].clone();
		};
		const make = (kind: NonNullable<MaterialLook["picture"]>) => {
			if (kind === "plates") return panels("colour");
			const made =
				pictures.get(kind) ??
				(kind === "windows"
					? windows(roll)
					: kind === "cells"
						? cells()
						: land(roll));
			pictures.set(kind, made);
			return made.clone();
		};
		const group = new Group();
		group.name = "craft";
		for (const [finish, geometry] of merged) {
			geometry
				.translate(-middle.x, -middle.y, -middle.z)
				.scale(scale, scale, scale);
			geometry.computeBoundingBox();
			geometry.computeBoundingSphere();
			const spec = look[finish];
			const material = new MeshStandardMaterial({
				color: paint(spec.colour),
				metalness: spec.metal,
				roughness: spec.rough,
				// Open tubes and bells are seen from inside too.
				side: DoubleSide,
			});
			material.name = finish;
			materials.push(material);
			// Windows are dark glass by day: only their light has a picture.
			if (spec.picture && spec.picture !== "windows")
				material.map = make(spec.picture);
			if (spec.picture === "plates") {
				material.normalMap = panels("normal");
				material.normalScale.set(0.55, 0.55);
				material.roughnessMap = panels("rough");
			}
			if (spec.shine) {
				material.emissive.setRGB(...spec.shine, SRGBColorSpace);
				// Brighter than the screen can show: the light spills over round it.
				material.emissiveIntensity = spec.glare ?? 1;
				if (spec.picture === "windows" || spec.picture === "land")
					material.emissiveMap = make(spec.picture);
			}
			const mesh = new Mesh(geometry, material);
			mesh.name = finish;
			group.add(mesh);
		}
		for (const texture of pictures.values()) texture.dispose();
		return group;
	}
}
