import {
	AmbientLight,
	BackSide,
	BufferAttribute,
	Color,
	DirectionalLight,
	DoubleSide,
	Matrix4,
	Mesh,
	PerspectiveCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	SphereGeometry,
	Vector3,
	WebGLRenderer,
} from "three";
import { createRandom } from "../../web/src/domains/avatar/backdrop-gl";
import { building } from "../../web/src/domains/avatar/buildings/build";
import type { District } from "../../web/src/domains/avatar/buildings/kinds";
import { createSceneBuildings } from "../../web/src/domains/avatar/buildings/three";
import { layBlocks, planOf } from "../../web/src/domains/avatar/buildings/town";
import { createWriter } from "../../web/src/domains/avatar/buildings/writer";
import {
	atmosphere,
	inputsOf,
} from "../../web/src/domains/avatar/climate/atmosphere";
import type { SceneryChoice } from "../../web/src/domains/avatar/climate/choice";
import {
	common,
	groundNoise,
	landLight,
} from "../../web/src/domains/avatar/climate/glsl";
import { createClimateUniforms } from "../../web/src/domains/avatar/climate/three";
import type { CraftKind } from "../../web/src/domains/avatar/craft/kinds";
import { buildCraft } from "../../web/src/domains/avatar/craft/three";
import { duneLandGlsl, sandSkinGlsl } from "../../web/src/domains/avatar/dunes";
import { createSceneDunes } from "../../web/src/domains/avatar/dunes/three";
import { meadowGround, verge } from "../../web/src/domains/avatar/grass/glsl";
import { createGrass } from "../../web/src/domains/avatar/grass/three";
import { createMeadowUniforms } from "../../web/src/domains/avatar/grass/uniforms";
import { bendGlsl, landNoiseGlsl } from "../../web/src/domains/avatar/noise";
import {
	countryRoad,
	footpath,
	type PathShape,
	type Paving,
} from "../../web/src/domains/avatar/paths/kinds";
import {
	createBed,
	layPath,
	pathThrough,
} from "../../web/src/domains/avatar/paths/lay";
import {
	edgeOf,
	footpathSection,
	roadSection,
} from "../../web/src/domains/avatar/paths/section";
import { createScenePaths } from "../../web/src/domains/avatar/paths/three";
import type { RockName } from "../../web/src/domains/avatar/rocks/kinds";
import {
	scatter,
	type Pattern,
} from "../../web/src/domains/avatar/rocks/scatter";
import { createSceneRocks } from "../../web/src/domains/avatar/rocks/three";
import type { ShoalPlan } from "../../web/src/domains/avatar/shoal/flock";
import { createSceneShoals } from "../../web/src/domains/avatar/shoal/three";
import { createSceneSky } from "../../web/src/domains/avatar/sky/three";
import {
	createSunShadows,
	shadowGlsl,
	type ShadowMap,
} from "../../web/src/domains/avatar/sun-shadows";

/**
 * One part at a time on bare ground, to look at while a theme is put together from them: what is
 * asked for comes back as a picture (docs/avatar-parts.md).
 */
const shadowMap: ShadowMap = {
	size: 2048,
	half: 30,
	away: 120,
	far: 260,
	soft: 0.08,
	lift: 0.03,
	bias: 0.02,
};
/** The same for a stretch of town. */
const wideMap: ShadowMap = {
	...shadowMap,
	half: 90,
	away: 200,
	far: 420,
	soft: 0.2,
	lift: 0.08,
	bias: 0.05,
};
/** Gently uneven, as ground is. */
const groundAt = (x: number, z: number) =>
	0.18 * Math.sin(x * 0.45 + 0.6) + 0.14 * Math.sin(z * 0.6 + x * 0.2);

const litBy = (map: ShadowMap) => /* glsl */ `
${common}
${shadowGlsl(map)}
/** A dull surface in the land's light, hazed and weathered. */
vec3 landLit(vec3 colour, vec3 n, vec3 world, float open) {
	vec3 toEye = cameraPosition - world;
	float far = length(toEye);
	vec3 view = toEye / far;
	float sun = max(dot(n, uSunDir), 0.0) * uSunStrength * (1.0 - shadowAt(world, n) * uShadowStrength);
	vec3 light = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) * open + uSunColour * sun;
	return fogged(weathered(colour * light, n, view, light, 0.85), far, view);
}
`;
const throughMatrices = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vNormal = normal;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export type RocksAsked = {
	rocks: {
		kind: RockName;
		pattern: Pattern;
		at: [number, number];
		across: number;
		seed: number;
		/** One of the kind's shapes, whatever the seed says. */
		shape?: number;
	}[];
	choice: Partial<SceneryChoice>;
	/** The eye and what it looks at. */
	eye: [number, number, number];
	to: [number, number, number];
	fov?: number;
	size?: [number, number];
};

