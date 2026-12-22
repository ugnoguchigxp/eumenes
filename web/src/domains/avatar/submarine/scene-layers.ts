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
	Scene,
	ShaderMaterial,
	Vector2,
	Vector3,
	Vector4,
	type DepthTexture,
	type WebGLRenderer,
} from "three";
import { createBodies } from "./bodies";
import { capacity, LIFE_STRIDE, species, type Species } from "./life";
import { mixSeed, random } from "./noise";
import { shapeNames, type Part, type ShapeName } from "./parts";
import type { SkyState } from "../sky/lamps";
import { createSceneSky, createSceneStars, type SceneSky } from "../sky/three";
import { LAMPS } from "./optics/lamps";
import { backgroundShaders } from "./shaders/backdrop";
import { glassShaders } from "./shaders/glass";
import { lifeShaders } from "./shaders/life";
import { depthOnly } from "./shaders/parts";
import { speckShaders } from "./shaders/specks";
import type { Build } from "./sights";

/** The layers of the scene that stay the same from frame to frame, made once each. */

export const MOVERS = 32;

const four = () => [0, 1, 2, 3].map(() => new Vector4());
const lamps = () => Array.from({ length: LAMPS }, () => new Vector3());

/** The uniforms every thing in the water shares: the eye, the light and the water. */
export function sharedUniforms() {
	return {
		uEye: { value: new Vector3() },
		uForward: { value: new Vector3(1, 0, 0) },
		uRight: { value: new Vector3(0, 0, 1) },
		uTime: { value: 0 },
		uSunLight: { value: new Vector3() },
		uFloorLight: { value: new Vector3() },
		uSunWater: { value: new Vector3(0, 1, 0) },
		uScatter: { value: new Vector3() },
		uSees: { value: new Vector3() },
		uSinks: { value: new Vector3() },
		uVeil: { value: 0 },
		uSilhouette: { value: new Vector2(16, 40) },
		uLamps: { value: 0 },
		uLampAt: { value: lamps() },
		uLampAim: { value: lamps() },
		uLampColour: { value: lamps() },
		uLampShape: { value: lamps() },
		uLights: { value: four() },
		uLightColours: { value: [0, 1, 2, 3].map(() => new Vector3()) },
		uShadows: { value: 0 },
		uShadowMap: { value: null as DepthTexture | null },
		uShadowMatrix: { value: new Matrix4() },
		uShadowStrength: { value: 0 },
		uBreach: { value: 0 },
		uLevel: { value: 0 },
	};
}
export type Shared = ReturnType<typeof sharedUniforms>;
/** Those, and the pictures of the webs, the shafts and the lamp's shadows. */
export type Lit = Shared & Record<string, { value: unknown }>;

/**
 * The sky every scene shares (../sky), over the sea, and its stars: `clear` when the window is all
 * out of the water. Low down the sea's haze and any land in sight hide them.
 */
export function heavenLayer(scene: Scene, renderer: WebGLRenderer) {
	const sky = createSceneSky(renderer);
	const stars = createSceneStars(
		"float skyOpen(vec3 d, vec2 at) { return smoothstep(0.05, 0.12, d.y); }",
	);
	stars.mesh.renderOrder = -1;
	scene.add(stars.mesh);
	return {
		sky,
		update(state: SkyState, seconds: number, still: boolean, clear: boolean) {
			sky.update(state);
			stars.update(state, seconds, still);
			if (!clear) stars.mesh.visible = false;
		},
		dispose() {
			sky.dispose();
			stars.dispose();
		},
	};
}

