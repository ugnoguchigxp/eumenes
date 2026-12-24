import {
	DoubleSide,
	Mesh,
	MeshBasicMaterial,
	ShaderMaterial,
	type Group,
	type IUniform,
	type Scene,
	type WebGLRenderer,
} from "three";
import {
	createSceneBuildings,
	sorted,
	type Town,
} from "../../parts/buildings/three";
import { Kind } from "../../parts/buildings/writer";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { createSceneRocks } from "../../parts/rocks/three";
import { createSceneWorks } from "../../parts/works/three";
import { createBreakwaters } from "./breakwater";
import { buildChunk } from "./city";
import { STATION, type Chunk } from "./parts";
import { createPinned } from "./pinned";
import { CHUNK, type Route } from "./route";
import { createSeaLights } from "./sea-lights";
import { trainShadowMap } from "./shadows";
import { shoreLight } from "./shore-light";
import { alongTheLine } from "./station-light";
import {
	createStationSignAtlas,
	stationSignFragment,
	stationSignVertex,
} from "./station-signs";
import { createSteam } from "./steam";
import { createVerge } from "./verge-cards";
import { worksLight } from "./works-light";

/** Further along the line than this from the middle of the shadows' map, a chunk casts none on it. */
const SHADE = 160;
const isStationSign = (kind: number, flags: number) =>
	kind === Kind.sign && (flags & STATION) !== 0;

/** What draws the parts of a chunk, for all chunks. */
export function createMakers(
	renderer: WebGLRenderer,
	shared: Record<string, IUniform>,
) {
	const buildings = createSceneBuildings({
		uniforms: shared,
		shadow: trainShadowMap,
		surroundings: alongTheLine,
	});
	const signAtlas = createStationSignAtlas(renderer);
	const stationSigns = new ShaderMaterial({
		uniforms: { ...shared, uAtlas: { value: signAtlas } },
		vertexShader: stationSignVertex,
		fragmentShader: stationSignFragment,
	});
	const breakwaters = createBreakwaters(shared);
	const rocks = createSceneRocks({ uniforms: shared, light: shoreLight });
	const works = createPinned(shared, (uniforms) =>
		createSceneWorks({ uniforms, light: worksLight }),
	);
	const steam = createSteam(shared);
	const verge = createVerge(shared);
	const seaLights = createSeaLights(shared);
	return {
		buildings,
		stationSigns,
		breakwaters,
		rocks,
		works,
		steam,
		verge,
		seaLights,
		/** Before each picture, `distance` along the line. */
		update(light: Atmosphere, clock: number, distance: number, still: boolean) {
			steam.update(clock, light);
			verge.update(light, distance);
			seaLights.update(clock, light, still);
		},
		dispose() {
			for (const each of [
				buildings,
				stationSigns,
				signAtlas,
				breakwaters,
				rocks,
				works,
				steam,
				verge,
				seaLights,
			])
				each.dispose();
		},
	};
}
type Makers = ReturnType<typeof createMakers>;
type Built = { town: Town; own: Mesh[]; shore: Group; data: Chunk };
/** The chunks near the window, each made whole and moved past it. */
export function createChunkStore(
	scene: Scene,
	casters: Scene,
	initialRoute: Route,
	makers: Makers,
) {
	const {
		buildings,
		stationSigns,
		breakwaters,
		rocks,
		works,
		steam,
		verge,
		seaLights,
	} = makers;
	/** What is turned casts its shadow as it is (./shadows.ts reads the depths alone). */
	const dark = new MeshBasicMaterial({ side: DoubleSide });
	let route = initialRoute;
	const chunks = new Map<number, Built>();
	function build(data: Chunk) {
		const [box, signs] = sorted(data.box, isStationSign);
		const town = buildings.build({ ...data, box });
		const own: Mesh[] = [];
		if (signs.length) {
			const mesh = buildings.instanced("box", signs, stationSigns);
			mesh.renderOrder = 1;
			own.push(mesh);
		}
		const blocks = breakwaters.place(data.blocks);
		if (blocks) own.push(blocks);
		const plumes = steam.place(data.vents);
		if (plumes) own.push(plumes);
		const grass = verge.place(data.verge);
		if (grass) own.push(grass);
		const lights = seaLights.place(data.lamps);
		if (lights) own.push(lights);
		const shore = rocks.place(data.rocks);
		if (data.works.index.length) {
			const mesh = works.build(data.works, data.index * CHUNK);
			own.push(mesh);
			const caster = new Mesh(mesh.geometry, dark);
			caster.frustumCulled = false;
			town.casters.add(caster);
		}
		return { town, own, shore, data };
	}
	/** Adds what was built to `scene`, and what casts shadows there to the casters. */
	function show(built: Built, scene: Scene) {
		scene.add(built.town.group, ...built.own, built.shore);
		casters.add(built.town.casters);
	}
	function clear({ town, own, shore }: Built) {
		buildings.clear(town);
		rocks.clear(shore);
		for (const mesh of own) {
			mesh.removeFromParent();
			mesh.geometry.dispose();
		}
	}
	function drop(index: number) {
		const chunk = chunks.get(index);
		if (chunk) clear(chunk);
		chunks.delete(index);
	}
	return {
		chunks,
		make(index: number) {
			const built = build(buildChunk(route, index));
			show(built, scene);
			chunks.set(index, built);
		},
		drop,
		build,
		show,
		clear,
		/** Moves every chunk to where it stands with the window at `distance`. */
		move(distance: number) {
			for (const [index, { town, own, shore }] of chunks) {
				const x = index * CHUNK - distance;
				for (const each of [town.group, town.casters, ...own, shore])
					each.position.x = x;
				town.casters.visible = Math.abs(x + CHUNK / 2) <= SHADE;
			}
		},
		restart(nextRoute: Route) {
			for (const index of chunks.keys()) drop(index);
			route = nextRoute;
		},
		dispose() {
			for (const index of chunks.keys()) drop(index);
			dark.dispose();
		},
	};
}
