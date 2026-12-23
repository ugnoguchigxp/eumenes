import {
	BufferAttribute,
	BufferGeometry,
	Color,
	HalfFloatType,
	Light,
	Matrix4,
	Mesh,
	NearestFilter,
	OrthographicCamera,
	ShaderMaterial,
	Skeleton,
	SkinnedMesh,
	Sphere,
	Vector3,
	WebGLRenderTarget,
	type Bone,
	type Material,
	type Object3D,
} from "three";
import { pause } from "@eumenes/backdrops/parts/compile-ahead";
import type { AvatarPose, AvatarShaderRenderArgs } from "../avatar-shader-core";
import { makeAll } from "@eumenes/backdrops/parts/making";
import type { Cubes, Surface } from "./cubes";
import type { CubesOrder } from "./cubes-worker";
import { headOf, materialOf, surfaceOf, type Shape } from "./surfaces";

/** The edge of a cube, in metres: the figure stands about a hundred of them high. */
const cube = 1 / 72;
/** How far a cube leans that is as deep as it is wide, where all are seen from straight before them. */
const lean = [0.14, -0.2] as const;
/** The page gets its turn after this many milliseconds. */
const turn = 8;
/** Pixels of the face's own picture to a cube. */
const finer = 6;
const place = new Vector3();
/** What a surface is written in: it goes to the thread that builds, and is not copied. */
const memoryOf = ({
	places,
	colours,
	bones,
	weights,
	index,
	shifts,
}: Surface) =>
	[places, colours, bones, weights, index, ...shifts.values()].map(
		({ buffer }) => buffer,
	);
/** What of the figure is not drawn as it is, but for that picture: a layer nothing else is on. */
const apart = 30;

