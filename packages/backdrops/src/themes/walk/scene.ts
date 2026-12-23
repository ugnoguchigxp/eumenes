import {
	BufferAttribute,
	BufferGeometry,
	type Material,
	Matrix4,
	Mesh,
	PerspectiveCamera,
	Scene,
	Vector3,
	WebGLRenderer,
} from "three";
import { createSceneBirds } from "../../parts/birds/three";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import type { TreeKit } from "../../parts/trees/kit";
import { modelOf } from "../../parts/trees/species";
import type { TreeStock } from "../../parts/trees/stock";
import { REACH_MAX } from "../../parts/grass/glsl";
import { createGrass } from "../../parts/grass/three";
import type { ScenePaths } from "../../parts/paths/three";
import { walkHaunt, walkPassage } from "./birds";
import { meadowUnder } from "./meadow";
import { createLooks, WHOLE } from "./looks";
import { STEP, VERGE_END, type Road } from "./road";
import { buildStretch } from "./roadside";
import { createWalkShadows, walkShadowMap } from "./shadows";
import { TREE_STRIDE, buildTile, rings, type Tile } from "./terrain";
import type { Pose } from "./walker";

const FOV = 55;
/** Road points to a drawn stretch. */
const STRETCH = 48;
/** How much road is drawn behind and ahead of the walker, in metres. */
const BEHIND = 160;
const AHEAD = 1700;
/** Road laid beyond the last stretch drawn: what a stretch looks ahead at (rails, lines, signs). */
const LOOKAHEAD = 60;
/** The whole trees are listed again after the walker has gone this far. */
const REFILL = 8;
/** Or turned this far (radians); and trees out of view are left out, but for those this near the view's edge, in metres. */
const RETURN = 0.15;
const ASIDE = 20;
/** The scene's origin is moved to the walker after this many metres, so the numbers stay small. */
const REBASE = 1500;
/** Milliseconds a moving frame may spend making ground. */
const BUDGET = 7;

type Piece = {
	x: number;
	z: number;
	meshes: Mesh[];
	fixture?: Mesh;
	weeds?: Mesh;
};

type TilePiece = Piece & {
	ring: number;
	tile: Tile;
	i: number;
	j: number;
	laid: number;
};

/**
 * Whether the road laid since `piece` was made comes into it: a far tile is made before the road
 * reaches it, and must be shaped again for the road once it does.
 */
function reachedBy(
	road: Road,
	piece: { x: number; z: number; ring: number; laid: number },
) {
	const size = rings[piece.ring]!.size;
	const margin = 40;
	for (let n = Math.ceil(piece.laid / STEP); n <= road.last.s / STEP; n += 5) {
		const p = road.point(n);
		if (
			p &&
			p.x > piece.x - margin &&
			p.x < piece.x + size + margin &&
			p.z > piece.z - margin &&
			p.z < piece.z + size + margin
		)
			return true;
	}
	return false;
}

/**
 * The walk's picture: the sky, the ground in four rings, the sea, the road ahead and what stands
 * by it, the trees (../../parts/trees), and the rain or snow, seen from the walker's
 * eyes. three.js is loaded only for this theme.
 */
