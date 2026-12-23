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
import type { createSceneRange } from "../../parts/mountains/three";
import type { Dive } from "./dive";
import { goesOn, nextOf, poseAt } from "./journey";
import { groundValues } from "./ground";
import { hullDepth, hullWidth, type ShapeName } from "./parts";
import { moveMovers, moverLayer, type Lit } from "./scene-layers";
import { groundShaders } from "./shaders/ground";
import { depthOnly, partShaders } from "./shaders/parts";
import { finerGeometries } from "./shapes";
import { rockShapes } from "./growth/forms";
import {
	TILE,
	type ModelledShape,
	type RockShape,
	type Site,
	type Tile,
} from "./growth/kinds";
import { loadModelled } from "./growth/modelled";
import {
	createPartLayer,
	packParts,
	type PartChunk,
} from "./growth/parts-layer";
import { growGarden } from "./growth/garden-grow";
import { gardenHaunts, siteOf } from "./growth/site";
import { readPictures } from "./growth/pictures";
import { buildTile } from "./growth/tile";
import { createTufts, type TuftChunk, type Tufts } from "./growth/tufts-layer";
import { buildSight, type Build } from "./sights";
import { inTurns } from "./turns";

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
/** What one dive's sight is, what decides the growth along it, and the sight packed. */
type Laid = { build: Build; site: Site; chunk: Chunk };
/**
 * Where the tiles pass from one dive's to the next's: the line across the way where the one ends
 * and the other begins, and the direction from it into the later one's side.
 */
type Seam = {
	before: Dive;
	after: Dive;
	x: number;
	z: number;
	ux: number;
	uz: number;
};

/** The seam between two dives, if the one floor goes on between them. */
function seamOf(before: Dive, after: Dive): Seam | undefined {
	if (!goesOn(before, after)) return undefined;
	const { x, z, heading } = poseAt(after, after.start);
	return {
		before,
		after,
		x,
		z,
		ux: Math.cos(heading),
		uz: Math.sin(heading),
	};
}

/** The dive whose rules make the tile at (ix, iz) while `dive` is under way. */
function ownerOf(seam: Seam | undefined, dive: Dive, ix: number, iz: number) {
	if (!seam) return dive;
	const past =
		((ix + 0.5) * TILE - seam.x) * seam.ux +
		((iz + 0.5) * TILE - seam.z) * seam.uz;
	return past > 0 ? seam.after : seam.before;
}

/**
 * A dive's sight, what decides its growth and its gardens: a step at a time. What grows also keeps
 * off the sight `passed` on the way to it, whose end reaches past the seam.
 */
function* preparing(dive: Dive, passed?: Build) {
	const build = buildSight(dive.sight);
	yield;
	const site = siteOf(
		dive,
		passed ? [...build.parts, ...passed.parts] : build.parts,
	);
	yield;
	// (Kept once grown: the tiles then only take their share.)
	for (const garden of site.gardens) {
		growGarden(site, garden);
		yield;
	}
	// The fish of its gardens live as the sight's own do.
	build.haunts.push(...gardenHaunts(site));
	return { build, site };
}

/** What each dive's tiles are laid from, made ahead a step at a time and kept while the dive is. */
function createLaying(pack: (build: Build) => Chunk) {
	const made = new WeakMap<Dive, Laid>();
	const making = new WeakMap<Dive, ReturnType<typeof preparing>>();
	/** Takes one step in the making, or with `whole` all that are left; returns it once made. */
	function step(dive: Dive, whole: boolean, passed?: Build): Laid | undefined {
		let laid = made.get(dive);
		if (laid) return laid;
		const work = making.get(dive) ?? preparing(dive, passed);
		making.set(dive, work);
		let at = work.next();
		while (whole && !at.done) at = work.next();
		if (!at.done) return undefined;
		laid = { ...at.value, chunk: pack(at.value.build) };
		made.set(dive, laid);
		return laid;
	}
	return {
		step,
		now: (dive: Dive) => step(dive, true)!,
		ifMade: (dive: Dive) => made.get(dive),
	};
}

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
 * `shapes`, each with what the parts' shader reads of every corner: how it is shaded (outcrops,
 * chimneys) and how open it lies (stones). Nothing for the shapes that have no say.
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

