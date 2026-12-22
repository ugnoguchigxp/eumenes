import {
	BoxGeometry,
	BufferGeometry,
	ConeGeometry,
	CylinderGeometry,
	DoubleSide,
	Float32BufferAttribute,
	LatheGeometry,
	Mesh,
	PlaneGeometry,
	ShaderMaterial,
	SphereGeometry,
	Vector2,
	Vector4,
	type InstancedMesh,
	type Scene,
	type Vector3,
} from "three";
import type { createSceneRange } from "../mountains/three";
import type { Dive } from "./dive";
import { groundValues } from "./ground";
import { hullDepth, hullWidth, type Part, type ShapeName } from "./parts";
import {
	dropParts,
	meshParts,
	moveMovers,
	moverLayer,
	shadowOf,
	type Lit,
} from "./scene-layers";
import { groundShaders } from "./shaders/ground";
import { depthOnly, partShaders } from "./shaders/parts";
import { finerGeometries } from "./shapes";
import { buildSight, buildTile, TILE, type Build } from "./sights";

/** The floor's coarse grid: metres a side of a cell, and how many a side. The fine one lies in a hole in it. */
const STEP = 1.6;
const CELLS = 200;
/** The fine grid is this many of the coarse one's cells wide, each cut into this many a side. */
const FINE = 60;
const CUT = 3;
/** The hole is a cell narrower all round than the fine grid, whose rim goes down under the coarse one. */
const HOLE = FINE - 2;

type SceneRange = ReturnType<typeof createSceneRange>;

/**
 * A ship's hull: 1 long (bow at +x), 1 wide, 1 deep, keel at 0, deck at 1, closed all round.
 * `from` and `to` take a stretch of it (shares of its length, stern 0, bow 1), stretched to 1
 * long and closed flat where it is cut: the two halves of a ship broken in two.
 */
function hullGeometry(from = 0, to = 1) {
	const rings = Math.round(60 * (to - from));
	const around = 16;
	const positions: number[] = [];
	const index: number[] = [];
	for (let i = 0; i <= rings; i++) {
		const t = from + (i / rings) * (to - from);
		// The stem rakes forward from the keel to the deck.
		const rake = 0.035 * Math.max(0, (t - 0.9) / 0.1);
		for (let j = 0; j <= around; j++) {
			const u = (j / around) * 2 - 1;
			const a = (u * Math.PI) / 2;
			const y = 1 - hullDepth(t) * Math.cos(a) ** 0.7;
			positions.push(
				(t - from) / (to - from) - 0.5 - rake * (1 - y),
				y,
				hullWidth(t) * Math.sin(a),
			);
		}
	}
	for (let i = 0; i < rings; i++)
		for (let j = 0; j < around; j++) {
			const a = i * (around + 1) + j;
			const b = a + around + 1;
			index.push(a, b, a + 1, b, b + 1, a + 1);
		}
	// The deck, and the flat stern.
	for (let i = 0; i < rings; i++) {
		const l0 = i * (around + 1);
		const r0 = l0 + around;
		const l1 = l0 + around + 1;
		const r1 = l1 + around;
		index.push(l0, r0, l1, r0, r1, l1);
	}
	for (let j = 1; j < around; j++) index.push(0, j + 1, j);
	// And the bow end, flat where the hull is cut.
	const last = rings * (around + 1);
	for (let j = 1; j < around; j++) index.push(last, last + j, last + j + 1);
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
	geometry.setIndex(index);
	const flat = geometry.toNonIndexed();
	flat.computeVertexNormals();
	geometry.dispose();
	return flat;
}

/** The coarse grid, and the fine one in the middle of it. */
function gridGeometries() {
	const coarse = new PlaneGeometry(
		CELLS * STEP,
		CELLS * STEP,
		CELLS,
		CELLS,
	).rotateX(-Math.PI / 2);
	const index = coarse.getIndex()!.array;
	const kept: number[] = [];
	const [from, to] = [(CELLS - HOLE) / 2, (CELLS + HOLE) / 2];
	for (let j = 0; j < CELLS; j++)
		for (let i = 0; i < CELLS; i++) {
			if (i >= from && i < to && j >= from && j < to) continue;
			const at = (j * CELLS + i) * 6;
			for (let k = 0; k < 6; k++) kept.push(index[at + k]!);
		}
	coarse.setIndex(kept);
	const fine = new PlaneGeometry(
		FINE * STEP,
		FINE * STEP,
		FINE * CUT,
		FINE * CUT,
	).rotateX(-Math.PI / 2);
	return { coarse, fine };
}

function shapeGeometries(): Record<ShapeName, BufferGeometry> {
	const lens: Vector2[] = [];
	for (let k = 0; k <= 16; k++) {
		const a = -Math.PI / 2 + (k / 16) * Math.PI;
		const r = 0.5 * Math.cos(a);
		lens.push(
			new Vector2(
				Math.max(r, 1e-3),
				0.5 * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 1.4,
			),
		);
	}
	return {
		box: new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
		cylinder: new CylinderGeometry(0.5, 0.5, 1, 16, 1).translate(0, 0.5, 0),
		ball: new SphereGeometry(0.5, 16, 10),
		dome: new SphereGeometry(0.5, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2),
		cone: new ConeGeometry(0.5, 1, 16).translate(0, 0.5, 0),
		hull: hullGeometry(),
		hullAft: hullGeometry(0, 0.5),
		hullFore: hullGeometry(0.5, 1),
		disc: new LatheGeometry(lens, 40),
		...finerGeometries(),
	};
}

