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
	Vector3,
	Vector4,
	type Scene,
} from "three";
import type { createSceneRange } from "../mountains/three";
import type { Dive } from "./dive";
import { groundValues } from "./ground";
import { hullDepth, hullWidth, type ShapeName } from "./parts";
import { moveMovers, moverLayer, type Lit } from "./scene-layers";
import { groundShaders } from "./shaders/ground";
import { depthOnly, partShaders } from "./shaders/parts";
import { finerGeometries } from "./shapes";
import { growingShapes } from "./growth/forms";
import type { PictureStock } from "./growth/cards";
import type { GrowthShape, Site, Tile } from "./growth/kinds";
import {
	createPartLayer,
	packParts,
	type PartChunk,
} from "./growth/parts-layer";
import { gardenHaunts, siteOf } from "./growth/site";
import { buildTile, TILE } from "./growth/tile";
import { createTufts, type TuftChunk, type Tufts } from "./growth/tufts-layer";
import { buildSight, type Build } from "./sights";

/** The floor's coarse grid: metres a side of a cell, and how many a side. The fine one lies in a hole in it. */
const STEP = 1.6;
const CELLS = 200;
/** The fine grid is this many of the coarse one's cells wide, each cut into this many a side. */
const FINE = 60;
const CUT = 3;
/** The hole is a cell narrower all round than the fine grid, whose rim goes down under the coarse one. */
const HOLE = FINE - 2;
/** Tiles each way of the one under the eye. */
const AROUND = 2;
/** The eye goes on so many metres before what is near and what is far are told apart again. */
const RESPLIT = 8;

type SceneRange = ReturnType<typeof createSceneRange>;
/** What one tile, or the sight, has on it, packed for the two layers that draw it. */
type Chunk = { parts: PartChunk; tufts: TuftChunk | undefined };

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

/**
 * `shapes`, each with what the parts' shader reads of every corner: how it is shaded (what grows)
 * and how open it lies (stones). Nothing for the shapes that have no say.
 */
function whole<T extends Record<string, BufferGeometry>>(shapes: T) {
	for (const shape of Object.values(shapes))
		for (const [name, width] of [
			["aShade", 3],
			["aOpen", 1],
		] as const)
			if (!shape.getAttribute(name))
				shape.setAttribute(
					name,
					new Float32BufferAttribute(
						shape.getAttribute("position").count * width,
						width,
					),
				);
	return shapes;
}

/** The unit shapes of what is built, all at once: what grows takes longer and is made after. */
function builtShapes(): Record<
	Exclude<ShapeName, GrowthShape>,
	BufferGeometry
> {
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
	return whole({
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
	});
}

