import {
	BufferAttribute,
	BoxGeometry,
	BufferGeometry,
	Color,
	CylinderGeometry,
	DataTexture,
	DoubleSide,
	Euler,
	Group,
	LatheGeometry,
	LinearFilter,
	LinearMipmapLinearFilter,
	Matrix4,
	Mesh,
	MeshStandardMaterial,
	Quaternion,
	RepeatWrapping,
	SRGBColorSpace,
	Vector2,
	Vector3,
	type Texture,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { tone } from "../looks";
import type { Rgb } from "../systems";

/** A random number in [0, 1), the same for the same seed; and the helpers built on it. */
export type Dice = {
	(): number;
	between(from: number, to: number): number;
	whole(from: number, to: number): number;
	pick<T>(list: readonly T[]): T;
	chance(share: number): boolean;
};

export function dice(seed: number): Dice {
	// The number is mixed thoroughly first (MurmurHash3's finaliser), so that neighbouring numbers
	// give unrelated craft; then each draw is a Mulberry32 step.
	let state = Math.imul(seed ^ (seed >>> 16), 0x85ebca6b);
	state = Math.imul(state ^ (state >>> 13), 0xc2b2ae35);
	state = (state ^ (state >>> 16)) >>> 0;
	const random = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), state | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const roll = (() => random()) as Dice;
	roll.between = (from, to) => from + (to - from) * random();
	roll.whole = (from, to) => Math.floor(from + (to - from + 1) * random());
	roll.pick = (list) => list[Math.floor(random() * list.length)]!;
	roll.chance = (share) => random() < share;
	return roll;
}

/**
 * What a part is made of. Each finish is one material of the craft, and every part of the same
 * finish is merged into one mesh: a craft is a handful of draw calls however many parts it has.
 */
export type Finish =
	| "hull"
	| "plate"
	| "dark"
	| "accent"
	| "glass"
	| "glow"
	| "solar"
	| "sail"
	| "white"
	| "mirror"
	| "green"
	| "cargoA"
	| "cargoB"
	| "cargoC";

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

export type Palette = Record<Finish, MaterialLook>;
type MaterialLook = {
	colour: Rgb;
	metal: number;
	rough: number;
	/** Light of its own, each channel at most 0.65; with a picture, only where the picture is lit. */
	shine?: Rgb;
	/** How much brighter that light is than the screen can show. */
	glare?: number;
	picture?: "plates" | "windows" | "cells" | "land";
};

/** No hull throws back more than this share of the light. */
const mostThrown = 0.6;
function paint(colour: Rgb) {
	const made = new Color().setRGB(...colour, SRGBColorSpace);
	const most = Math.max(made.r, made.g, made.b);
	return most > mostThrown ? made.multiplyScalar(mostThrown / most) : made;
}

/**
 * A pale or grey finish, barely tinted. Grey is mixed into strong colours to calm them; a white or
 * grey hull is calm already, and the same mixing would only turn it dull.
 */
function grey(hue: number, tint: number, light: number): Rgb {
	const [r, g, b] = tone(hue, 1, 0.5).map((channel) => (channel - 0.2) / 0.6);
	return [r!, g!, b!].map((channel) =>
		Math.min(1, light * (1 - tint + tint * channel * 2)),
	) as unknown as Rgb;
}

const brightest = 0.65;
function dimmed([r, g, b]: Rgb, amount = 1): Rgb {
	const most = Math.max(r, g, b) * amount;
	const scale = most > brightest ? brightest / most : 1;
	return [r * amount * scale, g * amount * scale, b * amount * scale];
}

