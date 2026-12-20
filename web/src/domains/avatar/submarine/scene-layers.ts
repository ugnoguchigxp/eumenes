import {
	BufferAttribute,
	BufferGeometry,
	Color,
	CustomBlending,
	DoubleSide,
	DynamicDrawUsage,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InstancedMesh,
	InterleavedBufferAttribute,
	Matrix4,
	Mesh,
	OneFactor,
	OneMinusSrcAlphaFactor,
	PlaneGeometry,
	Points,
	Scene,
	ShaderMaterial,
	Vector3,
	Vector4,
} from "three";
import { createBodies } from "./bodies";
import { capacity, LIFE_STRIDE, species, type Species } from "./life";
import { mixSeed, random } from "./noise";
import { shapeNames, type Part, type ShapeName } from "./parts";
import {
	backgroundShaders,
	glassShaders,
	lifeShaders,
	speckShaders,
} from "./shaders";
import type { Build } from "./sights";
import { greyed, LAMP } from "./water";

/** The layers of the scene that stay the same from frame to frame, made once each. */

export const MOVERS = 32;

/** The uniforms every lit thing in the water shares: the eye, the light and the water. */
export function sharedUniforms() {
	return {
		uEye: { value: new Vector3() },
		uForward: { value: new Vector3(1, 0, 0) },
		uRight: { value: new Vector3(0, 0, 1) },
		uTime: { value: 0 },
		uWater: { value: new Color() },
		uSun: { value: new Color() },
		uAmbient: { value: new Color() },
		uAbsorb: { value: new Vector3() },
		uVisibility: { value: 40 },
		uLamps: { value: 0 },
		uLampColour: { value: new Color(...LAMP) },
		uSpots: { value: [0, 1].map(() => new Vector3(1, 0, 0)) },
		uCaustics: { value: 0 },
		uSunDir: { value: new Vector3(0, 1, 0) },
		uSpotShadowMap: { value: null as unknown },
		uSpotShadowL: { value: new Matrix4() },
		uSpotShadowR: { value: new Matrix4() },
		uSpotShadowStrength: { value: 0 },
		uLights: { value: [0, 1, 2, 3].map(() => new Vector4(0, 0, 0, 0)) },
		uLightColours: { value: [0, 1, 2, 3].map(() => new Vector3()) },
		uBreach: { value: 0 },
		uLevel: { value: 0 },
	};
}
export type Shared = ReturnType<typeof sharedUniforms>;

/** The open water, the surface and the sky behind everything. */
export function backgroundLayer(scene: Scene, shared: Shared) {
	const backUniforms = {
		...shared,
		uInverse: { value: new Matrix4() },
		uAir: { value: 0 },
		uUp: { value: new Color() },
		uBelow: { value: new Color() },
		uSurface: { value: 0 },
		uShafts: { value: 0 },
		uDepth: { value: 0 },
		uSkyTop: { value: new Color() },
		uHorizon: { value: new Color() },
		uSunColour: { value: new Color() },
		uSunStrength: { value: 1 },
		uNight: { value: 0 },
		uSeaHeight: { value: 1 },
		uIsland: { value: new Vector4() },
		uSpout: { value: new Vector4() },
		uBirds: { value: new Vector4() },
	};
	const full = new PlaneGeometry(2, 2);
	const background = new Mesh(
		full,
		new ShaderMaterial({
			uniforms: backUniforms,
			vertexShader: backgroundShaders.vertex,
			fragmentShader: backgroundShaders.fragment,
			depthTest: false,
			depthWrite: false,
		}),
	);
	background.frustumCulled = false;
	background.renderOrder = -2;
	scene.add(background);
	return { backUniforms, background, full };
}

/** Cars and work boats moving through the sight. */
export function moverLayer(
	scene: Scene,
	shapes: Record<ShapeName, BufferGeometry>,
	solid: ShaderMaterial,
) {
	const moverGeometry = shapes.ball.clone();
	moverGeometry.setAttribute(
		"aGlow",
		new InstancedBufferAttribute(new Float32Array(MOVERS * 4), 4),
	);
	moverGeometry.setAttribute(
		"aEmit",
		new InstancedBufferAttribute(new Float32Array(MOVERS * 3), 3),
	);
	moverGeometry.setAttribute(
		"aSway",
		new InstancedBufferAttribute(new Float32Array(MOVERS * 2), 2),
	);
	const movers = new InstancedMesh(moverGeometry, solid, MOVERS);
	movers.instanceMatrix.setUsage(DynamicDrawUsage);
	movers.frustumCulled = false;
	movers.count = 0;
	movers.setColorAt(0, new Color());
	scene.add(movers);
	return { movers, moverGeometry };
}

