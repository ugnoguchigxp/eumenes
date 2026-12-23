import {
	AdditiveBlending,
	BoxGeometry,
	CanvasTexture,
	Color,
	CylinderGeometry,
	LinearMipmapLinearFilter,
	Mesh,
	ShaderMaterial,
	type BufferGeometry,
	type InterleavedBufferAttribute,
	type Vector2,
	type Vector4,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "../climate/atmosphere";
import type { Finish } from "../post";
import type { SceneSky } from "../sky/three";
import { buildBlock } from "./block";
import { BARGE, createBoats } from "./boats";
import { boxVertex, casterFragment } from "./box-glsl";
import { airOver, besideTheWay, farOff } from "./company";
import { floorFragment, floorVertex } from "./floor-glsl";
import type { District, Road } from "./kinds";
import type { PropShapes } from "./load";
import { drawPropArt } from "./prop-art";
import { urbanFragment, urbanVertex } from "./prop-glsl";
import { createSceneProps } from "./props";
import { drawRooms } from "./rooms";
import { shopFragment } from "./shop-glsl";
import { signFragment } from "./sign-glsl";
import { drawPictures } from "./sign-pictures";
import { drawSigns } from "./signs";
import { createTowers } from "./towers";
import {
	createSceneTown,
	instanced,
	rowsOf,
	type Company,
	type Layer,
	type TownLight,
} from "./town";
import { wallFragment } from "./wall-glsl";

/** Metres ahead at which a barge is put on the water. */
const BOATS = 240;
/** For `createWeather` (../weather/three.ts): its boards and lamps burn white, and bleed far into the air. */
export const cityFinish: Finish = {
	knee: 0.62,
	peak: 1,
	halvings: 4,
	glow: 1.7,
	veil: 0.1,
};
/** A picture drawn on a canvas, small and far as well as near. */
function pictured(canvas: HTMLCanvasElement) {
	const texture = new CanvasTexture(canvas);
	texture.minFilter = LinearMipmapLinearFilter;
	texture.anisotropy = 4;
	return texture;
}

/** The light between the houses. `glow` is what the city itself throws on the air over it. */
function lightOf(light: Atmosphere, glow: readonly number[]): TownLight {
	const day = 1 - light.night;
	const lamps = lampsIn(light);
	// What comes down between the houses has been thrown from wall to wall: less blue than the sky.
	const pale = light.skyAmbient.reduce((sum, c) => sum + c / 3, 0);
	const strong = 6.4 * (1 + 0.62 * day - 0.24 * lamps);
	return {
		lamps,
		// Between the houses the air is thick: nothing is seen as far as over open land.
		reach: light.visibility * 0.3,
		haze: (i) => light.horizon[i]! * (0.88 + 0.1 * day) + glow[i]! * 1.35,
		fill: (i) =>
			strong *
			(light.skyAmbient[i]! * (0.6 - 0.35 * day) +
				pale * ([0.45, 0.4, 0.44][i]! + [0.33, 0.35, 0.27][i]! * day)),
		sun: (i) => light.sunColour[i]! * light.sunStrength * 2.1 * day,
		steam: (i) =>
			light.skyAmbient[i]! * 1.7 +
			glow[i]! * 0.7 +
			[0.2, 0.17, 0.15][i]! * lamps,
	};
}
const lampsIn = (light: Atmosphere) => Math.min(1, light.night * 1.15);

/**
 * A megacity's street (./town.ts), made as one goes along its road. `shapes` (./load.ts) are
 * disposed of with it.
 */
export function createSceneMegacity(
	renderer: WebGLRenderer,
	heaven: SceneSky,
	shapes: PropShapes,
	road: Road,
) {
	return createSceneTown<District>(renderer, heaven, road, (uniforms) => {
		// (From 27 to 53 m up, over houses of 36.)
		(uniforms.uRoofs!.value as Vector2).set(-9, 26);
		const art = {
			uSigns: pictured(drawSigns()),
			uPictures: pictured(drawPictures()),
			uRooms: pictured(drawRooms()),
			uArt: pictured(drawPropArt()),
		};
		for (const [name, value] of Object.entries(art)) uniforms[name] = { value };
		const urban = new Color();
		uniforms.uUrban = { value: urban };
		const material = (vertexShader: string, fragmentShader: string) =>
			new ShaderMaterial({ uniforms, vertexShader, fragmentShader });
		const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
		const round = new CylinderGeometry(0.5, 0.5, 1, 10, 1).translate(0, 0.5, 0);
		const walls = material(boxVertex, wallFragment);
		const signs = material(boxVertex, signFragment);
		const shops = material(boxVertex, shopFragment);
		const floor = material(floorVertex, floorFragment);
		const caster = new ShaderMaterial({
			vertexShader: boxVertex,
			fragmentShader: casterFragment,
		});
		const layers: Layer[] = [
			{ list: "boxes", unit: box, look: walls, caster },
			{ list: "rounds", unit: round, look: walls, caster },
			{ list: "signs", unit: box, look: signs, caster },
			{ list: "shops", unit: box, look: shops, caster },
		];
		const air = new ShaderMaterial({
			uniforms,
			vertexShader: urbanVertex,
			fragmentShader: urbanFragment,
			transparent: true,
			blending: AdditiveBlending,
			depthWrite: false,
		});
		return {
			build: buildBlock,
			layers,
			floor,
			company: [
				airOver(air),
				besideTheWay(createSceneProps(shapes, uniforms, ["rail"]), uniforms),
				farOff(road, skyline, [{ unit: box, look: walls }]),
				underWay(road, box, walls, uniforms.uBoat!.value as Vector4),
			],
			light(light) {
				const lamps = lampsIn(light);
				urban.setRGB(0.27 * lamps, 0.225 * lamps, 0.37 * lamps);
				return lightOf(light, urban.toArray());
			},
			dispose() {
				for (const texture of Object.values(art)) texture.dispose();
			},
		};
	});
}

/** The towers over the houses, as `farOff` wants them. */
function skyline(road: Road) {
	const towers = createTowers(road);
	return (here: number) => {
		const { origin, boxes } = towers.near(here);
		return { origin, lists: [boxes] };
	};
}

/** The barge under way on the quay near by. `seen` tells the water where it is. */
function underWay(
	first: Road,
	unit: BufferGeometry,
	look: ShaderMaterial,
	seen: Vector4,
): Company<District> {
	let boats = createBoats(first);
	const boat = new Mesh<BufferGeometry>(undefined, look);
	boat.frustumCulled = false;
	return {
		objects: [boat],
		along(road) {
			boats = createBoats(road);
		},
		light(_, clock, { here, base }) {
			const found = boats.at(here, BOATS, clock);
			boat.visible = !!found;
			if (!found) {
				seen.set(0, 0, 0, 0);
				return;
			}
			const { block, s, u } = found;
			const data = (
				boat.geometry.getAttribute("aPlace") as
					InterleavedBufferAttribute | undefined
			)?.data;
			if (data?.array.length === block.boxes.length) {
				data.array.set(block.boxes);
				data.needsUpdate = true;
			} else {
				boat.geometry.dispose();
				boat.geometry = instanced(unit, rowsOf(block.boxes));
			}
			const [x, z] = block.origin;
			boat.position.set(x - base[0], 0, z - base[1]);
			seen.set(s - here, u, ...BARGE);
		},
		dispose() {
			boat.geometry.dispose();
		},
	};
}