/** The floor of the sea, the sight that stands on it and the small things on the way there. */
export function createSeaFloor(
	scene: Scene,
	casters: Scene,
	shared: Lit,
	hills: SceneRange,
) {
	const shapes = shapeGeometries();
	const two = () => ({ value: [new Vector4(), new Vector4()] });
	const ground = {
		uGround0: two(),
		uGround1: two(),
		uGround2: two(),
		uGround3: two(),
		uSeed: { value: 0 },
	};
	const gridAt = { value: new Vector2() };
	const grids = gridGeometries();
	const floors = (["fine", "coarse"] as const).map((which) => {
		const floor = new Mesh(
			grids[which],
			new ShaderMaterial({
				uniforms: {
					...shared,
					...ground,
					...hills.uniforms,
					uGridAt: gridAt,
					uGrid: {
						value:
							which === "fine"
								? new Vector2(STEP / CUT, (FINE * STEP) / 2 - 0.1)
								: new Vector2(STEP, 0),
					},
				},
				vertexShader: groundShaders.vertex,
				fragmentShader: groundShaders.fragment,
			}),
		);
		floor.frustumCulled = false;
		// After the things that stand on it, which hide much of it.
		floor.renderOrder = which === "fine" ? 0.5 : 0.6;
		scene.add(floor);
		return floor;
	});

	const partUniforms = (glass: boolean) => ({
		...shared,
		uGlass: { value: glass ? 1 : 0 },
	});
	const solid = new ShaderMaterial({
		uniforms: partUniforms(false),
		vertexShader: partShaders.vertex,
		fragmentShader: partShaders.fragment,
		side: DoubleSide,
	});
	const glass = new ShaderMaterial({
		uniforms: partUniforms(true),
		vertexShader: partShaders.vertex,
		fragmentShader: partShaders.fragment,
		side: DoubleSide,
		transparent: true,
		depthWrite: false,
	});

	const shadow = new ShaderMaterial({
		uniforms: shared,
		vertexShader: partShaders.vertex,
		fragmentShader: depthOnly,
		side: DoubleSide,
	});

	const partMeshes = (parts: readonly Part[]) =>
		meshParts(scene, casters, shapes, { solid, glass, shadow }, parts);
	const dropMeshes = (meshes: InstancedMesh[]) => dropParts(scene, meshes);

	const { movers, moverGeometry } = moverLayer(scene, shapes, solid);

	let sight:
		{ index: number; build: Build; meshes: InstancedMesh[] } | undefined;
	const tiles = new Map<string, Part[]>();
	let tileKey = "";
	let scatter: InstancedMesh[] = [];

	function use(dive: Dive) {
		if (sight?.index === dive.index) return sight;
		if (sight) dropMeshes(sight.meshes);
		dropMeshes(scatter);
		scatter = [];
		tiles.clear();
		tileKey = "";
		const build = buildSight(dive.sight);
		sight = { index: dive.index, build, meshes: partMeshes(build.parts) };
		groundValues(dive.floor).forEach((values, i) => {
			for (const name of ["uGround0", "uGround1", "uGround2", "uGround3"] as const)
				ground[name].value[i]!.fromArray(values[name]);
		});
		ground.uSeed.value = dive.floor.to.seed;
		return sight;
	}

	function updateTiles(dive: Dive, x: number, z: number, near: boolean) {
		const ix = Math.floor(x / TILE);
		const iz = Math.floor(z / TILE);
		const key = near ? `${ix},${iz}` : "";
		if (key === tileKey) return;
		tileKey = key;
		dropMeshes(scatter);
		scatter = [];
		if (!near) return;
		const all: Part[] = [];
		const keep = new Set<string>();
		for (let dx = -2; dx <= 2; dx++)
			for (let dz = -2; dz <= 2; dz++) {
				const k = `${ix + dx},${iz + dz}`;
				keep.add(k);
				let parts = tiles.get(k);
				if (!parts) {
					parts = buildTile(dive.floor, ix + dx, iz + dz);
					tiles.set(k, parts);
				}
				all.push(...parts);
			}
		for (const k of tiles.keys()) if (!keep.has(k)) tiles.delete(k);
		scatter = partMeshes(all);
	}

	return {
		/** The sight of the dive, built when it is first asked for. */
		use: (dive: Dive) => use(dive).build,
		/**
		 * Shows the floor and the sight round the eye when they are `near`, and the small things on
		 * the way when it is `close` above them.
		 */
		show(
			dive: Dive,
			eye: Vector3,
			near: boolean,
			close: boolean,
			time: number,
		) {
			const { build, meshes } = use(dive);
			for (const floor of floors) floor.visible = near;
			gridAt.value.set(
				Math.round(eye.x / STEP) * STEP,
				Math.round(eye.z / STEP) * STEP,
			);
			if (near) hills.aim(dive.floor.layout, eye.x, eye.z, 0, 0);
			for (const mesh of meshes) {
				mesh.visible = near;
				const cast = shadowOf(mesh);
				if (cast) cast.visible = near;
			}
			updateTiles(dive, eye.x, eye.z, close);
			movers.visible = near;
			if (near) moveMovers(movers, moverGeometry, build, time);
		},
		/** How many parts and tiles are in use. */
		get counts() {
			return { parts: sight?.build.parts.length ?? 0, tiles: tiles.size };
		},
		dispose() {
			if (sight) dropMeshes(sight.meshes);
			dropMeshes(scatter);
			for (const shape of Object.values(shapes)) shape.dispose();
			moverGeometry.dispose();
			movers.dispose();
			for (const grid of Object.values(grids)) grid.dispose();
			for (const floor of floors) (floor.material as ShaderMaterial).dispose();
			solid.dispose();
			glass.dispose();
			shadow.dispose();
		},
	};
}