/** The animals, one instanced draw a kind. */
export function lifeLayer(scene: Scene, shared: Shared) {
	const bodies = createBodies();
	const lifeMeshes = {} as Record<
		Species,
		{
			mesh: Mesh;
			geometry: InstancedBufferGeometry;
			buffer: InstancedInterleavedBuffer;
		}
	>;
	const glowColours: Record<Species, [number, number, number]> = {
		fish: [0, 0, 0],
		tuna: [0, 0, 0],
		dolphin: [0, 0, 0],
		humpback: [0, 0, 0],
		sperm: [0, 0, 0],
		jelly: greyed([0.32, 0.5, 0.62]),
		angler: greyed([0.55, 0.85, 0.82]),
		gulper: greyed([0.7, 0.4, 0.5]),
		turtle: [0, 0, 0],
		manta: [0, 0, 0],
		whaleshark: [0, 0, 0],
		hammerhead: [0, 0, 0],
		squid: [0, 0, 0],
		giantsquid: [0, 0, 0],
		sunfish: [0, 0, 0],
		siphonophore: greyed([0.46, 0.6, 0.78]),
		oarfish: [0, 0, 0],
	};
	for (const kind of species) {
		const geometry = new InstancedBufferGeometry();
		const base = bodies[kind];
		geometry.setIndex(base.index);
		for (const name of ["position", "normal", "aAlong", "aMark"])
			geometry.setAttribute(name, base.getAttribute(name));
		const buffer = new InstancedInterleavedBuffer(
			new Float32Array(capacity[kind] * LIFE_STRIDE),
			LIFE_STRIDE,
		);
		buffer.setUsage(DynamicDrawUsage);
		geometry.setAttribute("aAt", new InterleavedBufferAttribute(buffer, 4, 0));
		geometry.setAttribute("aDir", new InterleavedBufferAttribute(buffer, 4, 4));
		geometry.setAttribute(
			"aTint",
			new InterleavedBufferAttribute(buffer, 4, 8),
		);
		geometry.instanceCount = 0;
		const defines: Record<string, string> = {};
		if (kind === "dolphin" || kind === "humpback" || kind === "sperm")
			defines.SWIM_UP = "1";
		if (kind === "jelly") defines.JELLY = "1";
		// Wings flap from the body's edge; a turtle's shell stays still between its flippers.
		if (kind === "manta") defines.FLAP_ROOT = "0.06";
		if (kind === "turtle") defines.FLAP_ROOT = "0.22";
		if (defines.FLAP_ROOT) defines.FLAP = "1";
		const material = new ShaderMaterial({
			uniforms: {
				...shared,
				uGlowColour: { value: new Color(...glowColours[kind]) },
			},
			defines,
			vertexShader: lifeShaders.vertex,
			fragmentShader: lifeShaders.fragment,
			side: DoubleSide,
			transparent: kind === "jelly",
			depthWrite: kind !== "jelly",
		});
		const mesh = new Mesh(geometry, material);
		mesh.frustumCulled = false;
		if (kind === "jelly") mesh.renderOrder = 3;
		scene.add(mesh);
		lifeMeshes[kind] = { mesh, geometry, buffer };
	}
	return { lifeMeshes, bodies };
}

/** Specks: snow, glow, plankton, bubbles, smoke, and bubbles at the glass. */
export function speckLayer(scene: Scene, shared: Shared, seed: number) {
	const speckCounts = [1600, 500, 500, 520, 300, 200];
	const total = speckCounts.reduce((a, b) => a + b, 0);
	const seeds = new Float32Array(total * 4);
	const kinds = new Float32Array(total);
	{
		const next = random(mixSeed(seed, 31337));
		let i = 0;
		speckCounts.forEach((count, kind) => {
			for (let k = 0; k < count; k++, i++) {
				seeds.set([next(), next(), next(), next()], i * 4);
				kinds[i] = kind;
			}
		});
	}
	const speckGeometry = new BufferGeometry();
	speckGeometry.setAttribute(
		"position",
		new BufferAttribute(new Float32Array(total * 3), 3),
	);
	speckGeometry.setAttribute("aSeed", new BufferAttribute(seeds, 4));
	speckGeometry.setAttribute("aKind", new BufferAttribute(kinds, 1));
	const speckUniforms = {
		...shared,
		uAnchor: { value: new Vector3() },
		uScale: { value: 400 },
		uSnow: { value: 0 },
		uGlow: { value: 0 },
		uPlankton: { value: 0 },
		uNearBubbles: { value: 0 },
		uSources: { value: [0, 1, 2, 3].map(() => new Vector4()) },
		uSpread: { value: [0, 0, 0, 0] },
	};
	const specks = new Points(
		speckGeometry,
		new ShaderMaterial({
			uniforms: speckUniforms,
			vertexShader: speckShaders.vertex,
			fragmentShader: speckShaders.fragment,
			transparent: true,
			depthWrite: false,
		}),
	);
	specks.frustumCulled = false;
	specks.renderOrder = 4;
	scene.add(specks);
	return { specks, speckGeometry, speckUniforms };
}

/** The thick glass of the window, over everything. */
export function glassPane(scene: Scene, full: PlaneGeometry) {
	const glassUniforms = {
		uAspect: { value: 1 },
		uTime: { value: 0 },
		uDrops: { value: 0 },
	};
	const pane = new Mesh(
		full,
		new ShaderMaterial({
			uniforms: glassUniforms,
			vertexShader: glassShaders.vertex,
			fragmentShader: glassShaders.fragment,
			depthTest: false,
			depthWrite: false,
			transparent: true,
			blending: CustomBlending,
			blendSrc: OneFactor,
			blendDst: OneMinusSrcAlphaFactor,
		}),
	);
	pane.frustumCulled = false;
	pane.renderOrder = 99;
	scene.add(pane);
	return { pane, glassUniforms };
}