export function createWalkScene(
	canvas: HTMLCanvasElement,
	first: Road,
	trees: TreeStock,
) {
	// The road walked, and its land; another when the walk starts again elsewhere (restart).
	let road = first;
	let world = road.world;
	const { renderer, scene, looks, grass } = setUp(canvas, trees);
	const camera = new PerspectiveCamera(FOV, 1, 0.25, 16000);
	camera.rotation.order = "YXZ";
	const {
		mountains,
		shared,
		skyUniforms,
		holes,
		paths,
		fixtureMaterial,
		kit,
		weather,
		sky,
	} = looks;

	const birds = createSceneBirds({
		uniforms: shared,
		passage: walkPassage,
		seed: world.seed,
	});
	scene.add(birds.group);

	let baseX = 0;
	let baseZ = 0;
	const place = (piece: Piece) => {
		for (const mesh of piece.meshes)
			mesh.position.set(piece.x - baseX, 0, piece.z - baseZ);
	};

	// The ground tiles, by ring and place; with their trees for the whole ones near by. `laid`: how
	// far the road was laid when the tile was shaped to it.
	const tiles = new Map<string, TilePiece>();
	/** Counts every tile made or let go, so what depends on them knows when to look again. */
	let tileChanges = 0;
	function makeTile(r: number, i: number, j: number) {
		const ring = rings[r]!;
		const tile = buildTile(world, road, ring, i, j);
		const meshes = looks.meshesOf(tile, r);
		for (const mesh of meshes) scene.add(mesh);
		const piece = {
			x: i * ring.size,
			z: j * ring.size,
			meshes,
			ring: r,
			tile,
			i,
			j,
			laid: road.last.s,
		};
		place(piece);
		tileChanges++;
		return piece;
	}
	function drop(map: Map<string, Piece>, key: string) {
		const piece = map.get(key);
		if (!piece) return;
		for (const mesh of piece.meshes) {
			scene.remove(mesh);
			mesh.geometry.dispose();
		}
		map.delete(key);
		tileChanges++;
	}

	const nearTrees = createNearTrees(kit);

	/** The rings' cells the eye was in, the road's end and the tiles when the ground was last kept. */
	const keptAt: number[] = [];
	let groundDone = false;
	/**
	 * Keeps the tiles of every ring round the eye; makes the missing ones, nearest and finest first;
	 * shapes again the far ones the road has since come into.
	 */
	function keepGround(eye: Pose["eye"], all: boolean) {
		const at = [
			...rings.flatMap((ring) => [
				Math.floor(eye[0] / ring.size),
				Math.floor(eye[2] / ring.size),
			]),
			road.last.s,
			baseX,
			baseZ,
		];
		if (!all && groundDone && at.every((v, k) => v === keptAt[k])) return;
		keptAt.splice(0, keptAt.length, ...at);
		const wanted = new Set<string>();
		const missing: [number, number, number, number, string][] = [];
		rings.forEach((ring, r) => {
			const ci = Math.floor(eye[0] / ring.size);
			const cj = Math.floor(eye[2] / ring.size);
			for (let i = ci - ring.reach; i <= ci + ring.reach; i++)
				for (let j = cj - ring.reach; j <= cj + ring.reach; j++) {
					const key = `${r}:${i}:${j}`;
					wanted.add(key);
					if (tiles.has(key)) continue;
					const dx = (i + 0.5) * ring.size - eye[0];
					const dz = (j + 0.5) * ring.size - eye[2];
					missing.push([r * 1e7 + Math.hypot(dx, dz), r, i, j, key]);
				}
		});
		for (const key of tiles.keys())
			if (!wanted.has(key)) drop(tiles as Map<string, Piece>, key);
		missing.sort((a, b) => a[0] - b[0]);
		const started = performance.now();
		let done = true;
		for (const [, r, i, j, key] of missing) {
			if (!all && performance.now() - started > BUDGET) {
				done = false;
				break;
			}
			tiles.set(key, makeTile(r, i, j));
		}
		for (const [key, piece] of tiles) {
			if (piece.ring === 0 || piece.laid >= road.last.s) continue;
			if (!all && performance.now() - started > BUDGET) {
				done = false;
				break;
			}
			if (!reachedBy(road, piece)) {
				piece.laid = road.last.s;
				continue;
			}
			drop(tiles as Map<string, Piece>, key);
			tiles.set(key, makeTile(piece.ring, piece.i, piece.j));
		}
		groundDone = done;
		// A ring's hole is the finer ring's square, a little shrunk, once that is complete.
		rings.forEach((ring, r) => {
			const finer = rings[r - 1];
			const hole = holes[r]!.value;
			if (!finer) return hole.set(0, 0, 0, 0);
			const ci = Math.floor(eye[0] / finer.size);
			const cj = Math.floor(eye[2] / finer.size);
			let complete = true;
			for (let i = ci - finer.reach; i <= ci + finer.reach && complete; i++)
				for (let j = cj - finer.reach; j <= cj + finer.reach; j++)
					if (!tiles.has(`${r - 1}:${i}:${j}`)) {
						complete = false;
						break;
					}
			if (!complete) return hole.set(0, 0, 0, 0);
			const shrink = (finer.size / finer.cells) * 4;
			hole.set(
				(ci - finer.reach) * finer.size + shrink - baseX,
				(cj - finer.reach) * finer.size + shrink - baseZ,
				(ci + finer.reach + 1) * finer.size - shrink - baseX,
				(cj + finer.reach + 1) * finer.size - shrink - baseZ,
			);
		});
	}

	const meadow = meadowUnder(
		(i, j) => tiles.get(`0:${i}:${j}`)?.tile,
		rings[0]!.size,
	);
	const stretchesOf = (road: Road) =>
		createStretches(scene, road, paths, fixtureMaterial, place, grass.placed);
	let stretches = stretchesOf(road);

	const shadows = createWalkShadows(renderer, shared, kit.draws);
	const forward = new Vector3();

	let width = 1;
	let height = 1;
	const unproject = new Matrix4();
	const turning = new Matrix4();
	return {
		resize(w: number, h: number, pixels: number) {
			width = Math.max(1, Math.round(w));
			height = Math.max(1, Math.round(h));
			renderer.setPixelRatio(pixels);
			renderer.setSize(width, height, false);
			camera.aspect = width / height;
			camera.updateProjectionMatrix();
			weather.resize(width, height, pixels);
		},
		/** Whether the big mountains are made: without them there is no far ground to draw. */
		get ready() {
			return mountains.range.whole;
		},
		raise: mountains.raise,
		/** One picture from `pose`, in `light`, at `clock` seconds; with `still` everything is made at once. */
		draw(pose: Pose, clock: number, light: Atmosphere, still: boolean, dt = 0) {
			const { eye } = pose;
			if (Math.hypot(eye[0] - baseX, eye[2] - baseZ) > REBASE) {
				baseX = Math.round(eye[0] / 100) * 100;
				baseZ = Math.round(eye[2] / 100) * 100;
				for (const piece of tiles.values()) place(piece);
				stretches.place();
				nearTrees.again();
			}
			if (shared.uBase.value[0] !== baseX || shared.uBase.value[1] !== baseZ)
				shared.uBase.value = [baseX, baseZ];
			mountains.range.aim(world.ranges, eye[0], eye[2], baseX, baseZ);
			stretches.keep(pose.walked, still);
			keepGround(eye, still);
			nearTrees.keep(pose, [baseX, baseZ], camera.aspect, tileChanges, () =>
				[...tiles.values()].filter((t) => t.ring === 0),
			);

			camera.position.set(eye[0] - baseX, eye[1], eye[2] - baseZ);
			// three.js looks down −z; the walk's yaw turns from +x towards +z.
			camera.rotation.set(pose.pitch, -pose.yaw - Math.PI / 2, pose.roll);
			camera.updateMatrixWorld();
			turning.extractRotation(camera.matrixWorld);
			unproject.copy(camera.projectionMatrixInverse).premultiply(turning);
			skyUniforms.uUnproject.value.copy(unproject);

			const signature = looks.light(light, clock, world.placeAt(eye[0]));
			mountains.skyline.come(clock, still);
			camera.getWorldDirection(forward);
			grass.update({
				eye: [eye[0], eye[2]],
				forward: [forward.x, forward.z],
				base: [baseX, baseZ],
				ground: meadow,
			});
			stretches.showWeeds(camera.position.x, camera.position.z);
			kit.paint(signature, clock, still);
			shadows.update(
				camera.position,
				forward,
				[baseX, baseZ],
				light,
				stretches.fixturesNear(camera.position.x, camera.position.z, 55),
			);
			sky.render({
				light,
				ray: unproject,
				eye,
				seed: world.seed,
				clock,
				still,
			});
			birds.update(
				{
					eye,
					forward: [Math.cos(pose.yaw), Math.sin(pose.yaw)],
					half: Math.atan(Math.tan((FOV * Math.PI) / 360) * camera.aspect),
					velocity: [pose.velocity[0], pose.velocity[2]],
				},
				walkHaunt(world, world.placeAt(eye[0]), light),
				still ? 0 : dt,
			);
			weather.render(scene, camera, light, clock, {
				origin: pose.eye,
				velocity: pose.velocity,
				speed: pose.speed,
				dt,
				still,
			});
		},
		dispose() {
			for (const key of tiles.keys()) drop(tiles as Map<string, Piece>, key);
			stretches.dispose();
			grass.dispose();
			birds.dispose();
			shadows.dispose();
			looks.dispose();
			renderer.dispose();
		},
		/** Lets everything of the old road go and draws `next` from the next picture on. */
		restart(next: Road) {
			for (const key of tiles.keys()) drop(tiles, key);
			stretches.dispose();
			road = next;
			world = next.world;
			stretches = stretchesOf(road);
			nearTrees.again();
			keptAt.length = 0;
			groundDone = false;
			grass.reset();
			birds.clear(world.seed);
		},
		renderer,
		/** Metres to the nearest bird in the picture, for tests. */
		get nearestBird() {
			return birds.nearest;
		},
		/** How many ground tiles and road stretches are kept, for tests. */
		get tiles() {
			return tiles.size;
		},
		get stretches() {
			return stretches.count;
		},
		get size() {
			return [width, height] as const;
		},
	};
}
export type WalkScene = ReturnType<typeof createWalkScene>;

