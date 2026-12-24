import {
	BoxGeometry,
	Color,
	CylinderGeometry,
	DataTexture,
	ShaderMaterial,
	Vector3,
	Vector4,
	type WebGLRenderer,
} from "three";
import { boxVertex, casterFragment } from "../megacity/box-glsl";
import { createSceneProps } from "../megacity/props";
import { createSceneTown, type Layer, type TownLight } from "../megacity/town";
import type { Finish } from "../post";
import type { SceneSky } from "../sky/three";
import { hangarFloorFragment, hangarFloorVertex } from "./floor-glsl";
import { createFloors } from "./floors";
import { lampsAt } from "./hours";
import { type District, type HangarRoad } from "./kinds";
import { machineLit } from "./light-glsl";
import type { HangarShapes } from "./load";
import { meltsOf } from "./smelter";
import { createSpace } from "./space";
import { hangarFragment, hangarVertex } from "./wall-glsl";

/** For `createWeather` (../weather/three.ts): lamps glow in a thin haze, and where one thing meets another it is dark. */
export const hangarFinish: Finish = {
	knee: 0.66,
	peak: 1,
	halvings: 3,
	glow: 0.7,
	veil: 0.02,
	shade: { strength: 0.8, wide: 0.9, reach: 70, even: true },
};
/** A machine is as high as a house: metres from the eye to where it has become its plainer shapes. (No hall is as long as the second.) */
const PLAINER = { near: 32, middle: 110 };
/** Metres ahead from where the scrapyard's air is reckoned with. */
const YARD_SEEN = 260;

/** Its lamps are always on: how bright they are is `uRoom` and `uLow`. */
const lit: TownLight = {
	lamps: 1,
	reach: 125,
	haze: () => 0.1,
	fill: () => 0.1,
	sun: () => 0,
	steam: () => 0.3,
};

/**
 * The hangar of a ship in space (../megacity/town.ts), with machines in its bays, and the rooms between its halls. It is to be lit as
 * `indoors.street` (./hours.ts) says. `shapes` (./load.ts) are disposed of with it.
 */
export function createSceneHangar(
	renderer: WebGLRenderer,
	heaven: SceneSky,
	shapes: HangarShapes,
	road: HangarRoad,
) {
	const [room, low] = [{ value: new Color() }, { value: new Color() }];
	const few = { value: 0 };
	const yards = { value: [new Vector4(), new Vector4()] };
	const melts = { value: [0, 1, 2, 3].map(() => new Vector4()) };
	const glow = { value: new Vector3() };
	/** The way as it is now. */
	let way = road;
	return createSceneTown<District>(renderer, heaven, road, (uniforms) => {
		// (Its things carry no pictures.)
		const blank = new DataTexture(new Uint8Array(4), 1, 1);
		blank.needsUpdate = true;
		const floors = createFloors(shapes);
		Object.assign(uniforms, {
			uRoom: room,
			uLow: low,
			uFew: few,
			uYard: yards,
			uMelt: melts,
			uGlow: glow,
			uFloorDark: { value: floors.dark },
			uArt: { value: blank },
		});
		const material = (vertexShader: string, fragmentShader: string) =>
			new ShaderMaterial({ uniforms, vertexShader, fragmentShader });
		const caster = material(boxVertex, casterFragment);
		const look = material(hangarVertex, hangarFragment);
		const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
		const round = (corners: number) =>
			new CylinderGeometry(0.5, 0.5, 1, corners).translate(0, 0.5, 0);
		const layers: Layer[] = [
			{ list: "boxes", unit: box, look, caster },
			{
				list: "rounds",
				unit: round(7),
				fine: { unit: round(14), within: 24 },
				look,
				caster,
			},
		];
		const props = createSceneProps(shapes, uniforms, [], PLAINER);
		for (const look of props.looks)
			look.fragmentShader = machineLit(look.fragmentShader);
		// They hide much of the walls: what is behind them then need not be worked out.
		for (const mesh of props.meshes) mesh.renderOrder = -1;
		return {
			build: floors.build,
			layers,
			floor: material(hangarFloorVertex, hangarFloorFragment),
			company: [
				{
					objects: props.meshes,
					along(next) {
						way = next;
					},
					put: (blocks, { here, base }) => props.put(blocks, here, base),
					light(_light, clock, { here, base }) {
						// What is molten never burns quite evenly.
						const burns =
							1 +
							0.05 * Math.sin(clock * 1.7) +
							0.04 * Math.sin(clock * 4.1 + 1);
						// (One that has just been left counts until it is behind one's back.)
						const near = way
							.stretches(Math.max(0, here - 3), here + YARD_SEEN)
							.filter(({ district }) => district === "scrap");
						for (const k of [1, 0]) {
							const next = near[k];
							if (!next) {
								yards.value[k]!.set(1e6, 0, 1, 0);
								continue;
							}
							const { x, z, heading } = way.at(next.from);
							yards.value[k]!.set(
								x - base[0],
								z - base[1],
								Math.cos(heading),
								Math.sin(heading),
							);
							meltsOf(way.seed, next.from).forEach(
								({ along, u, h, bright }, i) =>
									melts.value[2 * k + i]!.set(along, u, h, bright * burns),
							);
						}
						if (!near[0]) return;
						const { x, y: v, z: c, w: t } = yards.value[0]!;
						const { y } = way.at(near[0].from);
						const { x: along, y: u, z: h } = melts.value[0]!;
						glow.value.set(x + c * along - t * u, y + h, v + t * along + c * u);
					},
					dispose: () => props.dispose(),
				},
				createSpace(),
			],
			light(light) {
				const lamps = lampsAt(light);
				room.value.setRGB(...lamps.room);
				low.value.setRGB(...lamps.low);
				few.value = lamps.few;
				return lit;
			},
			dispose() {
				blank.dispose();
				floors.dispose();
			},
		};
	});
}