/** Calm colours for one craft: a pale hull, a darker plating, one accent and the lights. */
export function palette(roll: Dice): Palette {
	const hue = roll.between(0, 360);
	// Most hulls are white or pale grey; some are cream or tinted, a few gunmetal or dark.
	const pale = roll.pick([0.9, 0.88, 0.84, 0.8, 0.74, 0.6, 0.46]);
	const tint = roll.chance(0.25)
		? roll.between(0.1, 0.2)
		: roll.between(0.02, 0.08);
	const accentHue = roll.between(0, 360);
	// The accent: strong and darker, or soft and paler.
	const [accentStrength, accentLight] = roll.chance(0.5)
		? [roll.between(0.5, 0.7), roll.between(0.38, 0.48)]
		: [roll.between(0.3, 0.5), roll.between(0.5, 0.62)];
	const sail = roll.pick([
		[42, 0.7, 0.55],
		[34, 0.75, 0.5],
		[24, 0.65, 0.5],
		[48, 0.35, 0.7],
		[200, 0.12, 0.75],
	] as const);
	const warm = roll.chance(0.6);
	const engine = roll.pick([195, 205, 215, 28]);
	const cargo = roll.between(0, 360);
	return {
		hull: {
			colour: grey(hue, tint, pale),
			metal: 0.2,
			rough: 0.68,
			picture: "plates",
		},
		plate: {
			colour: grey(
				hue + 20,
				tint + 0.02,
				pale > 0.55 ? pale - 0.22 : pale + 0.2,
			),
			metal: 0.3,
			rough: 0.6,
			picture: "plates",
		},
		dark: {
			colour: grey(hue, 0.05, roll.between(0.2, 0.3)),
			metal: 0.4,
			rough: 0.5,
		},
		accent: {
			colour: tone(accentHue, accentStrength, accentLight),
			metal: 0.3,
			rough: 0.5,
			picture: "plates",
		},
		glass: {
			colour: tone(220, 0.15, 0.1),
			metal: 0.2,
			rough: 0.35,
			shine: dimmed(
				warm ? tone(roll.between(34, 46), 0.7, 0.62) : tone(195, 0.4, 0.7),
			),
			glare: 2.5,
			picture: "windows",
		},
		glow: {
			colour: tone(engine, 0.4, 0.3),
			metal: 0,
			rough: 0.8,
			shine: dimmed(tone(engine, 0.8, 0.75)),
			glare: 2.5,
		},
		// The collectors of a swarm: gold, copper or bronze foil, or bright mirror. They shine on
		// the side that faces their star; the back only glows dully with the heat.
		sail: {
			colour: tone(sail[0], sail[1], sail[2]),
			metal: 0.35,
			rough: 0.42,
			shine: dimmed(tone(sail[0], sail[1], sail[2]), 0.16),
			picture: "cells",
		},
		solar: {
			colour: tone(roll.between(215, 235), 0.45, 0.2),
			metal: 0.4,
			rough: 0.36,
			picture: "cells",
		},
		white: {
			colour: grey(hue, 0.03, 0.9),
			metal: 0.1,
			rough: 0.7,
		},
		// A colony's mirrors: they show the dark sky more than the star.
		mirror: {
			colour: grey(215, 0.08, 0.6),
			metal: 0.5,
			rough: 0.36,
			picture: "cells",
		},
		green: {
			colour: tone(110, 0.3, 0.42),
			metal: 0.1,
			rough: 0.35,
			shine: dimmed(tone(105, 0.35, 0.5), 0.55),
			picture: "land",
		},
		cargoA: {
			colour: tone(cargo, 0.45, 0.45),
			metal: 0.3,
			rough: 0.6,
			picture: "plates",
		},
		cargoB: {
			colour: tone(cargo + 40, 0.35, 0.55),
			metal: 0.3,
			rough: 0.6,
			picture: "plates",
		},
		cargoC: {
			colour: tone(cargo + 180, 0.25, 0.5),
			metal: 0.3,
			rough: 0.6,
			picture: "plates",
		},
	};
}

/** A small picture made from numbers, so that no image file is needed and tests run without a page. */
function picture(
	size: number,
	paint: (x: number, y: number) => readonly [number, number, number],
	colour: boolean,
) {
	const data = new Uint8Array(size * size * 4);
	for (let y = 0; y < size; y++)
		for (let x = 0; x < size; x++) {
			const [r, g, b] = paint(x, y);
			const at = (y * size + x) * 4;
			data[at] = Math.round(Math.min(1, Math.max(0, r)) * 255);
			data[at + 1] = Math.round(Math.min(1, Math.max(0, g)) * 255);
			data[at + 2] = Math.round(Math.min(1, Math.max(0, b)) * 255);
			data[at + 3] = 255;
		}
	const texture = new DataTexture(data, size, size);
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.generateMipmaps = true;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.magFilter = LinearFilter;
	if (colour) texture.colorSpace = SRGBColorSpace;
	texture.needsUpdate = true;
	return texture;
}

/**
 * Hull plating: panels of uneven size, each a little lighter or darker, with dark seams and vents.
 * Three pictures of the same panels: their colour, how they catch the light at their edges, and
 * how dull each is.
 */
