import {
	BufferAttribute,
	DataTexture,
	DoubleSide,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	NearestFilter,
	RGBAFormat,
	ShaderMaterial,
	FloatType,
	type IUniform,
	Vector2,
} from "three";
import type { ShadowMap } from "../sun-shadows";
import { createGrassAtlas } from "./atlas";
import {
	FIELD,
	grassFragment,
	grassVertex,
	MAP_CELL,
	MAP_CELLS,
	SHIFT,
	SPACING,
} from "./shaders";

/**
 * Grass round the eye: clumps of crossed cards in a field that goes along with one, out to 22 m, less where the
 * grass is low. Beyond, the ground alone shows the meadow (`meadowGround` in ./glsl.ts). As many clumps stand in
 * every season but early spring's, when some have yet to come up; else only their height, colour and kind change
 * (./uniforms.ts).
 */

/** One clump: three crossed, tilted cards in two parts each. `aCard` packs (u, v, angleRad, outwardTilt). */
function clumpShape() {
	const [planes, segments] = [3, 2];
	const card: number[] = [];
	const index: number[] = [];
	for (let p = 0; p < planes; p++) {
		const angle = (p / planes) * Math.PI;
		const tilt = p % 2 === 0 ? 0.24 : -0.24;
		const first = card.length / 4;
		for (let s = 0; s <= segments; s++)
			for (const u of [0, 1]) card.push(u, s / segments, angle, tilt);
		for (let s = 0; s < segments; s++) {
			const a = first + s * 2;
			index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
		}
	}
	return { card, index };
}

/** The field: a clump to each place of a grid, which is FIELD metres to a side and repeats. */
function fieldOfClumps() {
	const { card, index } = clumpShape();
	const side = Math.round(FIELD / SPACING);
	const spacing = FIELD / side;
	const count = side * side;
	const offsets = new Float32Array(count * 2);
	const seeds = new Float32Array(count);
	for (let j = 0; j < side; j++) {
		for (let i = 0; i < side; i++) {
			const k = j * side + i;
			offsets.set([i * spacing, j * spacing], k * 2);
			seeds[k] =
				(((Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1) + 1) % 1;
		}
	}
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute(
		"position",
		new BufferAttribute(new Float32Array((card.length / 4) * 3), 3),
	);
	geometry.setAttribute(
		"aCard",
		new BufferAttribute(new Float32Array(card), 4),
	);
	geometry.setIndex(index);
	geometry.setAttribute("aOffset", new InstancedBufferAttribute(offsets, 2));
	geometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 1));
	geometry.instanceCount = count;
	return { geometry, spacing };
}

/**
 * What a scene tells of its ground at (x, z): puts how high it is, how far from the path's middle, how
 * far under trees (0 to 1) and whether grass grows there (1 or 0) into `into`; false where it is not
 * known yet: it is asked again.
 */
export type GroundUnder = (x: number, z: number, into: number[]) => boolean;

/** Reads the ground round (cx, cz) into a map of it: where the map begins, and how many of its cells lack. */
function fillMap(
	table: Float32Array,
	map: DataTexture,
	cx: number,
	cz: number,
	ground: GroundUnder,
) {
	const snap = Math.max(4, MAP_CELL * 6);
	const [ox, oz] = [cx, cz].map(
		(c) => Math.round(c / snap) * snap - (MAP_CELLS * MAP_CELL) / 2,
	) as [number, number];
	const here = [0, 0, 0, 0];
	let lacking = 0;
	for (let b = 0; b < MAP_CELLS; b++) {
		for (let a = 0; a < MAP_CELLS; a++) {
			const k = (b * MAP_CELLS + a) * 4;
			if (ground(ox + (a + 0.5) * MAP_CELL, oz + (b + 0.5) * MAP_CELL, here)) {
				table.set(here, k);
				continue;
			}
			table.fill(0, k, k + 4);
			lacking++;
		}
	}
	map.needsUpdate = true;
	return { ox, oz, lacking };
}

