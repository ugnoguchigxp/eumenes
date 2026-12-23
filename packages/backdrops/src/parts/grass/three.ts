import {
	Box3,
	BufferAttribute,
	BufferGeometry,
	DataTexture,
	DoubleSide,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	NearestFilter,
	RGBAFormat,
	ShaderMaterial,
	Sphere,
	FloatType,
	type IUniform,
	Vector2,
	Vector3,
} from "three";
import type { ShadowMap } from "../sun-shadows";
import { createGrassAtlas } from "./atlas";
import {
	FAR_FIELD,
	FAR_MAP_CELL,
	FAR_SHIFT,
	FAR_SPACING,
	grassFragment,
	grassVertex,
	MAP_CELLS,
	NEAR_FIELD,
	NEAR_MAP_CELL,
	NEAR_SHIFT,
	NEAR_SPACING,
} from "./shaders";

/**
 * Grass round the eye using procedural card clusters, forward-shifted 2-ring LOD (near 0..31 m +
 * mid-far from 15 m to 45 m, less where the grass is low), and clumps put one by one along a path as
 * far. Beyond, the ground alone shows the meadow (`meadowGround` in ./glsl.ts). As many clumps stand in
 * every season; only their height, colour and kind change (./uniforms.ts).
 */

/**
 * Builds an instanced grass cluster geometry of `planes` crossed tilted cards with `segments`
 * vertical subdivisions. `aCard` packs (u, v, angleRad, outwardTilt).
 */