const vertexShader = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
attribute vec4 aColour;
/** Whether its colour is looked up; how many others stand in the same place before it. */
attribute vec2 aKind;
attribute vec3 aMiddle;
uniform sampler2D uFace;
uniform vec4 uFaceAt;
/** What is nearer stands lower and more to one side: so one sees the tops of the cubes, from straight before them. */
uniform vec3 uLean;
uniform float uCube;
varying vec3 vPlace;
varying vec2 vOn;
varying float vOpen;
flat varying vec3 vColour;
void main() {
	#include <morphinstance_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinbase_vertex>
	#include <skinning_vertex>
	vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
	vPlace = -mvPosition.xyz;
	mvPosition.xy += uLean.xy * (mvPosition.z - uLean.z);
	gl_Position = projectionMatrix * mvPosition;
	vec4 behind = projectionMatrix * (mvPosition - vec4(0.0, 0.0, aKind.y * 0.3 * uCube, 0.0));
	gl_Position.z = behind.z / behind.w * gl_Position.w;
	int corner = gl_VertexID % 4;
	vOn = vec2(corner % 2, corner / 2);
	vOpen = aColour.a;
	vColour = aColour.rgb;
	if (aKind.x > 0.5) {
		ivec2 most = textureSize(uFace, 0) - 1;
		ivec2 at = ivec2(floor((aMiddle.xy - uFaceAt.xy) * uFaceAt.zw)) * ${finer};
		vec4 sum = vec4(0.0);
		for (int i = 0; i < ${finer * finer}; i++)
			sum += texelFetch(uFace, clamp(at + ivec2(i % ${finer}, i / ${finer}), ivec2(0), most), 0);
		if (sum.a > 0.0) vColour = sum.rgb / sum.a;
	}
}
`;
const fragmentShader = /* glsl */ `
varying vec3 vPlace;
varying vec2 vOn;
varying float vOpen;
flat varying vec3 vColour;
void main() {
	vec3 n = normalize(cross(dFdx(vPlace), dFdy(vPlace)));
	// From above, a little from the left, and from the front: each side of a cube has a tone of its own.
	float lit = 0.80 + 0.20 * n.y + 0.13 * n.z - 0.10 * n.x;
	float open = mix(0.62, 1.0, vOpen);
	vec2 rim = min(vOn, 1.0 - vOn) / max(fwidth(vOn), vec2(1e-5));
	float seam = 1.0 - clamp(min(rim.x, rim.y), 0.0, 1.0);
	float wide = 1.0 / max(max(fwidth(vOn.x), fwidth(vOn.y)), 1e-5);
	vec3 colour = vColour * lit * open;
	colour *= 1.0 - 0.16 * seam * smoothstep(3.0, 8.0, wide);
	gl_FragColor = vec4(colour, 1.0);
}
`;

/**
 * The figure and what belongs to it, built of cubes as they stand in `pose`, and moved by the very
 * same bones: a statue that walks.
 */
export function createStatue(roots: readonly Object3D[], pose: AvatarPose) {
	const uniforms = {
		uFace: { value: null as WebGLRenderTarget["texture"] | null },
		uFaceAt: { value: [0, 0, 1, 1] },
		uLean: { value: new Vector3() },
		uCube: { value: cube },
	};
	const material = new ShaderMaterial({
		uniforms,
		vertexShader,
		fragmentShader,
		toneMapped: false,
	});
	const hidden: Mesh[] = [];
	const faces: Mesh[] = [];
	const statues: {
		mesh: SkinnedMesh;
		/** Whose shapes it takes on. */
		shapes: Shape[];
	}[] = [];
	let face: ReturnType<typeof faceOf> | undefined;
	let making: Promise<void> | undefined;
	let stop: (() => void) | undefined;
	let built = false;
	/** Whether it is to be seen, once it is built. */
	let shown = false;
	let disposed = false;

	/** Off the page's thread; of none, if it is given up. */
	const build = (orders: CubesOrder[]) =>
		new Promise<Cubes[]>((resolve, reject) => {
			const all: Cubes[] = [];
			let left = orders.length;
			const cancel = makeAll<CubesOrder, Cubes>(
				() =>
					new Worker(new URL("./cubes-worker.ts", import.meta.url), {
						type: "module",
					}),
				orders,
				(index, cubes) => {
					all[index] = cubes;
					if (--left === 0) resolve(all);
				},
				() => reject(new Error("The cubes could not be made")),
				({ surfaces }) => surfaces.flatMap(memoryOf),
			);
			stop = () => {
				cancel();
				resolve([]);
			};
		});

	async function make() {
		let since = performance.now();
		const breathe = () =>
			performance.now() - since > turn
				? pause().then(() => {
						since = performance.now();
					})
				: undefined;
		const orders: CubesOrder[] = [];
		const figures: {
			root: Object3D;
			bones: Object3D[];
			shapes: Shape[];
		}[] = [];
		for (const root of roots) {
			const meshes: Mesh[] = [];
			root.traverse((node) => {
				if (!(node instanceof Mesh) || !pose.has(node)) return;
				// What shines through stays as it is drawn.
				if (!materialOf(node).transparent) meshes.push(node);
			});
			const facial = meshes.filter(({ morphTargetDictionary }) =>
				Object.keys(morphTargetDictionary ?? {}).some((name) =>
					/blink/i.test(name),
				),
			);
			const head = headOf(facial);
			const bones: Object3D[] = [];
			const numberOf = (bone: Object3D) => {
				const known = bones.indexOf(bone);
				return known < 0 ? bones.push(bone) - 1 : known;
			};
			const shapes = new Map<string, Shape>();
			const surfaces: Surface[] = [];
			for (const mesh of meshes) {
				await breathe();
				// The face is one with the head: only its colours change.
				const alive = !!head && facial.includes(mesh);
				surfaces.push({
					...(await surfaceOf(
						mesh,
						pose,
						alive ? () => numberOf(head) : numberOf,
						alive ? undefined : shapes,
						breathe,
					)),
					alive,
				});
				hidden.push(mesh);
				if (alive) faces.push(mesh);
			}
			if (!surfaces.length) continue;
			orders.push({ surfaces, cube });
			figures.push({ root, bones, shapes: [...shapes.values()] });
			if (head) face = faceOf(head, surfaces);
		}
		if (disposed) return;
		const all = await build(orders);
		if (disposed) return;
		figures.forEach(({ root, bones, shapes }, i) => {
			const cubes = all[i]!;
			const geometry = new BufferGeometry();
			const give = (name: string, attribute: BufferAttribute) =>
				geometry.setAttribute(name, attribute);
			give("position", new BufferAttribute(cubes.places, 3));
			give("skinIndex", new BufferAttribute(cubes.bones, 4));
			give("skinWeight", new BufferAttribute(cubes.weights, 4));
			give("aColour", new BufferAttribute(cubes.colours, 4, true));
			give("aKind", new BufferAttribute(cubes.kinds, 2));
			give("aMiddle", new BufferAttribute(cubes.middles, 3));
			geometry.setIndex(new BufferAttribute(cubes.index, 1));
			if (cubes.shifts.size) {
				geometry.morphAttributes.position = [...cubes.shifts.values()].map(
					(deltas) => new BufferAttribute(deltas, 3),
				);
				geometry.morphTargetsRelative = true;
			}
			const mesh = new SkinnedMesh(geometry, material);
			mesh.bind(
				new Skeleton(
					bones as Bone[],
					bones.map((bone) => pose.get(bone)!.matrix.clone().invert()),
				),
				new Matrix4(),
			);
			mesh.frustumCulled = false;
			// Only to be put in order by: worked out from all the corners, it would hold up the page.
			mesh.boundingSphere = new Sphere();
			mesh.visible = false;
			root.add(mesh);
			statues.push({
				mesh,
				shapes: [...cubes.shifts.keys()].map((key) => shapes[key]!),
			});
		});
		built = true;
		show(shown);
	}
	/** Till it is built, the figure is seen as it is. */
	function show(on: boolean) {
		shown = on;
		if (!built) return;
		for (const mesh of hidden) {
			if (on) mesh.layers.disable(0);
			else mesh.layers.enable(0);
		}
		for (const mesh of faces) {
			if (on) mesh.layers.enable(apart);
			else mesh.layers.disable(apart);
		}
		for (const { mesh } of statues) mesh.visible = on;
	}
	/** Looks at the face from straight before it, wherever the head turns: so many pixels to each cube. */
	function faceOf(head: Object3D, surfaces: readonly Surface[]) {
		const low = new Vector3().setScalar(Infinity);
		const high = new Vector3().setScalar(-Infinity);
		for (const { places, alive } of surfaces)
			for (let i = 0; alive && i < places.length; i += 3) {
				low.min(place.fromArray(places, i));
				high.max(place);
			}
		const x = Math.floor(low.x / cube) * cube;
		const y = Math.floor(low.y / cube) * cube;
		const wide = Math.ceil((high.x - x) / cube);
		const tall = Math.ceil((high.y - y) / cube);
		const camera = new OrthographicCamera(
			0,
			wide * cube,
			tall * cube,
			0,
			0,
			high.z - low.z + 0.2,
		);
		camera.position.set(x, y, high.z + 0.1);
		camera.updateMatrixWorld();
		camera.matrixAutoUpdate = false;
		camera.matrixWorldAutoUpdate = false;
		camera.layers.set(apart);
		const from = pose.get(head)!.matrix.clone().invert();
		from.multiply(camera.matrixWorld);
		const to = new WebGLRenderTarget(wide * finer, tall * finer, {
			minFilter: NearestFilter,
			magFilter: NearestFilter,
			type: HalfFloatType,
			samples: 4,
		});
		uniforms.uFace.value = to.texture;
		uniforms.uFaceAt.value = [x, y, 1 / cube, 1 / cube];
		return { camera, head, from, to };
	}
	function remove() {
		stop?.();
		hidden.length = faces.length = 0;
		for (const { mesh } of statues) {
			mesh.removeFromParent();
			mesh.geometry.dispose();
			mesh.skeleton.dispose();
		}
		statues.length = 0;
		face?.to.dispose();
		face = undefined;
	}
	return {
		/** Builds it, a little at a time. */
		prepare: () =>
			(making ??= make().catch((error) => {
				// Asked for again, it is built from the start.
				making = undefined;
				remove();
				throw error;
			})),
		/** Whether nothing is drawn with it while the statue is shown: it needs no program then. */
		spares(material: Material) {
			const has = (mesh: Mesh) => [mesh.material].flat().includes(material);
			return hidden.some(has) && !faces.some(has);
		},
		get built() {
			return built;
		},
		show,
		render({ renderer, scene, camera: view }: AvatarShaderRenderArgs) {
			for (const { mesh, shapes } of statues)
				shapes.forEach(({ mesh: from, index, rest }, i) => {
					mesh.morphTargetInfluences![i] =
						from.morphTargetInfluences![index]! - rest;
				});
			const flat = view instanceof OrthographicCamera;
			uniforms.uLean.value.set(
				flat ? lean[0] : 0,
				flat ? lean[1] : 0,
				place
					.setFromMatrixPosition(roots[0]!.matrixWorld)
					.applyMatrix4(view.matrixWorldInverse).z,
			);
			if (!face || !built) return renderer.render(scene, view);
			const { camera, head, from, to } = face;
			head.updateWorldMatrix(true, false);
			camera.matrixWorld.multiplyMatrices(head.matrixWorld, from);
			camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
			const target = renderer.getRenderTarget();
			const { autoClear, shadowMap } = renderer;
			const { autoUpdate, needsUpdate } = shadowMap;
			// Under other lights every lit material would be looked up anew, in this picture and the next.
			const lights: Light[] = [];
			scene.traverse((node) => {
				if (node instanceof Light) lights.push(node);
			});
			for (const { layers } of lights) layers.enable(apart);
			shadowMap.autoUpdate = shadowMap.needsUpdate = false;
			const before = renderer.getClearColor(new Color());
			const alpha = renderer.getClearAlpha();
			renderer.autoClear = false;
			renderer.setClearColor(0, 0);
			renderer.setRenderTarget(to);
			renderer.clear();
			renderer.render(scene, camera);
			for (const { layers } of lights) layers.disable(apart);
			Object.assign(shadowMap, { autoUpdate, needsUpdate });
			renderer.setRenderTarget(target);
			renderer.autoClear = autoClear;
			renderer.setClearColor(before, alpha);
			renderer.render(scene, view);
		},
		dispose() {
			disposed = true;
			remove();
			material.dispose();
		},
	};
}
