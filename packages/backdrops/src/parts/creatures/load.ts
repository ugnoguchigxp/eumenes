import {
	ClampToEdgeWrapping,
	Float32BufferAttribute,
	LoadingManager,
	Mesh,
	SkinnedMesh,
	TextureLoader,
	Vector3,
	type AnimationClip,
	type BufferGeometry,
	type MeshStandardMaterial,
	type Object3D,
	type Skeleton,
	type Texture,
} from "three";
import {
	GLTFLoader,
	type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import {
	creatureFile,
	creatures,
	type ClipName,
	type CreatureId,
} from "./kinds";

/**
 * Reads the creatures' files (./assets) for a three.js scene: shape, skin, bones and motions, each
 * file looked over before anything is drawn of it.
 */

/** Its bones as they rest, and what moves them (./poses.ts). */
export type Rig = {
	root: Object3D;
	skeleton: Skeleton;
	clips: Partial<Record<ClipName, AnimationClip>>;
};
export type Creature = {
	id: CreatureId;
	/**
	 * One unit long, its head at +x and its back at +y, or for what stands on the floor its foot at
	 * y = 0. With a rig, `position` holds packed numbers: the poses' matrices give the true places.
	 */
	near: BufferGeometry;
	/** The plainer shape for far off. Its corners hang on two bones at most. */
	far?: BufferGeometry;
	/** Its colours as they are, the bumps of its skin and what shines of itself. Without colours here, `color` in the shapes holds them, linear. */
	colours?: Texture;
	bumps?: Texture;
	shine?: Texture;
	/** Thin parts are seen from behind too. */
	thin: boolean;
	rig?: Rig;
	dispose(): void;
};

/** What `parser.json` holds that is looked at here. */
type Listing = {
	nodes: {
		name?: string;
		mesh?: number;
		translation?: number[];
		rotation?: number[];
		scale?: number[];
	}[];
	skins?: { joints: number[] }[];
	animations?: { channels: { target: { node: number } }[] }[];
	meshes: {
		name: string;
		primitives: { attributes: Record<string, number>; targets?: unknown[] }[];
	}[];
};

const same = (a: ArrayLike<number>, b: ArrayLike<number>, off = 2e-3) =>
	a.length === b.length &&
	Array.from(a).every((value, i) => Math.abs(value - b[i]!) <= off);

/** Whether a motion ends as it begins. (A turn and its negative are the same turn.) */
function comesRound({ tracks }: AnimationClip) {
	return tracks.every(({ values, times }) => {
		const width = values.length / times.length;
		const [first, last] = [values.slice(0, width), values.slice(-width)];
		return (
			same(first, last) ||
			same(
				first,
				last.map((v) => -v),
			)
		);
	});
}

/** All that is not as a creature's file has to be. */
function faultsOf(id: CreatureId, gltf: GLTF): string[] {
	const listing = gltf.parser.json as Listing;
	const kind = creatures[id];
	const faults: string[] = [];
	const must = (fine: boolean, fault: string) => {
		if (!fine) faults.push(fault);
	};
	const wanted = [`${id}_near`, ...(kind.far ? [`${id}_far`] : [])];
	must(
		same([listing.meshes.length], [wanted.length]) &&
			listing.meshes.every(({ name }) => wanted.includes(name)),
		"meshes",
	);
	must((listing.skins?.length ?? 0) === (kind.bones ? 1 : 0), "skin");
	const holders = listing.nodes.filter(({ mesh }) => mesh !== undefined);
	const placed = holders.map((node) =>
		JSON.stringify([node.translation, node.rotation, node.scale]),
	);
	const scale = holders[0]?.scale ?? [1, 1, 1];
	must(
		kind.bones
			? holders.every(
					(node) => !node.translation && !node.rotation && !node.scale,
				)
			: placed.every((at) => at === placed[0]) &&
					!holders[0]?.rotation &&
					same(scale, [scale[0]!, scale[0]!, scale[0]!], 1e-6),
		"placing",
	);
	for (const { name, primitives } of listing.meshes) {
		must(primitives.length === 1, `${name}: pieces`);
		for (const { attributes, targets } of primitives) {
			must(!targets, `${name}: shape keys`);
			must(!("TANGENT" in attributes), `${name}: tangents`);
			must(
				"COLOR_0" in attributes !== "TEXCOORD_0" in attributes,
				`${name}: colours`,
			);
		}
		const { geometry, material } = gltf.scene.getObjectByName(name) as Mesh;
		// (A picture that cannot be opened is left out without a word: the skin would be black.)
		must(
			!geometry.hasAttribute("uv") || !!(material as MeshStandardMaterial).map,
			`${name}: picture`,
		);
		const most = name.endsWith("_far") ? kind.far! : kind.near;
		must(geometry.getAttribute("position").count <= most, `${name}: corners`);
		const uv = geometry.getAttribute("uv");
		for (let i = 0; uv && i < uv.count; i++)
			if (
				Math.min(uv.getX(i), uv.getY(i)) < -0.01 ||
				Math.max(uv.getX(i), uv.getY(i)) > 1.01
			) {
				faults.push(`${name}: picture's places`);
				break;
			}
		const weights = geometry.getAttribute("skinWeight");
		for (let i = 0; weights && name.endsWith("_far") && i < weights.count; i++)
			if (weights.getZ(i) + weights.getW(i) > 0.01) {
				faults.push(`${name}: bones to a corner`);
				break;
			}
	}
	const joints = listing.skins?.[0]?.joints ?? [];
	must(joints.length <= kind.bones, "bones");
	const root = listing.nodes.findIndex(({ name }) => name === "root");
	must(!kind.bones || joints.includes(root), "root");
	must(
		joints.every((node) => node === root || !listing.nodes[node]!.rotation),
		"bones turned at rest",
	);
	must(
		!listing.animations?.some(({ channels }) =>
			channels.some(({ target }) => target.node === root),
		),
		"root moved",
	);
	must(
		JSON.stringify(gltf.animations.map(({ name }) => name).sort()) ===
			JSON.stringify([...kind.clips].sort()),
		"motions",
	);
	for (const clip of gltf.animations) {
		must(comesRound(clip), `${clip.name}: does not come round`);
		must(
			clip.tracks.every(({ times }) => times.length <= 17),
			`${clip.name}: keys`,
		);
	}
	return faults;
}

/** Metres and not packed numbers, for a shape that no bones unpack. */
function unpacked({ geometry, matrix }: Mesh) {
	const from = geometry.getAttribute("position");
	const to = new Float32BufferAttribute(from.count * 3, 3);
	const at = new Vector3();
	for (let i = 0; i < from.count; i++) {
		at.fromBufferAttribute(from, i).applyMatrix4(matrix);
		to.setXYZ(i, at.x, at.y, at.z);
	}
	geometry.setAttribute("position", to);
	return geometry;
}

/** Reads one file's bytes. What is not as it has to be is refused. */
export async function readCreature(
	id: CreatureId,
	bytes: ArrayBuffer,
): Promise<Creature> {
	const manager = new LoadingManager();
	// The pictures in the file, loaded as images are: the page's rules do not let them be fetched.
	const loader = new GLTFLoader(manager).register((parser) => {
		parser.textureLoader = new TextureLoader(manager);
		return { name: "embeddedImages" };
	});
	loader.setMeshoptDecoder(MeshoptDecoder);
	const gltf = await loader.parseAsync(bytes, "");
	const faults = faultsOf(id, gltf);
	if (faults.length) throw new Error(`creature_unfit: ${id}: ${faults[0]}`);
	gltf.scene.updateMatrixWorld(true);
	const part = (name: string) => {
		const mesh = gltf.scene.getObjectByName(`${id}_${name}`) as
			Mesh | undefined;
		if (!mesh) return undefined;
		return mesh instanceof SkinnedMesh ? mesh.geometry : unpacked(mesh);
	};
	const mesh = gltf.scene.getObjectByName(`${id}_near`) as Mesh;
	const material = mesh.material as MeshStandardMaterial;
	const [near, far] = [part("near")!, part("far")];
	const pictures = {
		colours: material.map ?? undefined,
		bumps: material.normalMap ?? undefined,
		shine: material.emissiveMap ?? undefined,
	};
	for (const picture of Object.values(pictures))
		if (picture) {
			picture.anisotropy = 4;
			// (Carried on past its edge, it would show its empty part along a seam.)
			picture.wrapS = picture.wrapT = ClampToEdgeWrapping;
		}
	material.dispose();
	return {
		id,
		near,
		far,
		...pictures,
		thin: creatures[id].thin,
		rig:
			mesh instanceof SkinnedMesh
				? {
						root: gltf.scene,
						skeleton: mesh.skeleton,
						clips: Object.fromEntries(
							gltf.animations.map((clip) => [clip.name, clip]),
						),
					}
				: undefined,
		dispose() {
			near.dispose();
			far?.dispose();
			for (const picture of Object.values(pictures)) picture?.dispose();
		},
	};
}

/** Fetches and reads one creature. */
async function loadCreature(id: CreatureId): Promise<Creature> {
	const answer = await fetch(creatureFile(id));
	if (!answer.ok) throw new Error(`creature_missing: ${id}: ${answer.status}`);
	return readCreature(id, await answer.arrayBuffer());
}

/** What `make` makes of one creature. If its file is missing or unfit, or nothing can be made of it: a warning, and nothing of that kind is drawn. */
export async function tryCreature<T>(
	id: CreatureId,
	make: (creature: Creature) => T | Promise<T>,
): Promise<T | undefined> {
	let creature: Creature | undefined;
	try {
		creature = await loadCreature(id);
		return await make(creature);
	} catch (error) {
		creature?.dispose();
		console.warn(error instanceof Error ? error.message : error);
		return undefined;
	}
}
