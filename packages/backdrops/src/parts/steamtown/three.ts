import {
	BoxGeometry,
	BufferAttribute,
	BufferGeometry,
	Color,
	DataTexture,
	FloatType,
	Float32BufferAttribute,
	Mesh,
	NearestFilter,
	PlaneGeometry,
	RGBAFormat,
	ShaderMaterial,
	type IUniform,
	type Material,
	type Vector2,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "../climate/atmosphere";
import { createFeet } from "../megacity/feet";
import { floorVertex } from "../megacity/floor-glsl";
import { across, BLOCK, sectionOf, type Block } from "../megacity/kinds";
import { urbanVertex } from "../megacity/prop-glsl";
import { createSceneProps } from "../megacity/props";
import { createSteam } from "../megacity/steam";
import {
	createSceneTown,
	instanced,
	rowsOf,
	type Company,
	type Layer,
} from "../megacity/town";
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
import { townFragment } from "./wall-glsl";

/** For `createWeather` (../weather/three.ts): lamps burn warm in the mist, and what is built is outlined in ink. */
export const townFinish: Finish = {
	knee: 0.6,
	peak: 1,
	halvings: 3,
	glow: 1.15,
	veil: 0,
	ink: { strength: 0.85, wide: 1, keen: 10, reach: 80 },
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
/** The far town is chosen anew after so many metres. */
const FAR_EVERY = 60;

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

/** The numbers of the light here: grey-green air by day, and by night lamps in a sea-green dusk. */
const airAt = {
	dusk: [0.4, 0.575, 0.5],
	night: [0.28, 0.46, 0.49],
} as const;
const clamped = (value: number) => Math.min(1, Math.max(0, value));
function lightOf(light: Atmosphere, road: TownRoad, here: number) {
	const day = 1 - light.night;
	const lamps = Math.min(1, light.night * 1.15);
	const veil = Math.min(1, light.night * 2.2) * (0.2 + 0.62 * light.cloud);
	const air = (i: number) =>
		airAt.dusk[i]! * day + airAt.night[i]! * light.night;
	const glow = (i: number) => [0.085, 0.145, 0.135][i]! * lamps;
	const pale = light.skyAmbient.reduce((sum, c) => sum + c / 3, 0);
	const strong = 6.4 * (1 + 0.68 * day);
	// A square is lit by far more sky than a street: seen from it, all is taken a little darker.
	let wide = 0;
	for (let off = -6; off <= 6; off += 3) {
		const p = road.at(Math.max(0, here + off));
		const section = sectionOf(road, p);
		wide += (across(section, p.open, 1) + across(section, p.open, -1)) / 5;
	}
	const less = 1 - 0.34 * day * clamped((wide - 12) / 16);
	const tone = [
		(1 + 0.03 * day) * (1 - 0.16 * lamps),
		1 - 0.035 * day,
		(1 + 0.05 * day) * (1 + 0.12 * lamps),
	];
	return {
		veil,
		air,
		own: {
			lamps,
			reach: Math.min(
				light.visibility * 0.26,
				300 - 170 * Math.min(1, light.night * 1.5) * light.cloud,
			),
			haze: (i: number) =>
				(light.horizon[i]! * [0.95, 1, 0.92][i]! * (0.8 + 0.18 * day) +
					glow(i)) *
					(1 - veil) +
				air(i) * 0.6 * veil,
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
		// (Its props carry no pictures.)
		const blank = new DataTexture(new Uint8Array(4), 1, 1);
		blank.needsUpdate = true;
		uniforms.uArt = { value: blank };
		const pair = (shape: number) => ({
			look: new ShaderMaterial({
				uniforms,
				defines: { SHAPE: shape },
				vertexShader: townVertex,
				fragmentShader: townFragment,
				// What is cut out of a face ends softly.
				alphaToCoverage: true,
			}),
			caster: new ShaderMaterial({
				uniforms,
				defines: { SHAPE: shape },
				vertexShader: townVertex,
				fragmentShader: townCaster,
			}),
		});
		const box: Layer = {
			list: "boxes",
			unit: new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
			...pair(Shape.plain),
		};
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
		const steam = createSteam(uniforms);
		const feet = createFeet(uniforms, onGround);
		const props = createSceneProps(shapes, uniforms);
		const veil = createVeil();
		return {
			build: buildTown,
			layers: [box, round, moulded],
			floor: new ShaderMaterial({
				uniforms,
				vertexShader: floorVertex,
				fragmentShader: pavingFragment,
			}),
			company: [
				farOff(road, box, round),
				veil,
				{
					objects: props.meshes,
					casters: props.casters,
					put: (blocks, { here, base }) =>
						props.put(
							blocks.map((block) => seenOf(block, here)),
							here,
							base,
						),
					dispose: props.dispose,
				},
				{
					objects: [feet.mesh],
					put: (blocks, { eye, base }) => feet.put(blocks, eye, base),
					dispose: feet.dispose,
				},
				{
					objects: [steam.mesh],
					put: (blocks, { eye, base }) => steam.put(blocks, eye, base),
					dispose: steam.dispose,
				},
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
	const quad = new PlaneGeometry(2, 2);
	const material = new ShaderMaterial({
		uniforms,
		vertexShader: urbanVertex,
		fragmentShader: veilFragment,
		transparent: true,
		depthWrite: false,
	});
	const mesh = new Mesh(quad, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 12;
	return {
		objects: [mesh],
		set(air: (i: number) => number, thick: number) {
			(uniforms.uAir!.value as Color).setRGB(air(0), air(1), air(2));
			uniforms.uVeil!.value = thick;
			mesh.visible = thick > 0.002;
		},
		dispose() {
			quad.dispose();
			material.dispose();
		},
	};
}

/** The town beyond the street (./far.ts), chosen anew now and then. */
function farOff(
	first: TownRoad,
	...layers: readonly Pick<Layer, "unit" | "look">[]
): Company<District> {
	let road = first;
	let chosen = Number.NEGATIVE_INFINITY;
	let origin: readonly [number, number] = [0, 0];
	const meshes = layers.map(({ look }: { look: Material }) => {
		const mesh = new Mesh<BufferGeometry>(undefined, look);
		mesh.frustumCulled = false;
		return mesh;
	});
	return {
		objects: meshes,
		along(next) {
			road = next;
			chosen = Number.NEGATIVE_INFINITY;
		},
		light(_, __, { here, base }) {
			if (Math.abs(here - chosen) > FAR_EVERY) {
				const found = farTown(road, here);
				chosen = here;
				origin = found.origin;
				[found.boxes, found.rounds].forEach((values, i) => {
					meshes[i]!.geometry.dispose();
					meshes[i]!.geometry = instanced(layers[i]!.unit, rowsOf(values));
				});
			}
			for (const mesh of meshes)
				mesh.position.set(origin[0] - base[0], 0, origin[1] - base[1]);
		},
		dispose() {
			for (const mesh of meshes) mesh.geometry.dispose();
		},
	};
}
