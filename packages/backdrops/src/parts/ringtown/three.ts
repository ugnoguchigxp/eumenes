import {
	BoxGeometry,
	CanvasTexture,
	Color,
	CylinderGeometry,
	LinearMipmapLinearFilter,
	Mesh,
	ShaderMaterial,
	Vector2,
	Vector3,
	type IUniform,
	type Object3D,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "../climate/atmosphere";
import { besideTheWay } from "../megacity/company";
import { boxVertex, casterFragment } from "../megacity/box-glsl";
import { feetFragment } from "../megacity/feet-glsl";
import { drawPropArt } from "../megacity/prop-art";
import type { PropShapes } from "../megacity/load";
import { createSceneProps } from "../megacity/props";
import { drawRooms } from "../megacity/rooms";
import { shopFragment } from "../megacity/shop-glsl";
import { signFragment } from "../megacity/sign-glsl";
import { drawPictures } from "../megacity/sign-pictures";
import { drawSigns } from "../megacity/signs";
import { createSceneTown, type Layer, type TownLight } from "../megacity/town";
import type { Finish } from "../post";
import type { SceneSky } from "../sky/three";
import type { TreeStock } from "../trees/stock";
import { bentVertex, boarded, footed, glazed, roomLit } from "./bend";
import { buildRing } from "./block";
import { ringFloorFragment, ringFloorVertex } from "./floor-glsl";
import { createBuoy } from "./buoy";
import { createFishes } from "./fishes-three";
import { createGrove } from "./grove";
import { createOutside } from "./outside-three";
import { lampsAt, sunInAt } from "./hours";
import { sunOn } from "./sunlight-glsl";
import { createSprinkler } from "./sprinkle";
import { createTurf } from "./turf";
import {
	AREA,
	RADIUS,
	RING,
	ROUND,
	SPIN,
	type District,
	type RingRoad,
} from "./kinds";
import { ringFragment, ringVertex } from "./wall-glsl";

/** For `createWeather` (../weather/three.ts): clear air, a calm glow, and dark where things meet. */
export const ringFinish: Finish = {
	knee: 0.62,
	peak: 1,
	halvings: 3,
	glow: 0.85,
	veil: 0.03,
	shade: { strength: 0.6, wide: 0.8, reach: 60 },
};
function pictured(canvas: HTMLCanvasElement) {
	const texture = new CanvasTexture(canvas);
	texture.minFilter = LinearMipmapLinearFilter;
	texture.anisotropy = 4;
	return texture;
}

/**
 * A town in a turning ring in space (../megacity/town.ts), its floor rising before one and behind.
 * It is to be lit as `indoors.street` (./hours.ts) says.
 * `shapes` (../megacity/load.ts) are disposed of with it.
 */
export function createSceneRingtown(
	renderer: WebGLRenderer,
	heaven: SceneSky,
	shapes: PropShapes,
	trees: TreeStock,
	road: RingRoad,
) {
	const ring = { value: new Vector3(0, 0, RADIUS) };
	const around = { value: new Vector2() };
	const [room, house, sunIn] = [0, 0, 0].map(() => ({
		value: new Color(),
	})) as [{ value: Color }, { value: Color }, { value: Color }];
	const buoy = createBuoy(renderer, room, road);
	/** How much of the sun comes in where one is: on what grows there, and on oneself. */
	const [sunny, sunned] = [{ value: 0 }, { value: 0 }];
	const grove = createGrove(renderer, heaven, trees, ring, sunny);
	let outside: ReturnType<typeof createOutside> | undefined;
	let fishes: ReturnType<typeof createFishes> | undefined;
	let turf: ReturnType<typeof createTurf> | undefined;
	let sprinkler: ReturnType<typeof createSprinkler> | undefined;
	let way = road;
	let here = 0;
	let whole = true;
	const town = createSceneTown<District>(renderer, heaven, road, (uniforms) => {
		// (No sun ever comes over its roofs.)
		(uniforms.uRoofs!.value as Vector2).set(1000, 1);
		const art = {
			uSigns: pictured(drawSigns()),
			uPictures: pictured(drawPictures()),
			uRooms: pictured(drawRooms()),
			uArt: pictured(drawPropArt()),
		};
		const own: Record<string, IUniform> = {
			uRing: ring,
			uAround: around,
			uRoom: room,
			uHouse: house,
			uSunIn: sunIn,
			uBuoy: { value: buoy.texture },
		};
		for (const [name, value] of Object.entries(art)) own[name] = { value };
		Object.assign(uniforms, own);
		const material = (
			vertexShader: string,
			fragmentShader: string,
			defines: Record<string, number> = {},
		) =>
			new ShaderMaterial({ uniforms, vertexShader, fragmentShader, defines });
		// (In pieces along the way, or the middle of a long one would hang 9 cm over the floor.)
		const box = new BoxGeometry(1, 1, 1, 4, 1, 1).translate(0, 0.5, 0);
		const round = (corners: number, rings: number) =>
			new CylinderGeometry(0.5, 0.5, 1, corners, rings).translate(0, 0.5, 0);
		const caster = new ShaderMaterial({
			vertexShader: boxVertex,
			fragmentShader: casterFragment,
		});
		const bent = bentVertex(boxVertex);
		const layers: Layer[] = [
			{
				list: "boxes",
				unit: box,
				look: material(ringVertex, ringFragment),
				caster,
			},
			{
				list: "rounds",
				unit: round(10, 4),
				fine: { unit: round(24, 8), within: 30 },
				look: material(ringVertex, ringFragment, { ROUND: 1 }),
				caster,
			},
			{
				list: "signs",
				unit: box,
				look: material(bent, roomLit(boarded(signFragment))),
				caster,
			},
			{
				list: "shops",
				unit: box,
				look: material(bent, glazed(roomLit(shopFragment))),
				caster,
			},
		];
		outside = createOutside(uniforms, box, road);
		fishes = createFishes(uniforms, road);
		turf = createTurf(uniforms, heaven, road, sunny);
		uniforms.uTurf = turf.green;
		sprinkler = createSprinkler(uniforms, road);
		uniforms.uSprinkled = sprinkler.wet;
		const beside = besideTheWay(createSceneProps(shapes, uniforms), uniforms);
		bend(beside.objects);
		return {
			build: buildRing,
			layers,
			floor: material(ringFloorVertex, ringFloorFragment),
			company: [
				{ ...beside, casters: [] },
				grove,
				outside,
				fishes,
				turf,
				sprinkler,
			],
			light: () => lit,
			dispose() {
				for (const texture of Object.values(art)) texture.dispose();
				buoy.dispose();
			},
		};
	});
	return {
		...town,
		/** Kept once all is there that it is drawn from. */
		loaded: fishes?.loaded,
		/** 0 to 1: how much of the sun falls on one who walks there, since the last picture. */
		sunny: () => sunned.value,
		along(next: RingRoad) {
			way = next;
			buoy.along(next);
			town.along(next);
		},
		keep(at: number, place: readonly [number, number], still: boolean) {
			here = at;
			whole = still;
			around.value.y = ((at % RING) / RING) * 2 * Math.PI;
			town.keep(at, place, still);
		},
		light(
			light: Atmosphere,
			clock: number,
			place: Vector3,
			forward: Vector3,
			outdoors?: Atmosphere,
		) {
			ring.value.x = place.x;
			around.value.x = (clock * SPIN) % (2 * Math.PI);
			room.value.setRGB(...lampsAt(light, "room"));
			house.value.setRGB(...lampsAt(light, "house"));
			sunIn.value.setRGB(...sunInAt(light));
			const area = areaOf(way, here);
			const turned = around.value.x + around.value.y;
			sunny.value = sunOn(area, [here + 12, 0, 5], turned);
			sunned.value = sunOn(area, [here, 0, 1.4], turned);
			outside?.stand(here, clock);
			if (screened(here)) buoy.look(clock, whole);
			town.light(light, clock, place, forward);
			grove.look(place, forward);
			fishes?.swim(here, clock);
			turf?.look(here, place, forward);
			sprinkler?.pour(here, outdoors?.rain ?? 0);
		},
	};
}
/** The area one is in. */
function areaOf(road: RingRoad, s: number) {
	const from = Math.floor(s / AREA) * AREA;
	return { from, ...road.at(from) };
}
/** Whether a screen may be seen from there: they hang in the lifts' halls, and one looks into those from the area before. */
const screened = (s: number) =>
	(((s + AREA) % (AREA * ROUND)) + AREA * ROUND) % (AREA * ROUND) < 2 * AREA;
/** Its lamps are always on: how bright those of the ceilings are is `uRoom` and `uHouse`. */
const lit: TownLight = {
	lamps: 1,
	reach: 700,
	haze: (i) => [0.3, 0.31, 0.33][i]!,
	fill: (i) => [0.7, 0.72, 0.76][i]!,
	sun: () => 0,
	steam: (i) => [0.5, 0.52, 0.54][i]!,
};
/** The city's own things beside the way, drawn in the ring and under its lamps. */
function bend(objects: readonly Object3D[]) {
	const done = new Set<unknown>();
	for (const object of objects) {
		const { material } = object as Mesh;
		if (!(material instanceof ShaderMaterial) || done.has(material)) continue;
		done.add(material);
		if (material.fragmentShader === feetFragment) {
			material.vertexShader = footed.vertex(material.vertexShader);
			material.fragmentShader = footed.fragment(material.fragmentShader);
		}
		material.vertexShader = bentVertex(material.vertexShader);
		material.fragmentShader = roomLit(material.fragmentShader);
	}
}
