import {
	BufferAttribute,
	BufferGeometry,
	Color,
	DataTexture,
	Float32BufferAttribute,
	Group,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	LinearFilter,
	LinearMipmapLinearFilter,
	Matrix4,
	Mesh,
	RepeatWrapping,
	RGBAFormat,
	Vector2,
	Vector3,
	Vector4,
	type IUniform,
	type Material,
	type Object3D,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "../climate/atmosphere";
import { createClimateUniforms } from "../climate/three";
import type { SceneSky } from "../sky/three";
import { createSunShadows } from "../sun-shadows";
import { layFloor } from "./floor";
import { GRIME, paintGrime } from "./grime";
import {
	BLOCK,
	LAP,
	LOOP,
	STRIDE,
	type Block,
	type Road,
	type Side,
} from "./kinds";
import { streetShadowMap } from "./light-glsl";
import { createStrip } from "./strip";

/** Metres kept behind the eye, built whole before it, and built only in outline beyond. */
const BEHIND = 30;
const NEAR = 190;
const FAR = 480;
/** What a town puts out near the eye is chosen anew after so many metres. */
const PUT_EVERY = 6;
/** Metres from the eye within which a block throws shadows. */
const CASTS = 60;
const slots = ["aPlace", "aSize", "aTint", "aRoad", "aBend"];

/** So many of a unit shape as `values` has rows (./kinds.ts, `STRIDE`), each put where its row says. */
export function instanced(
	unit: BufferGeometry,
	buffer: InstancedInterleavedBuffer,
) {
	const geometry = new InstancedBufferGeometry();
	// (Copies: with a block's own numbers these go too.)
	geometry.setIndex(unit.index!.clone());
	for (const name of ["position", "normal"])
		geometry.setAttribute(name, unit.getAttribute(name).clone());
	slots.forEach((name, i) =>
		geometry.setAttribute(
			name,
			new InterleavedBufferAttribute(buffer, i < 4 ? 4 : 3, i * 4),
		),
	);
	geometry.instanceCount = buffer.count;
	return geometry;
}
export const rowsOf = (values: readonly number[]) =>
	new InstancedInterleavedBuffer(Float32Array.from(values), STRIDE);

/** How one of a block's lists is drawn. */
export type Layer = {
	list: "boxes" | "rounds" | "signs" | "shops";
	unit: BufferGeometry;
	/** A finer one, within so many metres of the eye. */
	fine?: { unit: BufferGeometry; within: number };
	look: Material;
	caster: Material;
};
/** The numbers of the light that a town chooses for itself. */
export type TownLight = {
	/** 0 by day to 1 when all its lamps are on. */
	lamps: number;
	/** How far the haze lets one see, in metres. */
	reach: number;
	haze: (i: number) => number;
	fill: (i: number) => number;
	sun: (i: number) => number;
	steam: (i: number) => number;
};
/** Where the eye is: `s` along the road, and in the world. */
export type Seen = {
	here: number;
	eye: readonly [x: number, z: number];
	/** The world's x and z that the scene's places count from. */
	base: readonly [number, number];
};
/**
 * Something that stands or moves in a town besides its blocks. Each looks after itself: a town goes
 * on without any of them.
 */
export type Company<D extends string> = {
	objects: readonly Object3D[];
	/** What throws its shadows in the sun. */
	casters?: readonly Object3D[];
	/** Another road. */
	along?(road: Road<D>): void;
	/** Blocks came or went, or the eye went on by some metres. */
	put?(blocks: readonly Block[], seen: Seen): void;
	/** Before each picture. */
	light?(light: Atmosphere, clock: number, seen: Seen): void;
	dispose(): void;
};
/** What makes one town another than the next. */
export type Town<D extends string> = {
	build(road: Road<D>, index: number, coarse: boolean): Block;
	layers: readonly Layer[];
	floor: Material;
	company: readonly Company<D>[];
	/** The light then, at `here` along the road. */
	light(light: Atmosphere, road: Road<D>, here: number): TownLight;
	/** What else it made. */
	dispose(): void;
};

function grimeTexture() {
	const texture = new DataTexture(paintGrime(), GRIME, GRIME, RGBAFormat);
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.anisotropy = 8;
	texture.needsUpdate = true;
	return texture;
}

/**
 * A town for a three.js scene, made as one goes along its road: `group` goes into the scene, whose
 * sky (`heaven`, ../sky/three.ts) it is lit by. Before each picture: `keep` where the eye is, then
 * `light`. `make` gets the numbers that all its materials share, and says what the town is made of.
 */
export function createSceneTown<D extends string>(
	renderer: WebGLRenderer,
	heaven: SceneSky,
	firstRoad: Road<D>,
	make: (uniforms: Record<string, IUniform>) => Town<D>,
) {
	let road = firstRoad;
	const climate = createClimateUniforms();
	const strip = createStrip();
	const grime = grimeTexture();
	const uniforms: Record<string, IUniform> = {
		...heaven.map,
		...climate.uniforms,
		...strip.uniforms,
		uGrime: { value: grime },
		uHere: { value: 0 },
		uMade: { value: 0 },
		uFloor: { value: 0 },
		uLamps: { value: 0 },
		uHaze: { value: new Color() },
		uHazeDistance: { value: 300 },
		uFill: { value: new Color() },
		uSunlight: { value: new Color() },
		uSteam: { value: new Color() },
		uRoofs: { value: new Vector2() },
		uBoat: { value: new Vector4() },
		uShadowMap: { value: null },
		uShadowMatrix: { value: new Matrix4() },
		uShadowStrength: { value: 0 },
	};
	const town = make(uniforms);
	const group = new Group();
	for (const { objects } of town.company) group.add(...objects);
	const shadows = createSunShadows(renderer, uniforms, streetShadowMap);
	for (const { casters } of town.company)
		if (casters?.length) shadows.casters.add(...casters);

	type Drawn = { mesh: Mesh; within?: number; beyond?: number };
	type Piece = { block: Block; drawn: Drawn[]; casters: Mesh[] };
	const pieces = new Map<number, Piece>();
	const base: [number, number] = [0, 0];
	let eye: readonly [number, number] = [0, 0];
	/** Where the eye is along the road. */
	let at = 0;
	/** Whether blocks came or went since the company was put out, and where that was. */
	let moved = true;
	let putAt = 0;
	const seen = (): Seen => ({ here: at, eye, base });

	const standing = (mesh: Mesh, [x, z]: readonly [number, number]) => {
		mesh.frustumCulled = false;
		mesh.position.set(x - base[0], 0, z - base[1]);
		return mesh;
	};
	function floorOf(index: number) {
		const { position, path, corners } = layFloor(road, index);
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
		geometry.setAttribute("aPath", new Float32BufferAttribute(path, 2));
		geometry.setIndex(new BufferAttribute(Uint16Array.from(corners), 1));
		return geometry;
	}
	function drop(index: number) {
		const piece = pieces.get(index);
		if (!piece) return;
		for (const { mesh } of piece.drawn) {
			group.remove(mesh);
			mesh.geometry.dispose();
		}
		shadows.casters.remove(...piece.casters);
		pieces.delete(index);
	}
	function raise(index: number, coarse: boolean) {
		drop(index);
		const block = town.build(road, index, coarse);
		const drawn: Drawn[] = [{ mesh: new Mesh(floorOf(index), town.floor) }];
		const casters: Mesh[] = [];
		for (const { list, unit, fine, look, caster } of town.layers) {
			if (!block[list].length) continue;
			const rows = rowsOf(block[list]);
			const geometry = instanced(unit, rows);
			const within = coarse ? undefined : fine?.within;
			drawn.push({ mesh: new Mesh(geometry, look), beyond: within });
			if (fine && within)
				drawn.push({
					mesh: new Mesh(instanced(fine.unit, rows), look),
					within,
				});
			if (!coarse) casters.push(new Mesh(geometry, caster));
		}
		for (const { mesh } of drawn) group.add(standing(mesh, block.origin));
		for (const mesh of casters)
			shadows.casters.add(standing(mesh, block.origin));
		pieces.set(index, { block, drawn, casters });
		const beside = [index - 1, index + 1].flatMap(
			(k) => pieces.get(k)?.block ?? [],
		);
		strip.write(road, block, beside);
		moved = true;
	}

	const focus = new Vector3();
	const origin = new Vector3();
	return {
		group,
		/** Another road: all that was built goes. */
		along(next: Road<D>) {
			for (const index of pieces.keys()) drop(index);
			road = next;
			for (const one of town.company) one.along?.(road);
			moved = true;
		},
		/**
		 * Builds what is missing round the eye, `here` metres along the road at `place` (x and z in the
		 * world): one block a picture, or with `whole` all of it at once.
		 */
		keep(here: number, place: readonly [number, number], whole: boolean) {
			at = here;
			eye = place;
			const first = Math.max(0, Math.floor((here - BEHIND) / BLOCK));
			const near = Math.floor((here + NEAR) / BLOCK);
			// (No more than the strip holds.)
			const last = Math.min(
				Math.floor((here + FAR) / BLOCK) - 1,
				first + Math.floor(LOOP / BLOCK) - 1,
			);
			for (const index of pieces.keys())
				if (index < first || index > last) {
					drop(index);
					moved = true;
				}
			for (let index = first; index <= last; index++) {
				const coarse = index > near;
				if (pieces.get(index)?.block.coarse === coarse) continue;
				raise(index, coarse);
				if (!whole) break;
			}
			for (const { block, drawn } of pieces.values()) {
				const away = Math.max(
					block.index * BLOCK - here,
					here - (block.index + 1) * BLOCK,
				);
				for (const { mesh, within, beyond } of drawn)
					mesh.visible =
						within !== undefined
							? away <= within
							: beyond === undefined || away > beyond;
			}
			if (moved || Math.abs(here - putAt) > PUT_EVERY) {
				const blocks = [...pieces.values()].map(({ block }) => block);
				for (const one of town.company) one.put?.(blocks, seen());
				putAt = here;
				moved = false;
			}
			let made = first;
			while (pieces.has(made)) made++;
			uniforms.uHere!.value = here % LAP;
			uniforms.uMade!.value = made * BLOCK - here;
			uniforms.uFloor!.value = road.at(here).y;
		},
		/** Has the scene's places count from another point of the world. */
		rebase(x: number, z: number) {
			base[0] = x;
			base[1] = z;
			for (const { block, drawn, casters } of pieces.values())
				for (const mesh of [...drawn.map(({ mesh }) => mesh), ...casters])
					standing(mesh, block.origin);
			moved = true;
		},
		/** The light then. `place` and `forward` are in the scene. Draws the sun's map of shadows. */
		light(light: Atmosphere, clock: number, place: Vector3, forward: Vector3) {
			climate.set(light, clock);
			const own = town.light(light, road, at);
			uniforms.uLamps!.value = own.lamps;
			uniforms.uHazeDistance!.value = own.reach;
			for (const [name, of] of [
				["uHaze", own.haze],
				["uFill", own.fill],
				["uSunlight", own.sun],
				["uSteam", own.steam],
			] as const)
				(uniforms[name]!.value as Color).setRGB(of(0), of(1), of(2));
			for (const one of town.company) one.light?.(light, clock, seen());
			focus.copy(place).addScaledVector(forward, 24);
			if (!shadows.aim(light, focus, origin.set(base[0], 0, base[1]))) return;
			for (const { casters } of pieces.values())
				for (const caster of casters)
					caster.visible = caster.position.distanceTo(place) < CASTS + BLOCK;
			shadows.draw();
		},
		/** 0 to 1: how far the road is roofed over at `s`; as much rain and snow is kept off. */
		coveredAt: strip.coveredAt,
		/** What the walls on the `side` there throw on one who walks by. */
		lightAt: (s: number, side: Side) => strip.lightAt(s, side),
		dispose() {
			for (const index of pieces.keys()) drop(index);
			for (const one of town.company) one.dispose();
			for (const { unit, fine, look, caster } of town.layers) {
				for (const geometry of [unit, fine?.unit]) geometry?.dispose();
				look.dispose();
				caster.dispose();
			}
			town.floor.dispose();
			town.dispose();
			grime.dispose();
			strip.dispose();
			shadows.dispose();
		},
	};
}
export type SceneTown<D extends string> = ReturnType<typeof createSceneTown<D>>;
