import {
	BoxGeometry,
	BufferGeometry,
	ConeGeometry,
	CylinderGeometry,
	DoubleSide,
	Float32BufferAttribute,
	InstancedMesh,
	LatheGeometry,
	Mesh,
	PerspectiveCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	SphereGeometry,
	Vector2,
	Vector3,
	Vector4,
	WebGLRenderer,
} from "three";
import { createBackdropPost } from "../post";
import type { Dive, Leg, Pose } from "./journey";
import { createLife, LIFE_STRIDE, species } from "./life";
import { hullDepth, hullWidth, type Part, type ShapeName } from "./parts";
import { finerGeometries } from "./shapes";
import { groundShaders, partShaders } from "./shaders";
import { setBackground, setLamps, setLight, setSpecks } from "./scene-frame";
import { createSubmarineShadows } from "./shadows";
import { buildSight, buildTile, TILE, type Build } from "./sights";
import type { Optics } from "./water";
import {
	backgroundLayer,
	dropParts,
	meshParts,
	glassPane,
	lifeLayer,
	moveMovers,
	moverLayer,
	sharedUniforms,
	speckLayer,
} from "./scene-layers";

const FOV = 55;
/** The floor is a grid this wide, of this many cells a side, that follows the boat. */
const GRID = 320;
const CELLS = 200;

/** One frame of the voyage, as the scene draws it. */
export type SeaFrame = {
	time: number;
	/** Seconds since the last frame; 0 for a still picture. */
	step: number;
	dive: Dive;
	pose: Pose;
	leg: Leg;
	optics: Optics;
	still: boolean;
};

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

export function createSeaScene(canvas: HTMLCanvasElement, seed: number) {
	const renderer = new WebGLRenderer({
		canvas,
		antialias: true,
		alpha: false,
		powerPreference: "low-power",
	});
	// Should anything after the context fail, the context is given back, not left open.
	try {
		return buildSea(renderer, seed);
	} catch (error) {
		renderer.dispose();
		renderer.forceContextLoss();
		throw error;
	}
}