function makeMapTexture(table: Float32Array) {
	const map = new DataTexture(
		table,
		MAP_CELLS,
		MAP_CELLS,
		RGBAFormat,
		FloatType,
	);
	map.magFilter = NearestFilter;
	map.minFilter = NearestFilter;
	map.needsUpdate = true;
	return map;
}

const foldTo = (v: number, period: number) => ((v % period) + period) % period;

/**
 * The grass and the flowers of a meadow. `uniforms`: the land's light, the sky's map and the shadows'
 * values, and what the season makes of it (./uniforms.ts); `verge`: metres from the path's middle to
 * where its verge ends; `shadow`: the map shadows are looked up in (../sun-shadows.ts). The scene adds
 * `mesh`, and calls `update` before each picture.
 */
export function createGrass({
	uniforms,
	verge,
	shadow,
}: {
	uniforms: Record<string, IUniform>;
	verge: number;
	shadow: ShadowMap;
}) {
	const grassAtlas = createGrassAtlas();
	const field = fieldOfClumps();
	const table = new Float32Array(MAP_CELLS * MAP_CELLS * 4);
	const map = makeMapTexture(table);
	const growing = {
		...uniforms,
		uGrassAtlas: { value: grassAtlas },
		/** Where the scene counts its places from. */
		uBase: { value: new Vector2() },
		uEye: { value: new Vector2() },
		uForward: { value: new Vector2(1, 0) },
		uSpacing: { value: field.spacing },
		uCenterFold: { value: new Vector2() },
		uMapOrigin: { value: new Vector2(-1e6, -1e6) },
		uMap: { value: map },
	};
	const material = new ShaderMaterial({
		uniforms: growing,
		vertexShader: grassVertex(verge),
		fragmentShader: grassFragment(shadow),
		side: DoubleSide,
		alphaToCoverage: true,
	});
	const mesh = new Mesh(field.geometry, material);
	mesh.frustumCulled = false;

	/** Where the map was last read about, where it begins, how much of it lacked, and pictures since then. */
	const state = {
		filled: undefined as [number, number] | undefined,
		origin: [-1e6, -1e6] as [number, number],
		missing: 0,
		waited: 0,
	};

	return {
		mesh,
		/**
		 * Before each picture, seen from (x, z), looking along `forward`; `base`: the place the scene
		 * counts its own from, to keep its numbers small.
		 */
		update({
			eye: [x, z],
			forward: [forwardX, forwardZ],
			base: [baseX, baseZ],
			ground,
		}: {
			eye: readonly [number, number];
			forward: readonly [number, number];
			base: readonly [number, number];
			ground: GroundUnder;
		}) {
			const fl = Math.hypot(forwardX, forwardZ) || 1;
			const fx = forwardX / fl;
			const fz = forwardZ / fl;
			const cx = x + fx * SHIFT;
			const cz = z + fz * SHIFT;
			growing.uBase.value.set(baseX, baseZ);
			growing.uEye.value.set(x - baseX, z - baseZ);
			growing.uForward.value.set(fx, fz);
			growing.uCenterFold.value.set(foldTo(cx, FIELD), foldTo(cz, FIELD));
			if (state.missing > 0) state.waited++;
			if (
				!state.filled ||
				Math.hypot(cx - state.filled[0], cz - state.filled[1]) > 6 ||
				state.waited >= 15
			) {
				const read = fillMap(table, map, cx, cz, ground);
				state.origin = [read.ox, read.oz];
				state.missing = read.lacking;
				state.filled = [cx, cz];
				state.waited = 0;
			}
			growing.uMapOrigin.value.set(
				state.origin[0] - baseX,
				state.origin[1] - baseZ,
			);
		},
		reset() {
			state.filled = undefined;
			state.missing = 0;
			state.waited = 0;
		},
		dispose() {
			field.geometry.dispose();
			material.dispose();
			map.dispose();
			grassAtlas.dispose();
		},
	};
}
