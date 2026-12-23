import {
	AdditiveBlending,
	BoxGeometry,
	BufferAttribute,
	BufferGeometry,
	CanvasTexture,
	Color,
	CylinderGeometry,
	DataTexture,
	Float32BufferAttribute,
	Group,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	LinearFilter,
	LinearMipmapLinearFilter,
	Matrix4,
	Mesh,
	PlaneGeometry,
	RepeatWrapping,
	RGBAFormat,
	ShaderMaterial,
	Vector2,
	Vector3,
	Vector4,
	type IUniform,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "../climate/atmosphere";
import { createClimateUniforms } from "../climate/three";
import type { SceneSky } from "../sky/three";
import type { Finish } from "../post";
import { createSunShadows } from "../sun-shadows";
import { buildBlock } from "./block";
import { BARGE, createBoats } from "./boats";
import { boxVertex, casterFragment } from "./box-glsl";
import { layFloor } from "./floor";
import { createFeet } from "./feet";
import { floorFragment, floorVertex } from "./floor-glsl";
import { GRIME, paintGrime } from "./grime";
import { BLOCK, LAP, LOOP, STRIDE, type Block, type Road } from "./kinds";
import { streetShadowMap } from "./light-glsl";
import type { PropShapes } from "./load";
import { drawPropArt } from "./prop-art";
import { urbanFragment, urbanVertex } from "./prop-glsl";
import { createSceneProps } from "./props";
import { drawRooms } from "./rooms";
import { shopFragment } from "./shop-glsl";
import { signFragment } from "./sign-glsl";
import { drawPictures } from "./sign-pictures";
import { drawSigns } from "./signs";
import { createSteam } from "./steam";
import { createStrip } from "./strip";
import { createTowers } from "./towers";
import { wallFragment } from "./wall-glsl";

/** Metres kept behind the eye, built whole before it, and built only in outline beyond. */
const BEHIND = 30;
const NEAR = 190;
const FAR = 480;
/** The towers are chosen anew after so many metres. */
const TOWERS_EVERY = 60;
/** The near props and the steam are chosen anew after so many. */
const PUT_EVERY = 6;
/** Metres from the eye within which a block throws shadows. */
const CASTS = 60;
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
const slots = ["aPlace", "aSize", "aTint", "aRoad", "aBend"];

type Piece = { block: Block; meshes: Mesh[]; casters: Mesh[] };

/** A picture drawn on a canvas, small and far as well as near. */
function pictured(canvas: HTMLCanvasElement) {
	const texture = new CanvasTexture(canvas);
	texture.minFilter = LinearMipmapLinearFilter;
	texture.anisotropy = 4;
	return texture;
}
function grimeTexture() {
	const texture = new DataTexture(paintGrime(), GRIME, GRIME, RGBAFormat);
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.anisotropy = 8;
	texture.needsUpdate = true;
	return texture;
}

/**
 * A megacity's street for a three.js scene, made as one goes along its road: `group` goes into the
 * scene, whose sky (`heaven`, ../sky/three.ts) it is lit by. Before each picture: `keep` where the
 * eye is, then `light`. `shapes` (./load.ts) are disposed of with it.
 */
export function createSceneMegacity(
	renderer: WebGLRenderer,
	heaven: SceneSky,
	shapes: PropShapes,
	firstRoad: Road,
) {
	let road = firstRoad;
	const climate = createClimateUniforms();
	const strip = createStrip();
	const grime = grimeTexture();
	const signs = pictured(drawSigns());
	const pictures = pictured(drawPictures());
	const rooms = pictured(drawRooms());
	const art = pictured(drawPropArt());
	const uniforms: Record<string, IUniform> = {
		...heaven.map,
		...climate.uniforms,
		...strip.uniforms,
		uGrime: { value: grime },
		uSigns: { value: signs },
		uPictures: { value: pictures },
		uRooms: { value: rooms },
		uArt: { value: art },
		uHere: { value: 0 },
		uMade: { value: 0 },
		uFloor: { value: 0 },
		uLamps: { value: 0 },
		uHaze: { value: new Color() },
		uHazeDistance: { value: 300 },
		uUrban: { value: new Color() },
		uFill: { value: new Color() },
		uSunlight: { value: new Color() },
		uSteam: { value: new Color() },
		// (From 27 to 53 m up, over houses of 36.)
		uRoofs: { value: new Vector2(-9, 26) },
		uBoat: { value: new Vector4() },
		uShadowMap: { value: null },
		uShadowMatrix: { value: new Matrix4() },
		uShadowStrength: { value: 0 },
	};
	const material = (vertexShader: string, fragmentShader: string) =>
		new ShaderMaterial({ uniforms, vertexShader, fragmentShader });
	const looks = {
		walls: material(boxVertex, wallFragment),
		signs: material(boxVertex, signFragment),
		shops: material(boxVertex, shopFragment),
		floor: material(floorVertex, floorFragment),
		caster: new ShaderMaterial({
			vertexShader: boxVertex,
			fragmentShader: casterFragment,
		}),
		urban: new ShaderMaterial({
			uniforms,
			vertexShader: urbanVertex,
			fragmentShader: urbanFragment,
			transparent: true,
			blending: AdditiveBlending,
			depthWrite: false,
		}),
	};
	const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
	const round = new CylinderGeometry(0.5, 0.5, 1, 10, 1).translate(0, 0.5, 0);
	const quad = new PlaneGeometry(2, 2);
	const group = new Group();
	const urban = new Mesh(quad, looks.urban);
	urban.frustumCulled = false;
	urban.renderOrder = 12;
	const props = createSceneProps(shapes, uniforms, ["rail"]);
	const steam = createSteam(uniforms);
	const feet = createFeet(uniforms);
	group.add(urban, ...props.meshes, feet.mesh, steam.mesh);
	const shadows = createSunShadows(renderer, uniforms, streetShadowMap);
	shadows.casters.add(...props.casters);

	/** The world's x and z that the scene's places count from. */
	const base: [number, number] = [0, 0];
	const pieces = new Map<number, Piece>();
	const towersOf = (road: Road) => ({
		found: createTowers(road),
		at: Number.NEGATIVE_INFINITY,
		origin: [0, 0] as readonly [number, number],
	});
	let towers = towersOf(road);
	const skyline = new Mesh<BufferGeometry>(undefined, looks.walls);
	skyline.frustumCulled = false;
	group.add(skyline);
	/** Whether blocks came or went since the props were put out, and where that was. */
	let moved = true;
	let putAt = 0;

	function instanced(unit: BufferGeometry, values: number[]) {
		const geometry = new InstancedBufferGeometry();
		// (Copies: with a block's own numbers these go too.)
		geometry.setIndex(unit.index!.clone());
		for (const name of ["position", "normal"])
			geometry.setAttribute(name, unit.getAttribute(name).clone());
		const buffer = new InstancedInterleavedBuffer(
			Float32Array.from(values),
			STRIDE,
		);
		slots.forEach((name, i) =>
			geometry.setAttribute(
				name,
				new InterleavedBufferAttribute(buffer, i < 4 ? 4 : 3, i * 4),
			),
		);
		geometry.instanceCount = values.length / STRIDE;
		return geometry;
	}
	const standing = (mesh: Mesh, [x, z]: readonly [number, number]) => {
		mesh.frustumCulled = false;
		mesh.position.set(x - base[0], 0, z - base[1]);
		return mesh;
	};
	let boats = createBoats(road);
	const boat = new Mesh<BufferGeometry>(undefined, looks.walls);
	group.add(standing(boat, [0, 0]));
	function floorOf(index: number) {
		const { position, path, corners } = layFloor(road, index);
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
		geometry.setAttribute("aPath", new Float32BufferAttribute(path, 2));
		geometry.setIndex(new BufferAttribute(Uint16Array.from(corners), 1));
		return geometry;
	}
	function drop(index: number) {
		const piece = pieces.get(index);
		if (!piece) return;
		group.remove(...piece.meshes);
		shadows.casters.remove(...piece.casters);
		for (const { geometry } of piece.meshes) geometry.dispose();
		pieces.delete(index);
	}
	function make(index: number, coarse: boolean) {
		drop(index);
		const block = buildBlock(road, index, coarse);
		const kinds = [
			[box, block.boxes, looks.walls],
			[round, block.rounds, looks.walls],
			[box, block.signs, looks.signs],
			[box, block.shops, looks.shops],
		] as const;
		const built = kinds
			.filter(([, values]) => values.length)
			.map(([unit, values, look]) => new Mesh(instanced(unit, values), look));
		const meshes = [...built, new Mesh(floorOf(index), looks.floor)];
		for (const mesh of meshes) standing(mesh, block.origin);
		const casters = coarse
			? []
			: built.map(({ geometry }) =>
					standing(new Mesh(geometry, looks.caster), block.origin),
				);
		group.add(...meshes);
		if (casters.length) shadows.casters.add(...casters);
		pieces.set(index, { block, meshes, casters });
		const beside = [index - 1, index + 1].flatMap(
			(k) => pieces.get(k)?.block ?? [],
		);
		strip.write(road, block, beside);
		moved = true;
	}

	/** Where the eye is along the road, and what the barge's places count from. */
	let at = 0;
	let boatFrom: readonly [number, number] = [0, 0];
	/** Moves the barge under way on the quay near by. */
	function sail(clock: number) {
		const found = boats.at(at, BOATS, clock);
		boat.visible = !!found;
		const seen = uniforms.uBoat!.value as Vector4;
		if (!found) return seen.set(0, 0, 0, 0);
		const { block, s, u } = found;
		const data = (
			boat.geometry.getAttribute(slots[0]!) as
				InterleavedBufferAttribute | undefined
		)?.data;
		if (data?.array.length === block.boxes.length) {
			data.array.set(block.boxes);
			data.needsUpdate = true;
		} else {
			boat.geometry.dispose();
			boat.geometry = instanced(box, block.boxes);
		}
		boatFrom = block.origin;
		standing(boat, boatFrom);
		return seen.set(s - at, u, ...BARGE);
	}

	const focus = new Vector3();
	const origin = new Vector3();
	return {
		group,
		/** Another road: all that was built goes. */
		along(next: Road) {
			for (const index of pieces.keys()) drop(index);
			road = next;
			towers = towersOf(road);
			boats = createBoats(road);
			moved = true;
		},
		/**
		 * Builds what is missing round the eye, `here` metres along the road at `eye` (x and z in the
		 * world): one block a picture, or with `whole` all of it at once.
		 */
		keep(here: number, eye: readonly [number, number], whole: boolean) {
			const first = Math.max(0, Math.floor((here - BEHIND) / BLOCK));
			const near = Math.floor((here + NEAR) / BLOCK);
			// (No more than the strip holds.)
			const last = Math.min(
				Math.floor((here + FAR) / BLOCK) - 1,
				first + Math.floor(LOOP / BLOCK) - 1,
			);
			for (const index of pieces.keys())
				if (index < first || index > last) {
					drop(index);
					moved = true;
				}
			for (let index = first; index <= last; index++) {
				const coarse = index > near;
				if (pieces.get(index)?.block.coarse === coarse) continue;
				make(index, coarse);
				if (!whole) break;
			}
			if (Math.abs(here - towers.at) > TOWERS_EVERY) {
				const { origin, boxes } = towers.found.near(here);
				skyline.geometry.dispose();
				skyline.geometry = instanced(box, boxes);
				standing(skyline, origin);
				Object.assign(towers, { at: here, origin });
			}
			const blocks = [...pieces.values()].map(({ block }) => block);
			if (moved || Math.abs(here - putAt) > PUT_EVERY) {
				props.put(blocks, here, base);
				steam.put(blocks, eye, base);
				feet.put(blocks, eye, base);
				putAt = here;
				moved = false;
			}
			let made = first;
			while (pieces.has(made)) made++;
			uniforms.uHere!.value = here % LAP;
			at = here;
			uniforms.uMade!.value = made * BLOCK - here;
			uniforms.uFloor!.value = road.at(here).y;
		},
		/** Has the scene's places count from another point of the world. */
		rebase(x: number, z: number) {
			base[0] = x;
			base[1] = z;
			for (const { block, meshes, casters } of pieces.values())
				for (const mesh of [...meshes, ...casters])
					standing(mesh, block.origin);
			standing(skyline, towers.origin);
			standing(boat, boatFrom);
			moved = true;
		},
		/** The light then. `eye` and `forward` are in the scene. Draws the sun's map of shadows. */
		light(light: Atmosphere, clock: number, eye: Vector3, forward: Vector3) {
			climate.set(light, clock);
			sail(clock);
			const day = 1 - light.night;
			const lamps = Math.min(1, light.night * 1.15);
			const urbanLight = [0.27, 0.225, 0.37].map((c) => c * lamps);
			const set = (name: string, of: (i: number) => number) =>
				(uniforms[name]!.value as Color).setRGB(of(0), of(1), of(2));
			uniforms.uLamps!.value = lamps;
			// Between the houses the air is thick: nothing is seen as far as over open land.
			uniforms.uHazeDistance!.value = light.visibility * 0.3;
			set("uUrban", (i) => urbanLight[i]!);
			set(
				"uHaze",
				(i) => light.horizon[i]! * (0.88 + 0.1 * day) + urbanLight[i]! * 1.35,
			);
			// What comes down between the houses has been thrown from wall to wall: less blue than the sky.
			const pale = light.skyAmbient.reduce((sum, c) => sum + c / 3, 0);
			const strong = 6.4 * (1 + 0.62 * day - 0.24 * lamps);
			set(
				"uFill",
				(i) =>
					strong *
					(light.skyAmbient[i]! * (0.6 - 0.35 * day) +
						pale * ([0.45, 0.4, 0.44][i]! + [0.33, 0.35, 0.27][i]! * day)),
			);
			set(
				"uSunlight",
				(i) => light.sunColour[i]! * light.sunStrength * 2.1 * day,
			);
			set(
				"uSteam",
				(i) =>
					light.skyAmbient[i]! * 1.7 +
					urbanLight[i]! * 0.7 +
					[0.2, 0.17, 0.15][i]! * lamps,
			);
			focus.copy(eye).addScaledVector(forward, 24);
			if (!shadows.aim(light, focus, origin.set(base[0], 0, base[1]))) return;
			for (const { casters } of pieces.values())
				for (const caster of casters)
					caster.visible = caster.position.distanceTo(eye) < CASTS + BLOCK;
			shadows.draw();
		},
		/** 0 to 1: how far the road is roofed over at `here`; as much rain and snow is kept off. */
		coveredAt: strip.coveredAt,
		/** What the walls on the `side` there throw on one who walks by. */
		lightAt: strip.lightAt,
		dispose() {
			for (const index of pieces.keys()) drop(index);
			skyline.geometry.dispose();
			boat.geometry.dispose();
			for (const look of Object.values(looks)) look.dispose();
			for (const geometry of [box, round, quad]) geometry.dispose();
			for (const texture of [grime, signs, pictures, rooms, art])
				texture.dispose();
			props.dispose();
			steam.dispose();
			feet.dispose();
			strip.dispose();
			shadows.dispose();
		},
	};
}
export type SceneMegacity = ReturnType<typeof createSceneMegacity>;