/** The renderer, the scene, and the looks and grass drawn in it. */
function setUp(canvas: HTMLCanvasElement, trees: TreeStock) {
	const renderer = new WebGLRenderer({
		canvas,
		// The post pass smooths the edges in its own target; the canvas only takes full-screen passes.
		antialias: false,
		alpha: false,
		powerPreference: "low-power",
	});
	renderer.autoClear = true;
	const scene = new Scene();
	try {
		const looks = createLooks(scene, renderer, trees);
		const grass = createGrass({
			uniforms: looks.shared,
			verge: VERGE_END,
			shadow: walkShadowMap,
		});
		scene.add(...grass.meshes);
		return { renderer, scene, looks, grass };
	} catch (error) {
		// Let the context go now, not when it is collected: a browser allows only a few at once.
		renderer.dispose();
		renderer.forceContextLoss();
		throw error;
	}
}

/** The road ahead and behind, in stretches of STRETCH points, each its asphalt and its fixtures. */
function createStretches(
	scene: Scene,
	road: Road,
	paths: ScenePaths,
	fixtureMaterial: Material,
	place: (piece: Piece) => void,
	weedsOf: (place: Float32Array, where: Float32Array) => Mesh | undefined,
) {
	const stretches = new Map<number, Piece>();
	function drop(k: number) {
		const piece = stretches.get(k);
		if (!piece) return;
		const [paved, ...beside] = piece.meshes;
		paths.clear(paved!);
		for (const mesh of beside) {
			scene.remove(mesh);
			mesh.geometry.dispose();
		}
		stretches.delete(k);
	}
	function makeStretch(k: number) {
		const data = buildStretch(road, k * STRETCH, (k + 1) * STRETCH);
		const meshes: Mesh[] = [paths.build(data.road)];
		let fixture: Mesh | undefined;
		if (data.fixtures.index.length) {
			const fixtures = new BufferGeometry();
			fixtures.setAttribute(
				"position",
				new BufferAttribute(data.fixtures.position, 3),
			);
			fixtures.setAttribute(
				"normal",
				new BufferAttribute(data.fixtures.normal, 3),
			);
			fixtures.setAttribute(
				"aColour",
				new BufferAttribute(data.fixtures.colour, 3),
			);
			fixtures.setAttribute(
				"aKind",
				new BufferAttribute(data.fixtures.kind, 1),
			);
			fixtures.setIndex(new BufferAttribute(data.fixtures.index, 1));
			fixtures.computeBoundingSphere();
			fixture = new Mesh(fixtures, fixtureMaterial);
			meshes.push(fixture);
		}
		const weeds = weedsOf(data.weeds.place, data.weeds.where);
		if (weeds) meshes.push(weeds);
		for (const mesh of meshes) scene.add(mesh);
		const piece: Piece = { x: data.x, z: data.z, meshes, fixture, weeds };
		place(piece);
		stretches.set(k, piece);
	}
	return {
		/** Lays the road on and keeps the stretches round `walked`; with `all`, every one at once. */
		keep(walked: number, all: boolean) {
			road.extend(walked + AHEAD + STRETCH * STEP + LOOKAHEAD);
			road.forget(walked - BEHIND - 600);
			const first = Math.floor((walked - BEHIND) / (STRETCH * STEP));
			const last = Math.floor((walked + AHEAD) / (STRETCH * STEP));
			for (const k of stretches.keys()) if (k < first || k > last) drop(k);
			let made = 0;
			for (let k = first; k <= last; k++) {
				if (stretches.has(k)) continue;
				// Nearest first; a few a frame while walking.
				if (!all && made >= 3) break;
				makeStretch(k);
				made++;
			}
		},
		/** Puts every stretch again where it is from the scene's moved origin. */
		place() {
			for (const piece of stretches.values()) place(piece);
		},
		/** Active roadside fixture meshes within `radius` metres of (camX, camZ) for shadow casting. */
		fixturesNear(camX: number, camZ: number, radius: number) {
			const out: Mesh[] = [];
			const r2 = (radius + 32) ** 2;
			for (const piece of stretches.values()) {
				const f = piece.fixture;
				if (!f) continue;
				const dx = f.position.x - camX;
				const dz = f.position.z - camZ;
				if (dx * dx + dz * dz <= r2) out.push(f);
			}
			return out;
		},
		/** Draws the weeds of the stretches near enough to (camX, camZ) to show any, and no others. */
		showWeeds(camX: number, camZ: number) {
			for (const { weeds } of stretches.values()) {
				if (!weeds) continue;
				const { center, radius } = weeds.geometry.boundingSphere!;
				weeds.visible =
					Math.hypot(
						weeds.position.x + center.x - camX,
						weeds.position.z + center.z - camZ,
					) <
					radius + REACH_MAX;
			}
		},
		get count() {
			return stretches.size;
		},
		dispose() {
			for (const k of stretches.keys()) drop(k);
		},
	};
}

