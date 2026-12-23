import {
	BoxGeometry,
	BufferAttribute,
	BufferGeometry,
	CanvasTexture,
	Color,
	DataTexture,
	FloatType,
	Float32BufferAttribute,
	NearestFilter,
	LinearMipmapLinearFilter,
	LinearFilter,
	RepeatWrapping,
	RGBAFormat,
	ShaderMaterial,
	type IUniform,
	type Vector2,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "../climate/atmosphere";
import { airOver, besideTheWay, farOff } from "../megacity/company";
import { floorVertex } from "../megacity/floor-glsl";
import { across, BLOCK, sectionOf, type Block } from "../megacity/kinds";
import { urbanVertex } from "../megacity/prop-glsl";
import { createSceneProps } from "../megacity/props";
import { createSceneTown, type Layer } from "../megacity/town";
import type { Finish } from "../post";
import type { SceneSky } from "../sky/three";
import { veilFragment } from "./air-glsl";
import { createAirships } from "./airship";
import { buildTown } from "./block";
import { farTown } from "./far";
import type { District, TownRoad } from "./kinds";
import type { TownShapes } from "./load";
import {
	COLUMNS,
	layMoulds,
	mouldedUnit,
	turnedUnit,
	type Unit,
} from "./moulds";
import { createOrbs } from "./orbs";
import { onGround, type PropName } from "./props";
import { pavingFragment } from "./paving-glsl";
import { Shape, townCaster, townVertex } from "./shape-glsl";
import { drawWares } from "./shop-pictures";
import { grainOf } from "./grain";
import { townFragment } from "./wall-glsl";

/** For `createWeather` (../weather/three.ts): lamps burn warm in the mist, and where one thing meets another it is dark. */
export const townFinish: Finish = {
	knee: 0.6,
	peak: 1,
	halvings: 3,
	glow: 1.15,
	veil: 0,
	shade: { strength: 0.8, wide: 0.75, reach: 70 },
};
/** Metres from the eye within which what is moulded and turned is drawn with all its corners. */
const FINE = 24;
/** Small things in the street are put out no farther ahead, where they are ten picture elements high; what is part of a building is. */
const SMALL = 96;
const built: ReadonlySet<string> = new Set<PropName>([
	"entrance",
	"mooring",
	"balustrade",
]);
const seenOf = (block: Block, here: number): Block =>
	block.index * BLOCK - here < SMALL
		? block
		: { ...block, props: block.props.filter(({ name }) => built.has(name)) };

function geometryOf({ position, normal, index }: Unit) {
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
	geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
	geometry.setIndex(new BufferAttribute(Uint16Array.from(index), 1));
	return geometry;
}
function mouldTexture() {
	const { values, rows } = layMoulds();
	const texture = new DataTexture(values, COLUMNS, rows, RGBAFormat, FloatType);
	texture.magFilter = texture.minFilter = NearestFilter;
	texture.needsUpdate = true;
	return texture;
}

function grainTexture({ image }: DataTexture) {
	const { data, width, height } = image;
	const texture = new DataTexture(
		grainOf(data as Uint8Array),
		width,
		height,
		RGBAFormat,
	);
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.needsUpdate = true;
	return texture;
}
function waresTexture() {
	const texture = new CanvasTexture(drawWares());
	texture.anisotropy = 4;
	return texture;
}

/** The numbers of the light here: grey-green air by day, and by night lamps in a sea-green dusk. */
const airAt = {
	dusk: [0.4, 0.575, 0.5],
	night: [0.28, 0.46, 0.49],
} as const;
const clamped = (value: number) => Math.min(1, Math.max(0, value));
function lightOf(light: Atmosphere, road: TownRoad, here: number) {
	const day = 1 - light.night;
	const lamps = Math.min(1, light.night * 1.15);
	// (Thin on a clear night, for the stars; at dusk a clear sky would be all rose.)
	const veil =
		Math.min(1, light.night * 2.2) *
		Math.max(
			0.2 + 0.62 * light.cloud,
			Math.min(0.62, 1.7 * (1 - light.horizon[1]! / light.horizon[0]!)),
		);
	const air = (i: number) =>
		airAt.dusk[i]! * day + airAt.night[i]! * light.night;
	const glow = (i: number) => [0.085, 0.145, 0.135][i]! * lamps;
	const pale = light.skyAmbient.reduce((sum, c) => sum + c / 3, 0);
	const strong = 6.4 * (1 + 0.68 * day) * (1 + 0.12 * lamps);
	// A square is lit by far more sky than a street: seen from it, all is taken a little darker.
	let wide = 0;
	for (let off = -6; off <= 6; off += 3) {
		const p = road.at(Math.max(0, here + off));
		const section = sectionOf(road, p);
		wide += (across(section, p.open, 1) + across(section, p.open, -1)) / 5;
	}
	const less = 1 - 0.34 * day * clamped((wide - 12) / 16);
	// (By night what comes from above is cool, for the lamps to be seen by what they light.)
	const tone = [
		(1 + 0.03 * day) * (1 - 0.24 * lamps),
		(1 - 0.035 * day) * (1 - 0.06 * lamps),
		(1 + 0.05 * day) * (1 + 0.28 * lamps),
	];
	const haze = (i: number) =>
		(light.horizon[i]! * [0.95, 1, 0.92][i]! * (0.8 + 0.18 * day) + glow(i)) *
			(1 - veil) +
		air(i) * 0.6 * veil;
	// In a mist by day the sky is of the same air as what is far off in it, which else would shine before
	// it; and a little lighter, for the veil thins out upwards.
	const mist =
		0.97 * day * (1 - veil) * clamped(2 * (1 - light.visibility / 700));
	const thick = veil + mist;
	return {
		veil: thick,
		air: (i: number) =>
			thick ? (air(i) * veil + haze(i) * 1.2 * mist) / thick : air(i),
		own: {
			lamps,
			reach: Math.min(
				// (Less in a mist: the next gate but one is to be a shadow.)
				light.visibility * (0.15 + 0.11 * clamped(light.visibility / 900)),
				300 - 170 * Math.min(1, light.night * 1.5) * light.cloud,
			),
			haze,
			fill: (i: number) =>
				strong *
				less *
				tone[i]! *
				(light.skyAmbient[i]! * (0.5 - 0.3 * day) +
					pale * ([0.4, 0.43, 0.36][i]! + [0.38, 0.35, 0.26][i]! * day)),
			sun: (i: number) =>
				light.sunColour[i]! * light.sunStrength * 2.1 * day * less,
			steam: (i: number) =>
				// (White against stone, not the blue of the sky.)
				(light.skyAmbient[i]! * 0.5 + pale * [1.26, 1.2, 1.1][i]!) *
					(1 - 0.5 * lamps) +
				glow(i) +
				[0.13, 0.1, 0.06][i]! * lamps,
		},
	};
}

/**
 * An old European town's street (../megacity/town.ts), of about 1900 or of no year at all: stone
 * houses, lamps in the mist, brass and wheels. `shapes` (./load.ts) are disposed of with it.
 */
export function createSceneSteamtown(
	renderer: WebGLRenderer,
	heaven: SceneSky,
	shapes: TownShapes,
	road: TownRoad,
) {
	return createSceneTown<District>(renderer, heaven, road, (uniforms) => {
		(uniforms.uRoofs!.value as Vector2).set(1.5, 3.5);
		const moulds = mouldTexture();
		uniforms.uMoulds = { value: moulds };
		const wares = waresTexture();
		uniforms.uWares = { value: wares };
		const grain = grainTexture(uniforms.uGrime!.value as DataTexture);
		uniforms.uGrain = { value: grain };
		// (Its props carry no pictures.)
		const blank = new DataTexture(new Uint8Array(4), 1, 1);
		blank.needsUpdate = true;
		uniforms.uArt = { value: blank };
		const pair = (shape: number, cut = false) => ({
			look: new ShaderMaterial({
				uniforms,
				defines: { SHAPE: shape, CUT: Number(cut) },
				vertexShader: townVertex,
				fragmentShader: townFragment,
				// What is cut out of a face ends softly.
				alphaToCoverage: cut,
			}),
			caster: new ShaderMaterial({
				uniforms,
				defines: { SHAPE: shape, CUT: Number(cut) },
				vertexShader: townVertex,
				fragmentShader: townCaster,
			}),
		});
		const boxes = (cut: boolean): Layer => ({
			list: cut ? "signs" : "boxes",
			unit: new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
			...pair(Shape.plain, cut),
		});
		const box = boxes(false);
		const round: Layer = {
			list: "rounds",
			unit: geometryOf(turnedUnit(9, 2)),
			fine: { unit: geometryOf(turnedUnit(16)), within: FINE },
			...pair(Shape.turned),
		};
		const moulded: Layer = {
			list: "shops",
			unit: geometryOf(mouldedUnit(2)),
			fine: { unit: geometryOf(mouldedUnit()), within: FINE },
			...pair(Shape.moulded),
		};
		const veil = createVeil();
		return {
			build: buildTown,
			layers: [box, round, moulded, boxes(true)],
			floor: new ShaderMaterial({
				uniforms,
				vertexShader: floorVertex,
				fragmentShader: pavingFragment,
			}),
			company: [
				farOff(road, beyond, [box, round]),
				veil,
				besideTheWay(
					createSceneProps(shapes, uniforms),
					uniforms,
					onGround,
					seenOf,
				),
				createOrbs(uniforms),
				createAirships(uniforms, road),
			],
			light(light, road, here) {
				const { own, air, veil: thick } = lightOf(light, road, here);
				veil.set(air, thick);
				return own;
			},
			dispose() {
				moulds.dispose();
				wares.dispose();
				grain.dispose();
				blank.dispose();
			},
		};
	});
}

/** The thick air before the open sky. */
function createVeil() {
	const uniforms: Record<string, IUniform> = {
		uAir: { value: new Color() },
		uVeil: { value: 0 },
	};
	const air = airOver(
		new ShaderMaterial({
			uniforms,
			vertexShader: urbanVertex,
			fragmentShader: veilFragment,
			transparent: true,
			depthWrite: false,
		}),
	);
	return {
		objects: air.objects,
		set(colour: (i: number) => number, thick: number) {
			(uniforms.uAir!.value as Color).setRGB(colour(0), colour(1), colour(2));
			uniforms.uVeil!.value = thick;
			air.mesh.visible = thick > 0.002;
		},
		dispose: air.dispose,
	};
}

/** The town beyond the street (./far.ts), as `farOff` wants it. */
const beyond = (road: TownRoad) => (here: number) => {
	const { origin, boxes, rounds } = farTown(road, here);
	return { origin, lists: [boxes, rounds] };
};