/** The floor of the sea, the sight that stands on it and the small things on the way there. */
export function createSeaFloor(
	scene: Scene,
	casters: Scene,
	shared: Lit,
	hills: SceneRange,
) {
	// What grows joins them in `grow`.
	const shapes = builtShapes() as Record<ShapeName, BufferGeometry>;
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

	const layer = createPartLayer(scene, casters, shapes, {
		solid,
		glass,
		shadow,
	});

	const { movers, moverGeometry } = moverLayer(scene, shapes, solid);

	/** The cards of soft growth, once their pictures are drawn. */
	let tufts: Tufts | undefined;
	const chunkOf = (grown: Tile, ofSight: boolean): Chunk => ({
		parts: packParts(grown.parts, ofSight),
		tufts: tufts?.pack(grown.tufts),
	});

	let sight: { dive: Dive; build: Build; site: Site; chunk: Chunk } | undefined;
	/** The tiles round the eye, by their place, and the dive each was made for. */
	const tiles = new Map<string, { dive: Dive; chunk: Chunk }>();
	/** Where the eye was at the last picture, and where near and far were last told apart. */
	const last = new Vector3(Number.POSITIVE_INFINITY, 0, 0);
	const split = new Vector3();
	/** Whether what is shown has changed since the meshes were filled; whether with tiles. */
	let stale = true;
	let tiled = false;
	let made = 0;

	function use(dive: Dive) {
		// (By the dive itself: chosen anew before it is shown, another has the same number.)
		if (sight?.dive === dive) return sight;
		const build = buildSight(dive.sight);
		const site = siteOf(dive, build.parts);
		// The fish of its gardens live as the sight's own do.
		build.haunts.push(...gardenHaunts(site));
		sight = { dive, build, site, chunk: chunkOf(build, true) };
		stale = true;
		groundValues(dive.floor).forEach((values, i) => {
			for (const name of [
				"uGround0",
				"uGround1",
				"uGround2",
				"uGround3",
			] as const)
				ground[name].value[i]!.fromArray(values[name]);
		});
		ground.uSeed.value = dive.floor.to.seed;
		return sight;
	}

	/**
	 * Keeps the tiles round the eye: those left behind are dropped, and of those not yet made for
	 * this dive the nearest is made, or with `all` every one. Until it is made again, a tile of the
	 * dive before goes on standing. Returns how many are still to be made.
	 */
	function updateTiles(site: Site, x: number, z: number, all: boolean) {
		const ix = Math.floor(x / TILE);
		const iz = Math.floor(z / TILE);
		const wanted = new Set<string>();
		const missing: { key: string; x: number; z: number; far: number }[] = [];
		for (let dx = -AROUND; dx <= AROUND; dx++)
			for (let dz = -AROUND; dz <= AROUND; dz++) {
				const [tx, tz] = [ix + dx, iz + dz];
				const key = `${tx},${tz}`;
				wanted.add(key);
				const have = tiles.get(key);
				if (have?.dive === site.dive) continue;
				const far = Math.hypot((tx + 0.5) * TILE - x, (tz + 0.5) * TILE - z);
				// Bare ground is filled before what stands for now is made anew.
				missing.push({ key, x: tx, z: tz, far: far + (have ? 1e4 : 0) });
			}
		for (const key of tiles.keys())
			if (!wanted.has(key)) {
				tiles.delete(key);
				stale = true;
			}
		missing.sort((a, b) => a.far - b.far);
		const now = all ? missing : missing.slice(0, 1);
		for (const tile of now) {
			const grown = buildTile(site, tile.x, tile.z);
			tiles.set(tile.key, { dive: site.dive, chunk: chunkOf(grown, false) });
			made++;
			stale = true;
		}
		return missing.length - now.length;
	}

	/** Fills the meshes anew from the sight and, with `close`, the tiles: the nearest of them first. */
	function fill(chunk: Chunk, eye: Vector3, close: boolean) {
		const far = (key: string) => {
			const [x, z] = key.split(",").map(Number);
			return Math.hypot((x! + 0.5) * TILE - eye.x, (z! + 0.5) * TILE - eye.z);
		};
		const near = close
			? [...tiles]
					.map(([key, tile]) => ({ tile, far: far(key) }))
					.sort((a, b) => a.far - b.far)
					.map(({ tile }) => tile.chunk)
			: [];
		const shown = [chunk, ...near];
		layer.fill(
			shown.map((each) => each.parts),
			eye,
		);
		tufts?.fill(
			shown.flatMap((each) => each.tufts ?? []),
			eye,
			RESPLIT,
		);
		split.copy(eye);
		tiled = close;
		stale = false;
	}

	return {
		/** Makes the shapes of what grows, a step at a time: before the floor is first shown. */
		*grow() {
			Object.assign(shapes, whole(yield* growingShapes()));
		},
		/** Takes the pictures of the soft growth: before the first picture of the scene. */
		plant(pictures: PictureStock) {
			tufts = createTufts(scene, shared, pictures);
		},
		/** The sight of the dive, built when it is first asked for. */
		use: (dive: Dive) => use(dive).build,
		/**
		 * Builds the sight and the tiles round (x, z), a step at a time: what the first picture
		 * would else do all at once.
		 */
		*lay(dive: Dive, x: number, z: number) {
			const { site } = use(dive);
			do yield;
			while (updateTiles(site, x, z, false));
		},
		/**
		 * Shows the floor and the sight round the eye when they are `near`, and the small things on
		 * the way when it is `close` above them. All that is wanted of them is made at once for a
		 * `still` picture, at the first one and after a jump; else one tile a picture.
		 */
		show(
			dive: Dive,
			eye: Vector3,
			near: boolean,
			close: boolean,
			time: number,
			still: boolean,
		) {
			const { build, site, chunk } = use(dive);
			for (const floor of floors) floor.visible = near;
			gridAt.value.set(
				Math.round(eye.x / STEP) * STEP,
				Math.round(eye.z / STEP) * STEP,
			);
			if (near) hills.aim(dive.floor.layout, eye.x, eye.z, 0, 0);
			const all = still || eye.distanceTo(last) > TILE;
			last.copy(eye);
			if (near && close) updateTiles(site, eye.x, eye.z, all);
			if (near && (stale || close !== tiled || eye.distanceTo(split) > RESPLIT))
				fill(chunk, eye, close);
			layer.visible = near;
			if (tufts) tufts.visible = near;
			movers.visible = near;
			if (near) moveMovers(movers, moverGeometry, build, time);
		},
		/** Parts of the sight, tiles held and made so far, and what is drawn of them. */
		get counts() {
			const { parts: drawn, shades, triangles, remade } = layer.counts;
			const cards = tufts?.counts;
			return {
				parts: sight?.build.parts.length ?? 0,
				tiles: tiles.size,
				made,
				drawn,
				shades,
				tufts: cards?.tufts ?? 0,
				triangles: triangles + (cards?.triangles ?? 0),
				remade: remade + (cards?.remade ?? 0),
			};
		},
		dispose() {
			layer.dispose();
			tufts?.dispose();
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
