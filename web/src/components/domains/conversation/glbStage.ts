import {
	OrthographicCamera,
	Scene,
	WebGLRenderer,
	type Box3,
	type Object3D,
} from "three";
import {
	avatarOutfits,
	loadGlbMotions,
	type AvatarGait,
	type AvatarOutfit,
	type LabFrame,
} from "../../../domains/avatar";
import { disposeObject, parseEmbeddedGlb } from "../glb-scene";
import { createStudioLighting } from "../studioLighting";

export const assets = {
	"glb-batler": "/avatars/batler.glb",
	"glb-maid": "/avatars/maid.glb",
};

type Actors = Awaited<ReturnType<typeof loadGlbMotions>>;
type Asset = Awaited<ReturnType<typeof parseEmbeddedGlb>>;

async function fetchGlb(url: string, signal: AbortSignal) {
	const response = await fetch(url, { signal });
	if (!response.ok) throw new Error("Avatar unavailable");
	const bytes = await response.arrayBuffer();
	signal.throwIfAborted();
	return parseEmbeddedGlb(bytes);
}

/**
 * What stays while a figure changes its clothes: the canvas and all the graphics card has made for
 * it, the lights, and the body and each set of clothes once they have been fetched. Every figure
 * drawn here holds it; it ends with the last of them.
 */
export async function createGlbStage(
	kind: keyof typeof assets,
	signal: AbortSignal,
) {
	const [actors, body] = await Promise.all([
		loadGlbMotions(),
		fetchGlb(assets[kind], signal),
	]);
	const clothes = new Map<AvatarOutfit, Asset>();
	const standing: Object3D[] = [];
	const boxes = new Map<AvatarOutfit, Map<string, Box3>>();
	const scene = new Scene();
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 1);
	let gl: WebGLRenderer | undefined;
	let lights: ReturnType<typeof createStudioLighting> | undefined;
	let laboratory: ReturnType<Actors["createLabStage"]> | undefined;
	let held = 0;
	function dispose() {
		laboratory?.dispose();
		lights?.dispose();
		for (const asset of [body, ...clothes.values()]) disposeObject(asset.scene);
		gl?.domElement.remove();
		gl?.dispose();
		gl?.forceContextLoss();
	}
	try {
		signal.throwIfAborted();
		gl = new WebGLRenderer({ alpha: true, antialias: true });
		lights = createStudioLighting(gl, scene, "y", 768, "avatar");
		lights.enable(true);
		gl.shadowMap.autoUpdate = true;
	} catch (error) {
		dispose();
		throw error;
	}
	return {
		actors,
		gl,
		lights,
		scene,
		camera,
		/** The light that the theme behind lends whoever stands here. */
		incident: null as ArrayLike<number> | null,
		/** The walk behind. */
		gait: null as AvatarGait | null,
		/** The camera on her in the laboratory; without a frame she has left it, whoever stood there. */
		placeInLab(frame: LabFrame | undefined) {
			if (frame) laboratory ??= actors.createLabStage(scene);
			return laboratory?.place(frame);
		},
		hold() {
			held++;
		},
		release() {
			if (--held === 0) dispose();
		},
		/** The figure at rest in these clothes; what it is made of stays the stage's own. */
		async dressed(worn: AvatarOutfit, signal: AbortSignal) {
			const outfit = avatarOutfits.find(({ id }) => id === worn);
			if (!outfit || !("file" in outfit)) return body;
			let cut = clothes.get(worn);
			if (!cut) {
				const fetched = await fetchGlb(outfit.file, signal);
				// Asked for twice at once, or no longer: one of them is enough.
				cut = clothes.get(worn);
				if (cut || held === 0) disposeObject(fetched.scene);
				signal.throwIfAborted();
				if (!cut) clothes.set(worn, (cut = fetched));
			}
			return actors.dress(body, cut);
		},
		/** The box around each mesh of the figure at rest in these clothes, once it has been measured. */
		boxes(worn: AvatarOutfit) {
			const known = boxes.get(worn) ?? new Map<string, Box3>();
			boxes.set(worn, known);
			return known;
		},
		/** Draws with only this figure on the stage, whoever stands there now. */
		alone(model: Object3D, draw: () => void) {
			const others = standing.filter(({ parent }) => parent === scene);
			scene.remove(...others);
			scene.add(model);
			try {
				draw();
			} finally {
				scene.remove(model);
				if (others.length) scene.add(...others);
			}
		},
		/** From now on this figure stands on the stage. */
		enter(model: Object3D) {
			standing.push(model);
			scene.add(model);
		},
		leave(model: Object3D) {
			const at = standing.indexOf(model);
			if (at >= 0) standing.splice(at, 1);
			scene.remove(model);
		},
	};
}