type View = Pick<RocksAsked, "eye" | "to" | "fov" | "size">;
/** An empty scene and an eye; `shot` takes its picture, once, and lets it go. */
function studio(asked: View) {
	const [width, height] = asked.size ?? [1600, 900];
	const renderer = new WebGLRenderer({ antialias: true });
	renderer.setSize(width, height, false);
	const scene = new Scene();
	const camera = new PerspectiveCamera(
		asked.fov ?? 40,
		width / height,
		0.1,
		5000,
	);
	camera.position.set(...asked.eye);
	camera.lookAt(...asked.to);
	camera.updateMatrixWorld();
	return {
		renderer,
		scene,
		camera,
		shot() {
			renderer.render(scene, camera);
			const url = renderer.domElement.toDataURL("image/png");
			const error = renderer.getContext().getError();
			renderer.dispose();
			renderer.forceContextLoss();
			return { url, error };
		},
	};
}

/** Ground, sky, sun and an eye. The ground: uneven with small shadows, level with those of a town, or the caller's own. */
function stage(
	asked: Omit<RocksAsked, "rocks">,
	floor: "uneven" | "level" | "own" = "uneven",
) {
	const map = floor === "level" ? wideMap : shadowMap;
	const { renderer, scene, camera, shot } = studio(asked);
	const climate = createClimateUniforms();
	const sky = createSceneSky(renderer);
	const uniforms: Record<string, { value: unknown }> = {
		...climate.uniforms,
		...sky.map,
		uShadowMap: { value: null },
		uShadowMatrix: { value: new Matrix4() },
		uShadowStrength: { value: 0 },
	};
	const light = atmosphere(
		inputsOf(new Date(2026, 9, 10, 14), {
			time: "day",
			season: "summer",
			weather: "clear",
			...asked.choice,
		}),
	);
	if (floor !== "own") {
		const ground = new PlaneGeometry(400, 400, 800, 800).rotateX(-Math.PI / 2);
		const at = ground.getAttribute("position");
		for (let i = 0; i < at.count; i++)
			at.setY(i, floor === "level" ? 0 : groundAt(at.getX(i), at.getZ(i)));
		ground.computeVertexNormals();
		scene.add(
			new Mesh(
				ground,
				new ShaderMaterial({
					uniforms,
					vertexShader: throughMatrices,
					fragmentShader: `varying vec3 vWorld; varying vec3 vNormal; ${litBy(map)}
void main() {
		float grit = hash(floor(vWorld * 60.0)) - 0.5;
		gl_FragColor = vec4(landLit(vec3(0.5, 0.49, 0.45) * (1.0 + 0.1 * grit), normalize(vNormal), vWorld, 1.0), 1.0);
}`,
				}),
			),
		);
	}
	scene.add(
		new Mesh(
			new SphereGeometry(4000),
			new ShaderMaterial({
				uniforms,
				side: BackSide,
				vertexShader: throughMatrices,
				fragmentShader: `varying vec3 vWorld; ${common}
void main() { gl_FragColor = vec4(skyAt(normalize(vWorld - cameraPosition)), 1.0); }`,
			}),
		),
	);
	const shadows = createSunShadows(renderer, uniforms, map);
	return {
		renderer,
		scene,
		camera,
		uniforms,
		shadows,
		light,
		draw() {
			climate.set(light, 0);
			sky.update(light.sky);
			if (
				shadows.aim(
					light,
					new Vector3(asked.to[0], 0, asked.to[2]),
					new Vector3(),
				)
			)
				shadows.draw();
			return shot();
		},
	};
}

