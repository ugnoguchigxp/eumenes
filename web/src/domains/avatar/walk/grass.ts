import {
	BufferAttribute,
	BufferGeometry,
	DataTexture,
	DoubleSide,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	NearestFilter,
	RGBAFormat,
	type Scene,
	ShaderMaterial,
	FloatType,
	Vector2,
} from "three";
import { createGrassAtlas } from "./grass-atlas";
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
} from "./grass-shaders";
import { edgeOf } from "./road";
import type { Tile } from "./terrain";

export { grassColour } from "./grass-shaders";

/**
 * Grass round the walker using procedural 4x2 card clusters, forward-shifted 2-ring LOD
 * (near 0..31 m + mid-far 15..78 m), and continuous roadside verge patches out to 82 m.
 */
type Growth = {
	at: number;
	height: number;
	density: number;
	dry: number;
	young: number;
};
const growth: Growth[] = [
	{ at: 0, height: 0.05, density: 0.35, dry: 0.85, young: 0 },
	{ at: 0.45, height: 0.13, density: 0.85, dry: 0.15, young: 1 },
	{ at: 1, height: 0.32, density: 1, dry: 0, young: 0.5 },
	{ at: 1.6, height: 0.55, density: 1, dry: 0.05, young: 0 },
	{ at: 2.2, height: 0.5, density: 1, dry: 0.35, young: 0 },
	{ at: 2.7, height: 0.42, density: 0.9, dry: 0.8, young: 0 },
	{ at: 3.2, height: 0.12, density: 0.45, dry: 1, young: 0 },
	{ at: 3.7, height: 0.05, density: 0.3, dry: 1, young: 0 },
];

/** The grass at `season` (0 to 4 from the start of March), turning smoothly round the year. */
export function grassOf(season: number): Omit<Growth, "at"> {
	const s = ((season % 4) + 4) % 4;
	let i = growth.length - 1;
	while (i > 0 && growth[i]!.at > s) i--;
	const a = growth[i]!;
	const b = growth[(i + 1) % growth.length]!;
	const span = (b.at - a.at + 4) % 4 || 4;
	const t = (((s - a.at + 4) % 4) / span) as number;
	const e = t * t * (3 - 2 * t);
	const mix = (x: number, y: number) => x + (y - x) * e;
	return {
		height: mix(a.height, b.height),
		density: mix(a.density, b.density),
		dry: mix(a.dry, b.dry),
		young: mix(a.young, b.young),
	};
}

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
	geometry.setAttribute("aCard", new BufferAttribute(new Float32Array(card), 4));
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
	geometry.setAttribute("position", baseCluster.getAttribute("position").clone());
	geometry.setAttribute("aCard", baseCluster.getAttribute("aCard").clone());
	geometry.setIndex(baseCluster.getIndex()!.clone());
	geometry.setAttribute("aOffset", new InstancedBufferAttribute(offsets, 2));
	geometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 1));
	geometry.instanceCount = count;
	return { geometry, spacing };
}

function fillMap(
	table: Float32Array,
	map: DataTexture,
	cellSize: number,
	cx: number,
	cz: number,
	tileAt: (i: number, j: number) => Tile | undefined,
	size: number,
	clearRight: number,
	clearLeft: number,
) {
	const snap = Math.max(4, cellSize * 6);
	const ox = Math.round(cx / snap) * snap - (MAP_CELLS * cellSize) / 2;
	const oz = Math.round(cz / snap) * snap - (MAP_CELLS * cellSize) / 2;
	let lacking = 0;
	for (let b = 0; b < MAP_CELLS; b++) {
		for (let a = 0; a < MAP_CELLS; a++) {
			const wx = ox + (a + 0.5) * cellSize;
			const wz = oz + (b + 0.5) * cellSize;
			const i = Math.floor(wx / size);
			const j = Math.floor(wz / size);
			const tile = tileAt(i, j);
			const k = (b * MAP_CELLS + a) * 4;
			if (!tile) {
				table.fill(0, k, k + 4);
				lacking++;
				continue;
			}
			const cells = Math.round(Math.sqrt(tile.position.length / 3)) - 1;
			const step = size / cells;
			const fa = (wx - i * size) / step;
			const fb = (wz - j * size) / step;
			const ca = Math.min(cells - 1, Math.floor(fa));
			const cb = Math.min(cells - 1, Math.floor(fb));
			const ta = fa - ca;
			const tb = fb - cb;
			const v = cb * (cells + 1) + ca;
			const w00 = (1 - ta) * (1 - tb);
			const w10 = ta * (1 - tb);
			const w01 = (1 - ta) * tb;
			const w11 = ta * tb;
			const v10 = v + 1;
			const v01 = v + cells + 1;
			const v11 = v + cells + 2;
			const { position, normal, info } = tile;
			const h =
				position[v * 3 + 1]! * w00 +
				position[v10 * 3 + 1]! * w10 +
				position[v01 * 3 + 1]! * w01 +
				position[v11 * 3 + 1]! * w11;
			const up =
				normal[v * 3 + 1]! * w00 +
				normal[v10 * 3 + 1]! * w10 +
				normal[v01 * 3 + 1]! * w01 +
				normal[v11 * 3 + 1]! * w11;
			const mean = (o: number) =>
				info[v * 4 + o]! * w00 +
				info[v10 * 4 + o]! * w10 +
				info[v01 * 4 + o]! * w01 +
				info[v11 * 4 + o]! * w11;
			const road = mean(0);
			const woods = mean(1);
			const cut = mean(2);
			const sea = mean(3);
			const right =
				tile.side[v]! * w00 +
					tile.side[v10]! * w10 +
					tile.side[v01]! * w01 +
					tile.side[v11]! * w11 >=
				0;
			const clear = right ? clearRight : clearLeft;
			const grows =
				road > clear &&
				up > 0.78 &&
				!(Math.abs(cut) > 0.6 && up < 0.88 && road < 26) &&
				h > 1.6 &&
				sea < 0.5
					? 1
					: 0;
			table[k] = h;
			table[k + 1] = road;
			table[k + 2] = Math.min(1, woods);
			table[k + 3] = grows;
		}
	}
	map.needsUpdate = true;
	return { ox, oz, lacking };
}