function buildSea(renderer: WebGLRenderer, seed: number) {
	const post = createBackdropPost(renderer);
	const scene = new Scene();
	const camera = new PerspectiveCamera(FOV, 1, 0.15, 900);
	camera.rotation.order = "YXZ";
	const shapes = shapeGeometries();
	const shared = sharedUniforms();
	const ground = {
		uGround0: { value: new Vector4() },
		uGround1: { value: new Vector4() },
		uGround2: { value: new Vector4() },
		uSeed: { value: 0 },
	};

	const { backUniforms, background, full } = backgroundLayer(scene, shared);

	// The floor.
	const gridUniforms = {
		...shared,
		...ground,
		uGridAt: { value: new Vector2() },
	};
	const floorGeometry = new PlaneGeometry(GRID, GRID, CELLS, CELLS).rotateX(
		-Math.PI / 2,
	);
	const floor = new Mesh(
		floorGeometry,
		new ShaderMaterial({
			uniforms: gridUniforms,
			vertexShader: groundShaders.vertex,
			fragmentShader: groundShaders.fragment,
		}),
	);
	floor.frustumCulled = false;
	scene.add(floor);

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

	const partMeshes = (parts: readonly Part[]) =>
		meshParts(scene, shapes, { solid, glass }, parts);
	const dropMeshes = (meshes: InstancedMesh[]) => dropParts(scene, meshes);

	const { movers, moverGeometry } = moverLayer(scene, shapes, solid);

	const life = createLife(seed);
	const { lifeMeshes, bodies } = lifeLayer(scene, shared);
	const { specks, speckGeometry, speckUniforms } = speckLayer(
		scene,
		shared,
		seed,
	);
	const { pane, glassUniforms } = glassPane(scene, full);
	const spotShadows = createSubmarineShadows(renderer, shared);

	let sight:
		{ index: number; build: Build; meshes: InstancedMesh[] } | undefined;
	const tiles = new Map<string, Part[]>();
	let tileKey = "";
	let scatter: InstancedMesh[] = [];
	let width = 1;
	let height = 1;
	let pixels = 1;
	const forward = new Vector3();
	const right = new Vector3();

	function useSight(dive: Dive) {
		if (sight?.index === dive.index) return sight;
		if (sight) dropMeshes(sight.meshes);
		dropMeshes(scatter);
		scatter = [];
		tiles.clear();
		tileKey = "";
		const build = buildSight(dive.sight);
		sight = { index: dive.index, build, meshes: partMeshes(build.parts) };
		const g = dive.sight.ground;
		ground.uGround0.value.set(g.centre[0], g.centre[1], g.base, g.mode);
		ground.uGround1.value.set(g.flat, g.deep, g.side, 0);
		ground.uGround2.value.set(g.axis[0], g.axis[1], g.origin[0], g.origin[1]);
		ground.uSeed.value = g.seed >>> 0;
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
					parts = buildTile(dive.sight, ix + dx, iz + dz);
					tiles.set(k, parts);
				}
				all.push(...parts);
			}
		for (const k of tiles.keys()) if (!keep.has(k)) tiles.delete(k);
		scatter = partMeshes(all);
	}

	return {
		renderer,
		resize(w: number, h: number, ratio: number) {
			width = Math.max(1, w);
			height = Math.max(1, h);
			pixels = ratio;
			renderer.setPixelRatio(ratio);
			renderer.setSize(width, height, false);
			post.resize(width, height, ratio);
			camera.aspect = width / height;
			camera.updateProjectionMatrix();
			glassUniforms.uAspect.value = camera.aspect;
			// Point sizes are in metres: so many pixels per metre at one metre away.
			speckUniforms.uScale.value =
				(height * ratio) / (2 * Math.tan((FOV * Math.PI) / 360));
		},
		draw(frame: SeaFrame) {
			const { pose, optics, dive, leg, time } = frame;
			const built = useSight(dive);
			// The boat rocks on the waves afloat, and barely below.
			const afloat =
				leg.stage === "surface" ||
				leg.stage === "breach" ||
				leg.stage === "submerge";
			const swell =
				0.1 * Math.sin(time * 1.3) + 0.06 * Math.sin(time * 2.1 + 1);
			const bob = afloat && pose.y > -1.5 ? swell * 0.8 : 0;
			const rock = afloat ? 1 : 0.2;
			const roll =
				rock * (0.038 * Math.sin(time * 0.9) + 0.012 * Math.sin(time * 1.7));
			const tilt = rock * 0.024 * Math.sin(time * 0.7 + 2);
			const yaw = pose.heading + pose.look;
			const pitch = pose.pitch + tilt;
			camera.position.set(pose.x, pose.y + bob, pose.z);
			camera.rotation.set(
				pitch,
				Math.atan2(-Math.cos(yaw), -Math.sin(yaw)),
				roll,
			);
			camera.updateMatrixWorld();
			forward.set(
				Math.cos(yaw) * Math.cos(pitch),
				Math.sin(pitch),
				Math.sin(yaw) * Math.cos(pitch),
			);
			right.set(-Math.sin(yaw), 0, Math.cos(yaw));

			const eye = camera.position;
			const depth = Math.max(0, -eye.y);
			setLight(shared, eye, forward, right, time, optics);
			const nearLine = Math.abs(eye.y - swell) < 1.4 && afloat;
			const air = !nearLine && eye.y > 0;
			shared.uBreach.value = nearLine ? 1 : 0;
			shared.uLevel.value = swell;
			setLamps(shared, built.build.lamps);

			setBackground(backUniforms, camera, optics, {
				air,
				depth,
				height: eye.y - swell * 0.5,
				dive,
			});

			// The floor and what stands on it only while the boat is near enough to see them.
			const g = dive.sight.ground;
			const above = eye.y - g.base;
			const near = !air && above < optics.visibility + 70;
			floor.visible = near;
			gridUniforms.uGridAt.value.set(
				Math.round(eye.x / (GRID / CELLS)) * (GRID / CELLS),
				Math.round(eye.z / (GRID / CELLS)) * (GRID / CELLS),
			);
			for (const mesh of built.meshes) mesh.visible = near;
			updateTiles(dive, eye.x, eye.z, near && above < optics.visibility + 30);
			movers.visible = near;
			if (near) moveMovers(movers, moverGeometry, built.build, time);

			// The animals: none while afloat.
			const herds = life.update(
				frame.step,
				{
					x: eye.x,
					y: eye.y,
					z: eye.z,
					yaw,
					depth,
					visibility: optics.visibility,
					time,
				},
				dive,
				built.build.haunts,
				near && above < optics.visibility + 20,
			);
			for (const kind of species) {
				const { mesh, geometry, buffer } = lifeMeshes[kind];
				const herd = herds[kind];
				mesh.visible = !air && herd.count > 0;
				geometry.instanceCount = herd.count;
				if (herd.count) {
					(buffer.array as Float32Array).set(
						herd.data.subarray(0, herd.count * LIFE_STRIDE),
					);
					buffer.needsUpdate = true;
				}
			}

			specks.visible = !air;
			speckUniforms.uAnchor.value.set(
				eye.x,
				-40 * Math.log(1 + depth / 40),
				eye.z,
			);
			setSpecks(speckUniforms, optics, built.build.sources, near);
			const sinceBreach = time - dive.breach;
			const sinceDive = time - dive.start;
			speckUniforms.uNearBubbles.value = Math.max(
				leg.stage === "breach" ? 1 - (time - leg.start) / 6 : 0,
				dive.index > 0 && sinceDive < 14 ? 1 - sinceDive / 14 : 0,
			);
			glassUniforms.uTime.value = time;
			glassUniforms.uDrops.value =
				air && sinceBreach > 0 ? Math.max(0, 1 - (sinceBreach - 3) / 16) : 0;
			const bloomStrength = air ? 0.24 : 0.32 + 0.26 * optics.lamps;
			const bloomThreshold = air ? 0.82 : 0.64;
			const shadowActive = !air && near && optics.lamps > 0.08;
			const casters = shadowActive ? built.meshes.filter((m) => m.material === solid) : [];
			spotShadows.update(eye, right, [shared.uSpots.value[0]!, shared.uSpots.value[1]!], optics.lamps, shadowActive, casters);
			post.render(
				() => {
					renderer.render(scene, camera);
				},
				{ bloomStrength, bloomThreshold },
			);
		},
		/** For tests and the scene's own checks: how many fish, parts and tiles are in use. */
		get counts() {
			return {
				fish: life.fish,
				parts: sight?.build.parts.length ?? 0,
				tiles: tiles.size,
			};
		},
		get size() {
			return [width, height, pixels] as const;
		},
		dispose() {
			if (sight) dropMeshes(sight.meshes);
			dropMeshes(scatter);
			for (const shape of Object.values(shapes)) shape.dispose();
			moverGeometry.dispose();
			movers.dispose();
			for (const kind of species) {
				lifeMeshes[kind].geometry.dispose();
				(lifeMeshes[kind].mesh.material as ShaderMaterial).dispose();
				bodies[kind].dispose();
			}
			speckGeometry.dispose();
			(specks.material as ShaderMaterial).dispose();
			full.dispose();
			(background.material as ShaderMaterial).dispose();
			(pane.material as ShaderMaterial).dispose();
			floorGeometry.dispose();
			(floor.material as ShaderMaterial).dispose();
			solid.dispose();
			glass.dispose();
			spotShadows.dispose();
			post.dispose();
			renderer.dispose();
		},
	};
}
export type SeaScene = ReturnType<typeof createSeaScene>;