function showRocks(asked: RocksAsked) {
	const { scene, uniforms, shadows, draw } = stage(asked);
	const rocks = asked.rocks.flatMap(({ seed, ...how }) =>
		scatter({ ...how, ground: groundAt, random: createRandom(seed * 7919) }),
	);
	const drawn = createSceneRocks({
		uniforms,
		light: `${litBy(shadowMap)}
vec3 lit(Rock rock, vec3 world) { return landLit(rock.colour, rock.normal, world, rock.open); }`,
	});
	const group = drawn.place(rocks);
	scene.add(group);
	const dark = new ShaderMaterial({
		side: DoubleSide,
		vertexShader: throughMatrices,
		fragmentShader: "void main() { gl_FragColor = vec4(1.0); }",
	});
	for (const mesh of group.children)
		shadows.casters.add(new Mesh((mesh as Mesh).geometry, dark));
	return { ...draw(), rocks: rocks.length };
}
/** One stretch of town, built once and stood `yaw` round about the middle of its first street. */
export type TownAsked = Omit<RocksAsked, "rocks"> & {
	district: District;
	long: number;
	deep: number;
	/** Radians about y. */
	yaw: number;
	seed: number;
};
function showTown(asked: TownAsked) {
	const { scene, uniforms, shadows, draw } = stage(asked, "level");
	const { district, long, deep, yaw, seed } = asked;
	const out = createWriter();
	const turned = out.turned({ at: [0, 0, 0], yaw });
	for (const lot of layBlocks({
		from: -long / 2,
		to: long / 2,
		front: [2, 4],
		back: deep,
		district,
		urban: () => 0.7,
		random: createRandom(seed * 7919),
	})) {
		const random = createRandom(lot.seed);
		const plan = planOf(lot, { random, near: true });
		if (plan) building(turned, plan, random);
	}
	const buildings = createSceneBuildings({ uniforms, shadow: wideMap });
	const town = buildings.build(out.values);
	scene.add(town.group);
	shadows.casters.add(town.casters);
	return { ...draw(), boxes: out.values.box.length };
}

export type MeadowAsked = Omit<RocksAsked, "rocks"> & {
	/** What lies through it: a path for feet, or a road with such a pavement on either side. */
	path: Paving | { road: Paving };
	/** Its middle line's places, x and z; without them it winds away before the eye. */
	through?: [number, number][];
};
/** A meadow with a path through it. */
function showMeadow(asked: MeadowAsked) {
	const { scene, uniforms, light, draw } = stage(asked, "own");
	const meadow = createMeadowUniforms();
	meadow.set(light);
	Object.assign(uniforms, meadow.uniforms);
	const { path } = asked;
	const road = typeof path === "object";
	const shape: PathShape = road
		? { ...countryRoad, left: "pavement" }
		: footpath(path);
	const line = pathThrough(
		(
			asked.through ??
			(road
				? [
						[-40, 4],
						[0, -3],
						[40, -7],
						[80, -24],
					]
				: [
						[-24, 9],
						[-6, 1.5],
						[7, -1.6],
						[20, -2.5],
						[36, -11],
						[70, -14],
					])
		).map(([x, z]) => [x!, groundAt(x!, z!), z!] as const),
	);
	const bed = createBed(line, shape);
	/** Metres from the path's middle to its hard edge, and to where the meadow begins. */
	const edge = Math.max(edgeOf(shape, 1), edgeOf(shape, -1));
	const vergeEnd = edge + 1;
	const ground = new PlaneGeometry(300, 300, 750, 750).rotateX(-Math.PI / 2);
	const at = ground.getAttribute("position");
	const off = new Float32Array(at.count);
	for (let i = 0; i < at.count; i++) {
		const [x, z] = [at.getX(i), at.getZ(i)];
		at.setY(i, bed.ground(x, z, groundAt(x, z)));
		off[i] = bed.nearest(x, z).away;
	}
	ground.computeVertexNormals();
	ground.setAttribute("aOff", new BufferAttribute(off, 1));
	const grass = createGrass({ uniforms, verge: vergeEnd, shadow: shadowMap });
	const paths = createScenePaths({
		uniforms,
		...(shape.kind === "road"
			? { shape, pavings: [road ? path.road : path] }
			: { shape }),
		beside: `${meadowGround(vergeEnd)}${verge}`,
		shadow: shadowMap,
	});
	scene.add(
		new Mesh(
			ground,
			new ShaderMaterial({
				uniforms,
				vertexShader: throughMatrices.replace(
					"void main() {",
					"attribute float aOff; varying float vOff;\nvoid main() {\n\tvOff = aOff;",
				),
				fragmentShader: `varying vec3 vWorld; varying vec3 vNormal; varying float vOff;
${common}
${shadowGlsl(shadowMap)}
${landLight}
${groundNoise}
${meadowGround(vergeEnd)}
void main() {
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	float mu = max(dot(toEye / distance, n), 0.0);
	vec2 p = vWorld.xz;
	float pixel = max(fwidth(p.x), fwidth(p.y));
	Turf here = meadowGround(p, fbm2(p / 35.0), noise2(p / 1.3), pixel, 0.0, mu, vOff, distance);
	float covers = 0.0008 * distance / max(mu, 0.02);
	vec3 colour = mix(here.colour, grassFloor(here.colour, p, covers), matSeen(covers));
	// Beside the path the ground takes the light as the path's own edge does.
	n = normalize(mix(n, vec3(0.0, 1.0, 0.0), levelled(vOff)));
	// Snow, rain and light as the path has them (../../web/src/domains/avatar/paths/glsl.ts).
	float snowy = uCover * smoothstep(0.3, 0.8, n.y);
	colour = mix(colour, snowColour, snowy) * (1.0 - 0.32 * uWet * (1.0 - snowy));
	colour *= litWith(n, shadowAt(vWorld, n));
	gl_FragColor = vec4(fogged(colour, distance, toEye / distance), 1.0);
}`,
			}),
		),
		paths.build(
			layPath(line, () =>
				shape.kind === "road"
					? roadSection(shape, { paving: road ? path.road : path })
					: footpathSection(shape),
			),
		),
		...grass.meshes,
	);
	const [x, , z] = asked.eye;
	grass.update({
		eye: [x, z],
		forward: [asked.to[0] - x, asked.to[2] - z],
		base: [0, 0],
		ground(x, z, into) {
			const { away } = bed.nearest(x, z);
			into[0] = bed.ground(x, z, groundAt(x, z));
			into[1] = away;
			into[2] = 0;
			into[3] = away > edge + 0.1 ? 1 : 0;
			return true;
		},
	});
	return draw();
}