function plates(roll: Dice) {
	const size = 128;
	const shade = new Float32Array(size * size).fill(1);
	const lift = new Float32Array(size * size);
	const dull = new Float32Array(size * size).fill(0.5);
	function split(x: number, y: number, w: number, h: number, depth: number) {
		if (depth > 0 && (w > 10 || h > 10) && (depth > 2 || roll.chance(0.85))) {
			const across = w > h ? true : h > w ? false : roll.chance(0.5);
			const cut = Math.round((across ? w : h) * roll.between(0.3, 0.7));
			if (across) {
				split(x, y, cut, h, depth - 1);
				split(x + cut, y, w - cut, h, depth - 1);
			} else {
				split(x, y, w, cut, depth - 1);
				split(x, y + cut, w, h - cut, depth - 1);
			}
			return;
		}
		const tint = roll.between(0.8, 1);
		const raised = roll.between(0.4, 1);
		const matt = roll.between(0.15, 0.85);
		const vent = w > 6 && h > 6 && roll.chance(0.12);
		for (let j = 0; j < h; j++)
			for (let i = 0; i < w; i++) {
				const seam = i === 0 || j === 0;
				const grille =
					vent &&
					i > 1 &&
					j > 1 &&
					i < w - 2 &&
					j < h - 2 &&
					(j & 1) === 0 &&
					j < Math.min(h - 2, 8);
				const at = (y + j) * size + x + i;
				shade[at] = seam ? 0.55 : grille ? 0.5 : tint;
				lift[at] = seam ? 0 : grille ? raised - 0.35 : raised;
				dull[at] = seam || grille ? 1 : matt;
			}
	}
	split(0, 0, size, size, 7);
	const height = (x: number, y: number) =>
		lift[((y + size) % size) * size + ((x + size) % size)]!;
	return {
		colour: picture(
			size,
			(x, y) => {
				const v = shade[y * size + x]!;
				return [v, v, v];
			},
			true,
		),
		normal: picture(
			size,
			(x, y) => {
				const across = (height(x - 1, y) - height(x + 1, y)) * 0.7;
				const up = (height(x, y - 1) - height(x, y + 1)) * 0.7;
				const length = Math.hypot(across, up, 1);
				return [
					0.5 + (0.5 * across) / length,
					0.5 + (0.5 * up) / length,
					0.5 + 0.5 / length,
				];
			},
			false,
		),
		// How rough: the second channel, as the material reads it.
		rough: picture(
			size,
			(x, y) => [1, 0.7 + 0.3 * dull[y * size + x]!, 1],
			false,
		),
	};
}

/** Rows of windows, most of them lit, some dark, a few in a warmer or paler light. */
function windows(roll: Dice) {
	const size = 64;
	const cell = 8;
	const lit = new Float32Array((size / cell) ** 2);
	const share = roll.between(0.45, 0.8);
	for (let i = 0; i < lit.length; i++)
		lit[i] = roll.chance(share) ? roll.between(0.6, 1) : 0.04;
	return picture(
		size,
		(x, y) => {
			const inside =
				x % cell >= 1 && x % cell < 7 && y % cell >= 2 && y % cell < 6;
			const v = inside
				? lit[Math.floor(y / cell) * (size / cell) + Math.floor(x / cell)]!
				: 0;
			return [v, v, v];
		},
		false,
	);
}

/** Solar cells: a grid of dark squares with pale lines between. */
function cells() {
	const size = 32;
	return picture(
		size,
		(x, y) => {
			const line = x % 8 === 0 || y % 8 === 0;
			const v = line ? 1.6 : 0.85 + (0.15 * ((x * 7 + y * 3) % 5)) / 4;
			return [v * 0.6, v * 0.6, v * 0.6];
		},
		true,
	);
}

/** What shows through a colony's windows: fields and woods, a river, and a few towns. */
function land(roll: Dice) {
	const size = 128;
	const random = dice(Math.floor(roll() * 1e9));
	const grid = 9;
	const knots = Array.from({ length: grid * grid }, () => random());
	const smooth = (x: number, y: number) => {
		const gx = (x / size) * (grid - 1);
		const gy = (y / size) * (grid - 1);
		const i = Math.floor(gx);
		const j = Math.floor(gy);
		const fx = gx - i;
		const fy = gy - j;
		const at = (a: number, b: number) =>
			knots[
				(Math.min(grid - 1, b) * grid + Math.min(grid - 1, a)) % knots.length
			]!;
		const top = at(i, j) * (1 - fx) + at(i + 1, j) * fx;
		const bottom = at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx;
		return top * (1 - fy) + bottom * fy;
	};
	const river = roll.between(0.3, 0.7);
	return picture(
		size,
		(x, y) => {
			const field = smooth(x, y);
			const patch = ((x >> 3) * 31 + (y >> 2) * 17) % 7;
			const wet =
				Math.abs(x / size - river - 0.08 * Math.sin((y / size) * 12)) < 0.025;
			if (wet) return [0.45, 0.6, 0.75];
			if (field > 0.72 && patch < 2) return [0.92, 0.86, 0.72];
			const green = 0.55 + 0.45 * field;
			return patch < 3
				? [0.55 * green, 0.8 * green, 0.45 * green]
				: [0.7 * green, 0.75 * green, 0.42 * green];
		},
		true,
	);
}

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
	 * +Y up and −Z forward, as the facilities and ships have always been placed.
	 */
	build(look: Palette, roll: Dice, about: "box" | "origin" = "box") {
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
		about: "box" | "origin",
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
		if (about === "origin") {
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