/** The open water and the sky behind everything. */
export function backgroundLayer(scene: Scene, shared: Lit, heaven: SceneSky) {
	const backUniforms = {
		...shared,
		...heaven.uniforms,
		...heaven.map,
		uInverse: { value: new Matrix4() },
		uAir: { value: 0 },
		uSeen: { value: new Vector3(1, 1, 1) },
		uSunDir: { value: new Vector3(0, 1, 0) },
		uDepth: { value: 0 },
		uGlint: { value: 0 },
		uHorizon: { value: new Color() },
		uSunColour: { value: new Color() },
		uSunStrength: { value: 1 },
		uNight: { value: 0 },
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
			depthWrite: false,
		}),
	);
	background.frustumCulled = false;
	// After everything solid, and only where none of it stands.
	background.renderOrder = 1;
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
export function lifeLayer(scene: Scene, casters: Scene, shared: Lit) {
	const bodies = createBodies();
	const lifeMeshes = {} as Record<
		Species,
		{
			mesh: Mesh;
			geometry: InstancedBufferGeometry;
			buffer: InstancedInterleavedBuffer;
			/** The same animals as the shadows' maps see them; the glassy ones throw none. */
			shadow: Mesh<InstancedBufferGeometry, ShaderMaterial> | undefined;
		}
	>;
	const glowColours: Record<Species, [number, number, number]> = {
		tuna: [0, 0, 0],
		dolphin: [0, 0, 0],
		humpback: [0, 0, 0],
		sperm: [0, 0, 0],
		jelly: [0.32, 0.5, 0.62],
		angler: [0.55, 0.85, 0.82],
		gulper: [0.7, 0.4, 0.5],
		turtle: [0, 0, 0],
		manta: [0, 0, 0],
		whaleshark: [0, 0, 0],
		hammerhead: [0, 0, 0],
		squid: [0, 0, 0],
		giantsquid: [0, 0, 0],
		sunfish: [0, 0, 0],
		siphonophore: [0.46, 0.6, 0.78],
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
		const uniforms = {
			...shared,
			uGlowColour: { value: new Color(...glowColours[kind]) },
		};
		const material = new ShaderMaterial({
			uniforms,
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
		const shadow =
			kind === "jelly"
				? undefined
				: new Mesh(
						geometry,
						new ShaderMaterial({
							uniforms,
							defines,
							vertexShader: lifeShaders.vertex,
							fragmentShader: depthOnly,
							side: DoubleSide,
						}),
					);
		if (shadow) {
			shadow.frustumCulled = false;
			casters.add(shadow);
		}
		lifeMeshes[kind] = { mesh, geometry, buffer, shadow };
	}
	return { lifeMeshes, bodies };
}

/** Specks: snow, glow, plankton and smoke. */
export function speckLayer(scene: Scene, shared: Lit, seed: number) {
	const speckCounts = [4000, 500, 500, 300];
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
	const speckGeometry = new InstancedBufferGeometry();
	speckGeometry.setAttribute(
		"position",
		new BufferAttribute(
			new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
			3,
		),
	);
	speckGeometry.setIndex([0, 1, 2, 0, 2, 3]);
	speckGeometry.instanceCount = total;
	speckGeometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 4));
	speckGeometry.setAttribute("aKind", new InstancedBufferAttribute(kinds, 1));
	const speckUniforms = {
		...shared,
		uAnchor: { value: new Vector3() },
		uScale: { value: 400 },
		uSnow: { value: 0 },
		uGlow: { value: 0 },
		uPlankton: { value: 0 },
		uSources: { value: four() },
		uGoes: { value: new Vector3() },
		uHalf: { value: new Vector2(1, 1) },
	};
	const specks = new Mesh(
		speckGeometry,
		new ShaderMaterial({
			uniforms: speckUniforms,
			vertexShader: speckShaders.vertex,
			fragmentShader: speckShaders.fragment,
			transparent: true,
			depthWrite: false,
			// (Drawn out to the left, a card shows its back.)
			side: DoubleSide,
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

/**
 * A set of parts drawn as one instanced mesh per shape (and per glass), all but the glass thrown
 * into the shadows' maps too.
 */
export function meshParts(
	scene: Scene,
	casters: Scene,
	shapes: Record<ShapeName, BufferGeometry>,
	materials: Record<"solid" | "glass" | "shadow", ShaderMaterial>,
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
			if (seeThrough) continue;
			const shadow = new InstancedMesh(geometry, materials.shadow, count);
			shadow.instanceMatrix = mesh.instanceMatrix;
			shadow.instanceColor = mesh.instanceColor;
			shadow.frustumCulled = false;
			mesh.userData.shadow = shadow;
			casters.add(shadow);
		}
	return meshes;
}
/** What a mesh of parts throws into the shadows' maps. */
export const shadowOf = (mesh: InstancedMesh) =>
	mesh.userData.shadow as InstancedMesh | undefined;
/** Takes a set of part meshes out of the scene and frees them. */
export const dropParts = (scene: Scene, meshes: InstancedMesh[]) => {
	for (const mesh of meshes) {
		scene.remove(mesh);
		shadowOf(mesh)?.removeFromParent();
		mesh.geometry.dispose();
		mesh.dispose();
	}
};
