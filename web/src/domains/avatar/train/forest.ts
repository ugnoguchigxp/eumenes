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
	Vector4,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import { TREE_STRIDE } from "./parts";
import { growModels, modelOf, type Model } from "./tree-models";
import { treeFragment, treeVertex } from "./tree-shaders";

/** Each model's picture on the sheet the far cards show: this many pixels wide, twice as tall. */
const CELL = 256;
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
 * The near trees, built whole from the models: one instanced draw per model, refilled when the
 * town's chunks change. And the sheet of pictures of the models that the far cards show, drawn
 * again whenever the light or the season has moved on.
 */
export function createForest(
	scene: Scene,
	renderer: WebGLRenderer,
	uniforms: Record<string, { value: unknown }>,
) {
	const models = growModels();
	const material = new ShaderMaterial({
		uniforms,
		vertexShader: treeVertex,
		fragmentShader: treeFragment,
		side: DoubleSide,
		// Leaf edges and the gaps between leaves cover part of a pixel: with the canvas's
		// multisampling the sky shows through without sorting anything.
		alphaToCoverage: true,
	});
	const meshes = models.map((model) => {
		const slot = geometryOf(model, 64);
		const mesh = new Mesh(slot.geometry, material);
		mesh.frustumCulled = false;
		scene.add(mesh);
		return { mesh, slot, model };
	});

	// The sheet: one picture per model, side on, in today's light.
	const sheet = new WebGLRenderTarget(CELL * models.length, CELL * 2, {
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
		// A frame twice as tall as wide, the model standing at its bottom.
		// Some room round the model for the leaves swaying in the wind.
		const high = Math.max(model.height * 1.04, model.half * 4.4);
		const wide = high / 2;
		return {
			mesh,
			camera: new OrthographicCamera(-wide / 2, wide / 2, high, 0, -50, 50),
			frame: new Vector4(
				(i * CELL) / (CELL * models.length),
				CELL / (CELL * models.length),
				wide / 2,
				high,
			),
		};
	});
	for (const frame of frames) frame.camera.position.set(0, 0, 20);
	uniforms.uSheet = { value: sheet.texture };
	uniforms.uFrames = { value: frames.map((frame) => frame.frame) };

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
		frames.forEach((frame, i) => {
			sheet.viewport.set(i * CELL, 0, CELL, CELL * 2);
			sheet.scissor.set(i * CELL, 0, CELL, CELL * 2);
			renderer.setRenderTarget(sheet);
			frame.mesh.visible = true;
			renderer.render(pictures, frame.camera);
			frame.mesh.visible = false;
		});
		sheet.scissorTest = false;
		sheet.viewport.set(0, 0, sheet.width, sheet.height);
		renderer.setRenderTarget(before);
		renderer.setClearAlpha(clear);
	}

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
		const counts = models.map(() => 0);
		for (const { index, trees } of lists)
			for (let i = 0; i < trees.length; i += TREE_STRIDE)
				if (seen(index, trees, i))
					counts[modelOf(trees[i + 6]!, trees[i + 5]!)]!++;
		meshes.forEach((entry, m) => {
			if (counts[m]! > entry.slot.capacity) {
				entry.slot.geometry.dispose();
				entry.slot = geometryOf(entry.model, Math.ceil(counts[m]! * 1.5));
				entry.mesh.geometry = entry.slot.geometry;
			}
			entry.slot.geometry.instanceCount = 0;
		});
		for (const { index, trees } of lists)
			for (let i = 0; i < trees.length; i += TREE_STRIDE) {
				if (!seen(index, trees, i)) continue;
				const m = modelOf(trees[i + 6]!, trees[i + 5]!);
				const { slot, model } = meshes[m]!;
				const k = slot.geometry.instanceCount++;
				const x = index * 80 + trees[i]! - origin;
				slot.tree.array.set(
					[x, trees[i + 1]!, trees[i + 2]!, trees[i + 3]! / model.height],
					k * 4,
				);
				slot.look.array.set(
					[trees[i + 4]!, trees[i + 5]!, trees[i + 7]!, 0],
					k * 4,
				);
			}
		for (const { slot } of meshes) {
			slot.tree.needsUpdate = true;
			slot.look.needsUpdate = true;
		}
	}

	return {
		models,
		count: models.length,
		/** The models' heights, so a far tree's card can be scaled like the near one. */
		heightOf: (model: number) => models[model]!.height,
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
			for (const { mesh } of meshes) mesh.position.x = origin - distance;
			paint(at.signature, at.clock, at.still);
		},
		dispose() {
			for (const { mesh, slot } of meshes) {
				scene.remove(mesh);
				slot.geometry.dispose();
			}
			for (const frame of frames) frame.mesh.geometry.dispose();
			material.dispose();
			pictureMaterial.dispose();
			sheet.dispose();
		},
	};
}
export type Forest = ReturnType<typeof createForest>;