function makeMapTexture(table: Float32Array) {
	const map = new DataTexture(table, MAP_CELLS, MAP_CELLS, RGBAFormat, FloatType);
	map.magFilter = NearestFilter;
	map.minFilter = NearestFilter;
	map.needsUpdate = true;
	return map;
}

const foldTo = (v: number, period: number) => ((v % period) + period) % period;

export function createGrass(
	scene: Scene,
	shared: Record<string, { value: unknown }>,
) {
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
		...shared,
		uGrassAtlas: { value: grassAtlas },
		uEye: { value: new Vector2() },
		uForward: { value: new Vector2(1, 0) },
		uGrassHeight: { value: 0.3 },
		uGrassDensity: { value: 1 },
		uSeason: { value: 1 },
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
		vertexShader: grassVertex,
		fragmentShader: grassFragment,
		side: DoubleSide,
		alphaToCoverage: true,
	};
	const nearMat = new ShaderMaterial({ uniforms: nearUniforms, ...matOpts });
	const farMat = new ShaderMaterial({
		uniforms: farUniforms,
		...matOpts,
		defines: { FAR_RING: "1" },
	});
	const weedMat = new ShaderMaterial({
		uniforms: growing,
		...matOpts,
		defines: { PLACED: "1" },
	});

	const nearMesh = new Mesh(nearField.geometry, nearMat);
	const farMesh = new Mesh(farField.geometry, farMat);
	nearMesh.frustumCulled = false;
	farMesh.frustumCulled = false;
	scene.add(nearMesh, farMesh);

	const clearRight = edgeOf(1) + 0.25;
	const clearLeft = edgeOf(-1) + 0.4;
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
		update(
			x: number,
			z: number,
			baseX: number,
			baseZ: number,
			forwardX: number,
			forwardZ: number,
			season: number,
			tileAt: (i: number, j: number) => Tile | undefined,
			size: number,
		) {
			const fl = Math.hypot(forwardX, forwardZ) || 1;
			const fx = forwardX / fl;
			const fz = forwardZ / fl;
			const ncx = x + fx * NEAR_SHIFT;
			const ncz = z + fz * NEAR_SHIFT;
			const fcx = x + fx * FAR_SHIFT;
			const fcz = z + fz * FAR_SHIFT;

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

			const grown = grassOf(season);
			growing.uGrassHeight.value = grown.height;
			growing.uGrassDensity.value = grown.density;
			growing.uSeason.value = ((season % 4) + 4) % 4;
			shared.uGrassDry!.value = grown.dry;
			shared.uGrassYoung!.value = grown.young;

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
					tileAt,
					size,
					clearRight,
					clearLeft,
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
				const res = fillMap(
					farTable,
					farMap,
					FAR_MAP_CELL,
					fcx,
					fcz,
					tileAt,
					size,
					clearRight,
					clearLeft,
				);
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
		weeds(place: Float32Array, where: Float32Array) {
			if (!where.length) return undefined;
			const weeds = new InstancedBufferGeometry();
			weeds.setAttribute("position", nearBase.getAttribute("position").clone());
			weeds.setAttribute("aCard", nearBase.getAttribute("aCard").clone());
			weeds.setIndex(nearBase.getIndex()!.clone());
			weeds.setAttribute("aPlace", new InstancedBufferAttribute(place, 4));
			weeds.setAttribute("aWhere", new InstancedBufferAttribute(where, 1));
			weeds.instanceCount = where.length;
			const mesh = new Mesh(weeds, weedMat);
			mesh.frustumCulled = false;
			return mesh;
		},
		dispose() {
			scene.remove(nearMesh, farMesh);
			nearBase.dispose();
			farBase.dispose();
			nearField.geometry.dispose();
			farField.geometry.dispose();
			nearMat.dispose();
			farMat.dispose();
			weedMat.dispose();
			nearMap.dispose();
			farMap.dispose();
			grassAtlas.dispose();
		},
	};
}
export type Grass = ReturnType<typeof createGrass>;
