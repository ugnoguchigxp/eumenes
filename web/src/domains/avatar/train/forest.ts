import {
	BufferAttribute,
	DoubleSide,
	DynamicDrawUsage,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	OrthographicCamera,
	type Scene,
	Scene as PictureScene,
	ShaderMaterial,
	Vector2,
	Vector4,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import { TREE_STRIDE } from "./parts";
import { createLeafAtlas } from "./tree-atlas";
import { growModels, modelOf, type Model } from "./tree-models";
import { treeFragment, treeVertex } from "./tree-shaders";

/** Each model's picture on the 2-row impostor atlas (keeps total width <= 2048 px). */
const CELL = 256;
const CELL_H = 512;
const ROWS = 2;
/** Instance x is kept relative to a point this often moved, so it stays exact far down the line. */
const ORIGIN = 4000;
/** Trees are listed again after the train has gone this far: those out of the window's view are left out. */
const REFILL = 40;
/** While the light changes, the pictures are drawn again at most this often, in seconds. */
const REPAINT = 0.25;

function geometryOf(model: Model, capacity: number) {
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute("position", new BufferAttribute(model.position, 3));
	geometry.setAttribute("normal", new BufferAttribute(model.normal, 3));
	geometry.setAttribute("uv", new BufferAttribute(model.uv, 2));
	geometry.setAttribute("aPart", new BufferAttribute(model.part, 4));
	geometry.setIndex(new BufferAttribute(model.index, 1));
	const tree = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
	const look = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
	tree.setUsage(DynamicDrawUsage);
	look.setUsage(DynamicDrawUsage);
	geometry.setAttribute("aTree", tree);
	geometry.setAttribute("aLook", look);
	geometry.instanceCount = 0;
	return { geometry, tree, look, capacity };
}

/**
 * The trees of tree-models.ts, shared by the train window and the walk: one instanced draw per
 * model for the near trees, and the sheet of pictures of the models that far cards show (see
 * cardVertex), drawn again whenever the light or the season has moved on.
 */
export function createTreeKit(
	scene: Scene,
	renderer: WebGLRenderer,
	uniforms: Record<string, { value: unknown }>,
	receiveShadow = false,
) {
	const models = growModels();
	const leafAtlas = createLeafAtlas();
	uniforms.uLeafAtlas = { value: leafAtlas };
	const material = new ShaderMaterial({
		uniforms,
		vertexShader: treeVertex,
		fragmentShader: treeFragment,
		side: DoubleSide,
		// Leaf edges and the gaps between leaves cover part of a pixel: with the canvas's
		// multisampling the sky shows through without sorting anything.
		alphaToCoverage: true,
		...(receiveShadow ? { defines: { WALK_SHADOW: "1" } } : {}),
	});
	const meshes = models.map((model) => {
		const slot = geometryOf(model, 64);
		const mesh = new Mesh(slot.geometry, material);
		mesh.frustumCulled = false;
		mesh.visible = false;
		scene.add(mesh);
		return { mesh, slot, model };
	});

	// 2-row impostor atlas: 16 models fit inside a single 2048x1024 render target.
	const cols = Math.ceil(models.length / ROWS);
	const sheet = new WebGLRenderTarget(CELL * cols, CELL_H * ROWS, {
		samples: 0,
		depthBuffer: true,
	});
	sheet.texture.generateMipmaps = true;
	sheet.texture.minFilter = LinearMipmapLinearFilter;
	sheet.texture.magFilter = LinearFilter;
	const pictureMaterial = new ShaderMaterial({
		uniforms,
		vertexShader: treeVertex,
		fragmentShader: treeFragment,
		side: DoubleSide,
		defines: { PICTURE: "1" },
	});
	const pictures = new PictureScene();
	const frames = models.map((model, i) => {
		const geometry = new InstancedBufferGeometry();
		for (const name of ["position", "normal", "uv", "aPart"] as const) {
			const size = name === "uv" ? 2 : name === "aPart" ? 4 : 3;
			const array =
				name === "position"
					? model.position
					: name === "normal"
						? model.normal
						: name === "uv"
							? model.uv
							: model.part;
			geometry.setAttribute(name, new BufferAttribute(array, size));
		}
		geometry.setIndex(new BufferAttribute(model.index, 1));
		geometry.instanceCount = 1;
		const mesh = new Mesh(geometry, pictureMaterial);
		mesh.frustumCulled = false;
		mesh.visible = false;
		pictures.add(mesh);
		// A frame twice as tall as wide, the model standing at its bottom, with sway room.
		const high = Math.max(model.height * 1.04, model.half * 4.4);
		const wide = high / 2;
		const col = i % cols;
		const row = Math.floor(i / cols);
		return {
			mesh,
			col,
			row,
			camera: new OrthographicCamera(-wide / 2, wide / 2, high, 0, -50, 50),
			frame: new Vector4(col / cols, row / ROWS, wide / 2, high),
		};
	});
	for (const frame of frames) frame.camera.position.set(0, 0, 20);
	uniforms.uSheet = { value: sheet.texture };
	uniforms.uFrames = { value: frames.map((frame) => frame.frame) };
	uniforms.uCellUv = { value: new Vector2(1 / cols, 1 / ROWS) };

	let drawnFor = "";
	let paintedAt = Number.NEGATIVE_INFINITY;
	function paint(signature: string, clock: number, still: boolean) {
		if (signature === drawnFor) return;
		if (!still && clock - paintedAt < REPAINT && clock >= paintedAt) return;
		drawnFor = signature;
		paintedAt = clock;
		const before = renderer.getRenderTarget();
		const clear = renderer.getClearAlpha();
		renderer.setRenderTarget(sheet);
		renderer.setClearAlpha(0);
		renderer.clear(true, true, false);
		sheet.scissorTest = true;
		for (const frame of frames) {
			sheet.viewport.set(frame.col * CELL, frame.row * CELL_H, CELL, CELL_H);
			sheet.scissor.set(frame.col * CELL, frame.row * CELL_H, CELL, CELL_H);
			renderer.setRenderTarget(sheet);
			frame.mesh.visible = true;
			renderer.render(pictures, frame.camera);
			frame.mesh.visible = false;
		}
		sheet.scissorTest = false;
		sheet.viewport.set(0, 0, sheet.width, sheet.height);
		renderer.setRenderTarget(before);
		renderer.setClearAlpha(clear);
	}

	return {
		models,
		count: models.length,
		/** The models' heights, so a far tree's card can be scaled like the near one. */
		heightOf: (model: number) => models[model]!.height,
		/** The near trees' draws, to be placed (all together) relative to the scene's origin. */
		meshes: meshes.map((entry) => entry.mesh),
		/**
		 * Puts these trees up as the near ones, `PLANTED` numbers each: model (place in
		 * growModels), x, ground, z, scale of the model, turn, seed, shade.
		 */
		plant(trees: ArrayLike<number>) {
			const counts = models.map(() => 0);
			for (let i = 0; i < trees.length; i += PLANTED) counts[trees[i]!]!++;
			meshes.forEach((entry, m) => {
				if (counts[m]! > entry.slot.capacity) {
					entry.slot.geometry.dispose();
					entry.slot = geometryOf(entry.model, Math.ceil(counts[m]! * 1.5));
					entry.mesh.geometry = entry.slot.geometry;
				}
				entry.slot.geometry.instanceCount = 0;
			});
			for (let i = 0; i < trees.length; i += PLANTED) {
				const { slot } = meshes[trees[i]!]!;
				const k = slot.geometry.instanceCount++;
				slot.tree.array.set(
					[trees[i + 1]!, trees[i + 2]!, trees[i + 3]!, trees[i + 4]!],
					k * 4,
				);
				slot.look.array.set(
					[trees[i + 5]!, trees[i + 6]!, trees[i + 7]!, 0],
					k * 4,
				);
			}
			for (const entry of meshes) {
				entry.slot.tree.needsUpdate = true;
				entry.slot.look.needsUpdate = true;
				entry.mesh.visible = entry.slot.geometry.instanceCount > 0;
			}
		},
		/** Draws the sheet again if the light (`signature`) has changed, at most every REPAINT seconds while moving. */
		paint,
		dispose() {
			for (const { mesh, slot } of meshes) {
				scene.remove(mesh);
				slot.geometry.dispose();
			}
			for (const frame of frames) frame.mesh.geometry.dispose();
			material.dispose();
			pictureMaterial.dispose();
			leafAtlas.dispose();
			sheet.dispose();
		},
	};
}
export type TreeKit = ReturnType<typeof createTreeKit>;
/** Numbers for each near tree given to TreeKit.plant. */
export const PLANTED = 8;

/**
 * The train window's near trees: those of the town's chunks in view, refilled as the train goes.
 */
export function createForest(
	scene: Scene,
	renderer: WebGLRenderer,
	uniforms: Record<string, { value: unknown }>,
) {
	const kit = createTreeKit(scene, renderer, uniforms);
	const { models } = kit;
	let origin = 0;
	let filledFor: unknown[] = [];
	let filledAt = Number.NaN;
	function fill(
		lists: { index: number; trees: Float32Array }[],
		from: number,
		distance: number,
		spread: number,
	) {
		origin = from;
		filledAt = distance;
		// Only the trees the window may see before the next listing: within its view either side
		// at their own distance back, and the way the train goes in the meantime.
		const seen = (index: number, trees: Float32Array, i: number) =>
			Math.abs(index * 80 + trees[i]! - distance) <
			spread * -trees[i + 2]! + REFILL + 20;
		const planted: number[] = [];
		for (const { index, trees } of lists)
			for (let i = 0; i < trees.length; i += TREE_STRIDE) {
				if (!seen(index, trees, i)) continue;
				const m = modelOf(trees[i + 6]!, trees[i + 5]!);
				const x = index * 80 + trees[i]! - origin;
				planted.push(
					m,
					x,
					trees[i + 1]!,
					trees[i + 2]!,
					trees[i + 3]! / models[m]!.height,
					trees[i + 4]!,
					trees[i + 5]!,
					trees[i + 7]!,
				);
			}
		kit.plant(planted);
	}

	return {
		models,
		count: kit.count,
		heightOf: kit.heightOf,
		/** The near tree instanced meshes, reused by the directional shadow pass. */
		meshes: kit.meshes,
		/** Keeps the near trees those of `lists` (the chunks in view), and the sheet in today's light. */
		update(
			lists: { index: number; trees: Float32Array }[],
			at: {
				distance: number;
				spread: number;
				signature: string;
				clock: number;
				still: boolean;
			},
		) {
			const { distance } = at;
			const from = Math.floor(distance / ORIGIN) * ORIGIN;
			if (
				from !== origin ||
				!(Math.abs(distance - filledAt) < REFILL) ||
				lists.length !== filledFor.length ||
				lists.some((list, i) => list !== filledFor[i])
			) {
				fill(lists, from, distance, at.spread);
				filledFor = lists;
			}
			for (const mesh of kit.meshes) mesh.position.x = origin - distance;
			kit.paint(at.signature, at.clock, at.still);
		},
		dispose: kit.dispose,
	};
}
export type Forest = ReturnType<typeof createForest>;