/** Craft side by side as they are built, 2 across at the most, in plain light before the dark. */
export type CraftAsked = View & {
	craft: { kind: CraftKind; design: number; at: [number, number, number] }[];
};
function showCraft(asked: CraftAsked) {
	const { scene, shot } = studio(asked);
	scene.background = new Color(0x0b0e14);
	const sun = new DirectionalLight(0xfff4e6, 4);
	sun.position.set(3, 4, 5);
	scene.add(sun, new AmbientLight(0x8fa3c0, 0.5));
	const styles = asked.craft.map(({ kind, design, at }) => {
		const craft = buildCraft(kind, design);
		craft.position.set(...at);
		craft.rotation.set(0.25, 0.7, 0);
		scene.add(craft);
		return `${kind}: ${craft.userData.style}`;
	});
	return { ...shot(), styles };
}

/** Shoals in plain water, as they are laid out or once they have swum for `seconds`; and a `tuna`, that the caller moves itself. */
export type ShoalsAsked = View & {
	shoals: ShoalPlan[];
	seconds: number;
	tuna?: { at: [number, number, number]; size: number };
};
async function showShoals(asked: ShoalsAsked) {
	const { scene, camera, shot } = studio(asked);
	const water = [0.1, 0.27, 0.36] as const;
	const all = asked.shoals.reduce((sum, { count }) => sum + count, 0);
	const shoals = createSceneShoals({
		uniforms: {},
		room: {
			sardine: all,
			lantern: all,
			reef: all,
			bream: all,
			rattail: all,
			tuna: 1,
		},
		light: {
			vertex: "void fishLight(vec3 world, vec3 fromEye) {}",
			fragment: /* glsl */ `
vec4 fishLit(Fish fish, vec3 fromEye) {
	vec3 water = vec3(${water.join(", ")});
	vec3 light = mix(vec3(0.35, 0.5, 0.58), vec3(1.05), 0.5 + 0.5 * fish.normal.y);
	vec3 colour = mix(pow(fish.colour, vec3(1.0 / 2.2)), vec3(0.62, 0.74, 0.78), 0.6 * fish.silver) * light + pow(fish.glow, vec3(1.0 / 2.2));
	return vec4(mix(water, colour, exp(-0.05 * length(fromEye))), 1.0);
}`,
		},
	});
	// (The colour is written as it is, by its own shader: three.js would take it for linear light.)
	scene.background = new Color().setRGB(...water, "srgb");
	scene.add(shoals.group);
	await shoals.load();
	const wide = Math.tan(((camera.fov / 2) * Math.PI) / 180) * camera.aspect;
	const picture = (time: number, step: number) =>
		shoals.update({
			here: asked.shoals,
			floorUnder: () => undefined,
			craft: { x: 1e4, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
			hunters: new Float32Array(0),
			view: { ...camera.position, wide },
			time,
			step,
		});
	if (!asked.seconds) picture(0, 0);
	if (asked.tuna) {
		const { at, size } = asked.tuna;
		shoals.put(
			"tuna",
			new Float32Array([...at, size, 1, 0, 0, 0, 0, 0, 1, 0.5]),
			1,
		);
	}
	const step = 1 / 30;
	for (let time = step; time < asked.seconds; time += step) {
		picture(time, step);
		await new Promise((next) => setTimeout(next, 8));
	}
	const fish = shoals.fish;
	const shown = shot();
	shoals.dispose();
	return { ...shown, fish };
}

/** The sand sea, seen from `eye` metres above its sand. */
export type DunesAsked = Omit<RocksAsked, "rocks"> & {
	/** Where in the endless land the scene's middle lies, metres. */
	origin: [number, number];
};
async function showDunes(asked: DunesAsked) {
	const { renderer, scene, camera, uniforms, draw } = stage(asked, "own");
	const dunes = createSceneDunes(renderer);
	await new Promise<void>((done, failed) =>
		dunes.make(done, () => failed(new Error("no dunes"))),
	);
	const [originX, originZ] = asked.origin;
	const heightAt = (x: number, z: number) =>
		dunes.land!.heightAt(originX + x, originZ + z);
	const [x, up, z] = asked.eye;
	const under = heightAt(x, z);
	camera.position.y = under + up;
	camera.lookAt(asked.to[0], under + asked.to[1], asked.to[2]);
	camera.updateMatrixWorld();
	dunes.aim(originX + x, originZ + z, originX, originZ);
	// A grid of a metre's step round the eye, wider further off.
	const ground = new PlaneGeometry(2, 2, 480, 480).rotateX(-Math.PI / 2);
	const at = ground.getAttribute("position");
	const away = (u: number) => 1400 * (0.17 * u + 0.83 * u * u * u);
	for (let i = 0; i < at.count; i++) {
		const [px, pz] = [x + away(at.getX(i)), z + away(at.getZ(i))];
		at.setXYZ(i, px, heightAt(px, pz), pz);
	}
	/** 1: red where the shader and the page do not agree how high the sand is, near by. */
	const off = { value: 1 };
	const sand = new Mesh(
		ground,
		new ShaderMaterial({
			uniforms: { ...uniforms, ...dunes.uniforms, uOff: off },
			vertexShader: throughMatrices,
			fragmentShader: `varying vec3 vWorld;
${litBy(shadowMap)}
${landNoiseGlsl}
${bendGlsl}
${duneLandGlsl}
${sandSkinGlsl}
uniform vec2 uDunesAt;
uniform float uOff;
void main() {
	vec2 q = vWorld.xz + uDunesAt;
	vec2 dx = dFdx(q);
	vec2 dy = dFdy(q);
	float bare;
	float dunes;
	vec3 land = dunesAt(q, dx, dy, bare, dunes);
	if (uOff > 0.5) {
		float near = 1.0 - step(150.0, distance(vWorld, cameraPosition));
		gl_FragColor = vec4(near * step(0.5, abs(land.x - vWorld.y)), near, 0.0, 1.0);
		return;
	}
	Sand sand = sandSkin(vec3(q.x, vWorld.y, q.y), land, bare, dunes, dx, dy, max(length(dx), length(dy)), 1.0);
	// (Its colour is in linear light, the land's light is not.)
	gl_FragColor = vec4(landLit(pow(sand.colour, vec3(1.0 / 2.2)), sand.normal, vWorld, 1.0), 1.0);
}`,
		}),
	);
	sand.frustumCulled = false;
	scene.add(sand);
	renderer.render(scene, camera);
	const gl = renderer.getContext();
	const [wide, high] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
	const seen = new Uint8Array(wide * high * 4);
	gl.readPixels(0, 0, wide, high, gl.RGBA, gl.UNSIGNED_BYTE, seen);
	let near = 0;
	let wrong = 0;
	for (let i = 0; i < seen.length; i += 4)
		if (seen[i + 1]! > 250 && seen[i + 2]! < 5) {
			near++;
			if (seen[i]! > 127) wrong++;
		}
	off.value = 0;
	const shown = draw();
	dunes.stop();
	return { ...shown, near, wrong };
}
Object.assign(window, {
	showRocks,
	showTown,
	showMeadow,
	showCraft,
	showShoals,
	showDunes,
});