/** The unit shapes of what is built, all at once: stone takes longer and is made after. */
function builtShapes(): Record<
	Exclude<ShapeName, RockShape | ModelledShape>,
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

/** The ground itself: two grids that go along under the eye. */
function createGround(scene: Scene, shared: Lit, hills: SceneRange) {
	const two = () => ({ value: [new Vector4(), new Vector4()] });
	const uniforms = {
		uGround0: two(),
		uGround1: two(),
		uGround2: two(),
		uGround3: two(),
		uSeed: { value: 0 },
	};
	const gridAt = { value: new Vector2() };
	const grids = gridGeometries();
	const meshes = (["fine", "coarse"] as const).map((which) => {
		const mesh = new Mesh(
			grids[which],
			new ShaderMaterial({
				uniforms: {
					...shared,
					...uniforms,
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
		mesh.frustumCulled = false;
		// After the things that stand on it, which hide much of it.
		mesh.renderOrder = which === "fine" ? 0.5 : 0.6;
		scene.add(mesh);
		return mesh;
	});
	/** The dive whose floor is drawn. */
	let lying: Dive | undefined;
	return {
		/** Has the floor of `dive` drawn. */
		lie(dive: Dive) {
			if (lying === dive) return;
			lying = dive;
			groundValues(dive.floor).forEach((values, i) => {
				for (const name of [
					"uGround0",
					"uGround1",
					"uGround2",
					"uGround3",
				] as const)
					uniforms[name].value[i]!.fromArray(values[name]);
			});
			uniforms.uSeed.value = dive.floor.to.seed;
		},
		/** Puts the grids under the eye, seen when it is `near` the floor. */
		show(eye: Vector3, near: boolean) {
			for (const mesh of meshes) mesh.visible = near;
			gridAt.value.set(
				Math.round(eye.x / STEP) * STEP,
				Math.round(eye.z / STEP) * STEP,
			);
		},
		dispose() {
			for (const grid of Object.values(grids)) grid.dispose();
			for (const mesh of meshes) (mesh.material as ShaderMaterial).dispose();
		},
	};
}

/** The floor of the sea, the sight that stands on it and the small things on the way there. */
export function createSeaFloor(
	scene: Scene,
	casters: Scene,
	shared: Lit,
	hills: SceneRange,
) {
	// Stone joins them in `load`.
	const shapes = builtShapes() as Record<
		Exclude<ShapeName, ModelledShape>,
		BufferGeometry
	>;
	const ground = createGround(scene, shared, hills);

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

	/** The cards of soft growth, once their pictures are read. */
	let tufts: Tufts | undefined;
	const chunkOf = (grown: Tile, ofSight: boolean): Chunk => ({
		parts: packParts(grown.parts, ofSight),
		tufts: tufts?.pack(grown.tufts),
	});

	const laying = createLaying((build) => chunkOf(build, true));
	/** The dive whose sight stands. */
	let current: Dive | undefined;
	let seam: Seam | undefined;
	/** The sight passed, while what of it lies past the seam may still be in view. */
	let behind: Chunk | undefined;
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
		const laid = laying.now(dive);
		// (By the dive itself: chosen anew before it is shown, another has the same number.)
		if (current !== dive) {
			current = dive;
			stale = true;
		}
		return laid;
	}

	/**
	 * Keeps the seam with the dive to come, and makes ready what that one is laid from; past a
	 * seam, keeps the sight left behind until the eye is as far from there as the tiles reach.
	 */
	function follow(dive: Dive, eye: Vector3) {
		const next = nextOf(dive);
		if (next) {
			seam = seamOf(dive, next);
			laying.step(next, false, seam && laying.ifMade(dive)?.build);
			// The seam just passed goes on, and one with a dive being chosen anew.
		} else if (seam?.after !== dive && seam?.before !== dive) seam = undefined;
		const left =
			seam?.after === dive &&
			Math.hypot(eye.x - seam.x, eye.z - seam.z) < (AROUND + 1) * TILE
				? laying.ifMade(seam.before)?.chunk
				: undefined;
		if (left !== behind) stale = true;
		behind = left;
	}

	/**
	 * Keeps the tiles round the eye while `dive` is under way: those left behind are dropped, and of
	 * those not yet made by the rules of the dive that has them the nearest is made, or with `all`
	 * every one. Until it is made again, a tile of another dive goes on standing. Returns how many
	 * are still to be made.
	 */
	function updateTiles(dive: Dive, x: number, z: number, all: boolean) {
		const ix = Math.floor(x / TILE);
		const iz = Math.floor(z / TILE);
		const wanted = new Set<string>();
		const missing: {
			key: string;
			x: number;
			z: number;
			far: number;
			dive: Dive;
			site: Site;
		}[] = [];
		for (let dx = -AROUND; dx <= AROUND; dx++)
			for (let dz = -AROUND; dz <= AROUND; dz++) {
				const [tx, tz] = [ix + dx, iz + dz];
				const key = `${tx},${tz}`;
				wanted.add(key);
				const owner = ownerOf(seam, dive, tx, tz);
				const have = tiles.get(key);
				if (have?.dive === owner) continue;
				// Not made ready yet: what stands goes on, or the ground waits a moment.
				const laid = all ? laying.now(owner) : laying.ifMade(owner);
				if (!laid) continue;
				const far = Math.hypot((tx + 0.5) * TILE - x, (tz + 0.5) * TILE - z);
				missing.push({
					key,
					x: tx,
					z: tz,
					// Bare ground is filled before what stands for now is made anew.
					far: far + (have ? 1e4 : 0),
					dive: owner,
					site: laid.site,
				});
			}
		for (const key of tiles.keys())
			if (!wanted.has(key)) {
				tiles.delete(key);
				stale = true;
			}
		missing.sort((a, b) => a.far - b.far);
		const now = all ? missing : missing.slice(0, 1);
		for (const tile of now) {
			const grown = buildTile(tile.site, tile.x, tile.z);
			tiles.set(tile.key, { dive: tile.dive, chunk: chunkOf(grown, false) });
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
		const shown = [chunk, ...(behind ? [behind] : []), ...near];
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
		/** Makes the shapes of stone and reads what was modelled and the pictures of the soft growth: before the floor is first shown. */
		async load() {
			const [rocks, modelled, pictures] = await Promise.all([
				inTurns(rockShapes()),
				loadModelled(shared),
				readPictures(),
			]);
			Object.assign(shapes, whole(rocks));
			layer.add(modelled);
			tufts = pictures && createTufts(scene, shared, pictures);
		},
		/** The sight of the dive, built when it is first asked for. */
		use: (dive: Dive) => use(dive).build,
		/**
		 * Builds the sight and the tiles round (x, z), a step at a time: what the first picture
		 * would else do all at once.
		 */
		*lay(dive: Dive, x: number, z: number) {
			use(dive);
			do yield;
			while (updateTiles(dive, x, z, false));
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
			const { build, chunk } = use(dive);
			follow(dive, eye);
			// The next dive's floor from the moment it is known: behind the seam it is the same as
			// this one's as far as is seen, and what lies past the seam is laid on it.
			ground.lie(seam?.after ?? dive);
			ground.show(eye, near);
			if (near) hills.aim(dive.floor.layout, eye.x, eye.z, 0, 0);
			const all = still || eye.distanceTo(last) > TILE;
			last.copy(eye);
			if (near && close) updateTiles(dive, eye.x, eye.z, all);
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
				parts: (current && laying.ifMade(current)?.build.parts.length) ?? 0,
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
			ground.dispose();
			solid.dispose();
			glass.dispose();
			shadow.dispose();
		},
	};
}