function makeClusterGeometry(planes: number, segments: number) {
	const card: number[] = [];
	const index: number[] = [];
	let cursor = 0;
	for (let p = 0; p < planes; p++) {
		const angle = (p / planes) * Math.PI;
		const tilt = planes >= 3 ? (p % 2 === 0 ? 0.24 : -0.24) : 0.18;
		const rowBase = cursor;
		for (let s = 0; s <= segments; s++) {
			const v = s / segments;
			card.push(0, v, angle, tilt);
			card.push(1, v, angle, tilt);
			cursor += 2;
		}
		for (let s = 0; s < segments; s++) {
			const a = rowBase + s * 2;
			index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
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
	geometry.setIndex(new BufferAttribute(new Uint32Array(index), 1));
	return geometry;
}

function attachFieldGrid(
	baseCluster: BufferGeometry,
	field: number,
	targetSpacing: number,
) {
	const side = Math.round(field / targetSpacing);
	const spacing = field / side;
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
		baseCluster.getAttribute("position").clone(),
	);
	geometry.setAttribute("aCard", baseCluster.getAttribute("aCard").clone());
	geometry.setIndex(baseCluster.getIndex()!.clone());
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
	cellSize: number,
	cx: number,
	cz: number,
	ground: GroundUnder,
) {
	const snap = Math.max(4, cellSize * 6);
	const ox = Math.round(cx / snap) * snap - (MAP_CELLS * cellSize) / 2;
	const oz = Math.round(cz / snap) * snap - (MAP_CELLS * cellSize) / 2;
	const here = [0, 0, 0, 0];
	let lacking = 0;
	for (let b = 0; b < MAP_CELLS; b++) {
		for (let a = 0; a < MAP_CELLS; a++) {
			const k = (b * MAP_CELLS + a) * 4;
			if (ground(ox + (a + 0.5) * cellSize, oz + (b + 0.5) * cellSize, here)) {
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
 * `meshes`, and calls `update` before each picture.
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
	const nearBase = makeClusterGeometry(3, 2);
	const farBase = makeClusterGeometry(2, 1);
	const nearField = attachFieldGrid(nearBase, NEAR_FIELD, NEAR_SPACING);
	const farField = attachFieldGrid(farBase, FAR_FIELD, FAR_SPACING);

	const nearTable = new Float32Array(MAP_CELLS * MAP_CELLS * 4);
	const farTable = new Float32Array(MAP_CELLS * MAP_CELLS * 4);
	const nearMap = makeMapTexture(nearTable);
	const farMap = makeMapTexture(farTable);

	const growing = {
		...uniforms,
		uGrassAtlas: { value: grassAtlas },
		/** Where the scene counts its places from. */
		uBase: { value: new Vector2() },
		uEye: { value: new Vector2() },
		uForward: { value: new Vector2(1, 0) },
	};

	const nearUniforms = {
		...growing,
		uField: { value: NEAR_FIELD },
		uSpacing: { value: nearField.spacing },
		uRingShift: { value: NEAR_SHIFT },
		uMapCell: { value: NEAR_MAP_CELL },
		uCenterFold: { value: new Vector2() },
		uMapOrigin: { value: new Vector2(-1e6, -1e6) },
		uMap: { value: nearMap },
	};
	const farUniforms = {
		...growing,
		uField: { value: FAR_FIELD },
		uSpacing: { value: farField.spacing },
		uRingShift: { value: FAR_SHIFT },
		uMapCell: { value: FAR_MAP_CELL },
		uCenterFold: { value: new Vector2() },
		uMapOrigin: { value: new Vector2(-1e6, -1e6) },
		uMap: { value: farMap },
	};

	const matOpts = {
		vertexShader: grassVertex(verge),
		fragmentShader: grassFragment(shadow),
		side: DoubleSide,
		alphaToCoverage: true,
	};
	const nearMat = new ShaderMaterial({ uniforms: nearUniforms, ...matOpts });
	const farMat = new ShaderMaterial({
		uniforms: farUniforms,
		...matOpts,
		defines: { FAR_RING: "1" },
	});
	const placedMat = new ShaderMaterial({
		uniforms: growing,
		...matOpts,
		defines: { PLACED: "1" },
	});

	const nearMesh = new Mesh(nearField.geometry, nearMat);
	const farMesh = new Mesh(farField.geometry, farMat);
	nearMesh.frustumCulled = false;
	farMesh.frustumCulled = false;

	const state = {
		nearFilled: undefined as [number, number] | undefined,
		farFilled: undefined as [number, number] | undefined,
		nearOrigin: [-1e6, -1e6] as [number, number],
		farOrigin: [-1e6, -1e6] as [number, number],
		nearMissing: 0,
		farMissing: 0,
		waited: 0,
	};

	return {
		meshes: [nearMesh, farMesh],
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
			const ncx = x + fx * NEAR_SHIFT;
			const ncz = z + fz * NEAR_SHIFT;
			const fcx = x + fx * FAR_SHIFT;
			const fcz = z + fz * FAR_SHIFT;

			growing.uBase.value.set(baseX, baseZ);
			growing.uEye.value.set(x - baseX, z - baseZ);
			growing.uForward.value.set(fx, fz);
			nearUniforms.uCenterFold.value.set(
				foldTo(ncx, NEAR_FIELD),
				foldTo(ncz, NEAR_FIELD),
			);
			farUniforms.uCenterFold.value.set(
				foldTo(fcx, FAR_FIELD),
				foldTo(fcz, FAR_FIELD),
			);

			if (state.nearMissing > 0 || state.farMissing > 0) state.waited++;
			const retry = state.waited >= 15;
			if (
				!state.nearFilled ||
				Math.hypot(ncx - state.nearFilled[0], ncz - state.nearFilled[1]) > 6 ||
				(state.nearMissing > 0 && retry)
			) {
				const res = fillMap(
					nearTable,
					nearMap,
					NEAR_MAP_CELL,
					ncx,
					ncz,
					ground,
				);
				state.nearOrigin = [res.ox, res.oz];
				state.nearMissing = res.lacking;
				state.nearFilled = [ncx, ncz];
				state.waited = 0;
			}
			if (
				!state.farFilled ||
				Math.hypot(fcx - state.farFilled[0], fcz - state.farFilled[1]) > 14 ||
				(state.farMissing > 0 && retry)
			) {
				const res = fillMap(farTable, farMap, FAR_MAP_CELL, fcx, fcz, ground);
				state.farOrigin = [res.ox, res.oz];
				state.farMissing = res.lacking;
				state.farFilled = [fcx, fcz];
				state.waited = 0;
			}
			nearUniforms.uMapOrigin.value.set(
				state.nearOrigin[0] - baseX,
				state.nearOrigin[1] - baseZ,
			);
			farUniforms.uMapOrigin.value.set(
				state.farOrigin[0] - baseX,
				state.farOrigin[1] - baseZ,
			);
		},
		reset() {
			state.nearFilled = undefined;
			state.farFilled = undefined;
			state.nearMissing = 0;
			state.farMissing = 0;
			state.waited = 0;
		},
		/**
		 * Clumps put one by one, weeds in a path's cracks and on its verge: at each `place` (x, y, z, seed),
		 * as they grow `where` they stand (0: in a crack, 1: on the verge).
		 */
		placed(place: Float32Array, where: Float32Array) {
			if (!where.length) return undefined;
			const clumps = new InstancedBufferGeometry();
			clumps.setAttribute(
				"position",
				nearBase.getAttribute("position").clone(),
			);
			clumps.setAttribute("aCard", nearBase.getAttribute("aCard").clone());
			clumps.setIndex(nearBase.getIndex()!.clone());
			clumps.setAttribute("aPlace", new InstancedBufferAttribute(place, 4));
			clumps.setAttribute("aWhere", new InstancedBufferAttribute(where, 1));
			clumps.instanceCount = where.length;
			// Round where they stand, with room for the blades themselves in the wind.
			const box = new Box3();
			const at = new Vector3();
			for (let k = 0; k < place.length; k += 4)
				box.expandByPoint(at.fromArray(place, k));
			clumps.boundingSphere = box.getBoundingSphere(new Sphere());
			clumps.boundingSphere.radius += 1.5;
			return new Mesh(clumps, placedMat);
		},
		dispose() {
			nearBase.dispose();
			farBase.dispose();
			nearField.geometry.dispose();
			farField.geometry.dispose();
			nearMat.dispose();
			farMat.dispose();
			placedMat.dispose();
			nearMap.dispose();
			farMap.dispose();
			grassAtlas.dispose();
		},
	};
}
export type Grass = ReturnType<typeof createGrass>;