const matrix = new Matrix4();
const moverColour = new Color();
const moverAt = new Vector3();
const moverSize = new Vector3();
/** Each mover's path, measured once: the length of each piece and of the whole. */
const measured = new WeakMap<
	Build["movers"][number],
	{ pieces: number[]; length: number }
>();
function measure(m: Build["movers"][number]) {
	let found = measured.get(m);
	if (!found) {
		const pieces: number[] = [];
		for (let k = 1; k < m.path.length; k++) {
			const a = m.path[k - 1]!;
			const b = m.path[k]!;
			pieces.push(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
		}
		found = { pieces, length: pieces.reduce((sum, d) => sum + d, 0) };
		measured.set(m, found);
	}
	return found;
}

/** Moves the cars and boats along their paths: there and back, or round a loop. */
export function moveMovers(
	movers: InstancedMesh,
	moverGeometry: BufferGeometry,
	build: Build,
	time: number,
) {
	const count = Math.min(build.movers.length, MOVERS);
	movers.count = count;
	const glow = moverGeometry.getAttribute("aGlow") as InstancedBufferAttribute;
	const emit = moverGeometry.getAttribute("aEmit") as InstancedBufferAttribute;
	for (let i = 0; i < count; i++) {
		const m = build.movers[i]!;
		const { pieces, length } = measure(m);
		// Two-point paths go there and back; longer ones are loops.
		const there = m.path.length === 2;
		let s =
			length > 0
				? (time * m.speed + m.offset * length * 2) %
					(there ? length * 2 : length)
				: 0;
		if (there && s > length) s = length * 2 - s;
		let k = 0;
		while (k < pieces.length - 1 && s > pieces[k]!) s -= pieces[k++]!;
		const a = m.path[k]!;
		const b = m.path[Math.min(k + 1, m.path.length - 1)]!;
		const f = pieces[k] ? s / pieces[k]! : 0;
		moverAt.set(
			a[0] + (b[0] - a[0]) * f,
			a[1] + (b[1] - a[1]) * f,
			a[2] + (b[2] - a[2]) * f,
		);
		const yaw = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
		matrix
			.makeRotationY(yaw)
			.scale(moverSize.set(...m.size))
			.setPosition(moverAt);
		movers.setMatrixAt(i, matrix);
		movers.setColorAt(i, moverColour.setRGB(...m.colour));
		glow.setXYZW(i, 0.6, 0, -1, 0);
		emit.setXYZ(i, ...m.emit);
	}
	movers.instanceMatrix.needsUpdate = true;
	if (movers.instanceColor) movers.instanceColor.needsUpdate = true;
	glow.needsUpdate = true;
	emit.needsUpdate = true;
}

/** A set of parts drawn as one instanced mesh per shape (and per glass). */
export function meshParts(
	scene: Scene,
	shapes: Record<ShapeName, BufferGeometry>,
	materials: { solid: ShaderMaterial; glass: ShaderMaterial },
	parts: readonly Part[],
) {
	const meshes: InstancedMesh[] = [];
	for (const shape of shapeNames)
		for (const seeThrough of [false, true]) {
			const chosen = parts.filter(
				(p) => p.shape === shape && p.glass === seeThrough,
			);
			if (!chosen.length) continue;
			const geometry = shapes[shape].clone();
			const count = chosen.length;
			const glow = new Float32Array(count * 4);
			const emit = new Float32Array(count * 3);
			const sway = new Float32Array(count * 2);
			const mesh = new InstancedMesh(
				geometry,
				seeThrough ? materials.glass : materials.solid,
				count,
			);
			const matrix = new Matrix4();
			const colour = new Color();
			chosen.forEach((part, i) => {
				matrix.fromArray(part.matrix);
				mesh.setMatrixAt(i, matrix);
				mesh.setColorAt(i, colour.setRGB(...part.colour));
				glow.set([part.glow, part.pattern, part.pulse, part.wear], i * 4);
				emit.set(part.emit, i * 3);
				sway.set([part.sway, part.swayTop], i * 2);
			});
			geometry.setAttribute("aGlow", new InstancedBufferAttribute(glow, 4));
			geometry.setAttribute("aEmit", new InstancedBufferAttribute(emit, 3));
			geometry.setAttribute("aSway", new InstancedBufferAttribute(sway, 2));
			mesh.frustumCulled = false;
			if (seeThrough) mesh.renderOrder = 2;
			meshes.push(mesh);
			scene.add(mesh);
		}
	return meshes;
}
/** Takes a set of part meshes out of the scene and frees them. */
export const dropParts = (scene: Scene, meshes: InstancedMesh[]) => {
	for (const mesh of meshes) {
		scene.remove(mesh);
		mesh.geometry.dispose();
		mesh.dispose();
	}
};