/** Keeps the near ring's trees that are near enough to build whole, and in view, planted in the kit. */
function createNearTrees(kit: TreeKit) {
	let at: { x: number; z: number; yaw: number; aspect: number } | undefined;
	let laid = -1;
	return {
		/** `changes` counts the tiles made or let go; `near` lists those of the near ring. */
		keep(
			{ eye, yaw }: Pose,
			base: readonly [number, number],
			aspect: number,
			changes: number,
			near: () => { x: number; z: number; tile: Tile }[],
		) {
			if (
				at &&
				changes === laid &&
				aspect === at.aspect &&
				Math.abs(yaw - at.yaw) < RETURN &&
				Math.hypot(eye[0] - at.x, eye[2] - at.z) < REFILL
			)
				return;
			at = { x: eye[0], z: eye[2], yaw, aspect };
			laid = changes;
			// Only those in view until the next listing, and those whose shadows may fall into it.
			const spread = Math.tan((FOV * Math.PI) / 360) * aspect + RETURN;
			const seen = (x: number, z: number) => {
				const ahead = x * Math.cos(yaw) + z * Math.sin(yaw);
				const aside = Math.abs(z * Math.cos(yaw) - x * Math.sin(yaw));
				return ahead > -ASIDE && aside < ASIDE + Math.max(0, ahead) * spread;
			};
			kit.plant(
				wholeTrees(near(), eye, base[0], base[1], kit.heightOf, seen),
				eye[0] - base[0],
				eye[2] - base[1],
			);
		},
		/** Has them listed again at the next picture: the scene's origin or its land has changed. */
		again() {
			at = undefined;
		},
	};
}

/** The trees of the near tiles `near` close enough to `eye` to be built whole, for the tree kit. */
function wholeTrees(
	near: { x: number; z: number; tile: Tile }[],
	eye: Pose["eye"],
	baseX: number,
	baseZ: number,
	heightOf: (model: number) => number,
	seen: (x: number, z: number) => boolean,
) {
	const planted: number[] = [];
	const reach = (WHOLE + REFILL + 4) ** 2;
	for (const piece of near) {
		const trees = piece.tile.trees;
		for (let t = 0; t < trees.length; t += TREE_STRIDE) {
			const x = piece.x + trees[t + 1]!;
			const z = piece.z + trees[t + 3]!;
			if ((x - eye[0]) ** 2 + (z - eye[2]) ** 2 > reach) continue;
			if (!seen(x - eye[0], z - eye[2])) continue;
			const model = modelOf(trees[t]!, trees[t + 6]!);
			planted.push(
				model,
				x - baseX,
				trees[t + 2]! - 0.1,
				z - baseZ,
				trees[t + 4]! / heightOf(model),
				trees[t + 5]!,
				trees[t + 6]!,
				trees[t + 7]!,
			);
		}
	}
	return planted;
}
