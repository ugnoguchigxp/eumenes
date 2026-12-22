import {
	BufferAttribute,
	Color,
	DoubleSide,
	DynamicDrawUsage,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	OrthographicCamera,
	Scene,
	ShaderMaterial,
	Vector2,
	Vector3,
	Vector4,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import type { Build } from "./mesh";
import { foliageAt } from "./seasons";
import {
	treeFragment,
	treeShadowFragment,
	treeShadowVertex,
	treeVertex,
} from "./shaders";
import type { Rgb, Species } from "./kinds";
import { species } from "./species";
import { sprayTexture } from "./sprays";
import type { TreeStock } from "./stock";

type Uniforms = Record<string, { value: unknown }>;

/** Each model's picture on the sheet for the far trees, in rows. */
const CELL = 256;
const CELL_H = 512;
const ROWS = 2;
/** While the light changes, the pictures are drawn again at most this often, in seconds. */
const REPAINT = 0.25;
/** Nearer than this a tree is its full model; further, the light one. The full one has thinned to the light one between THIN's distances. */
const FULL = 30;
/** And within this its closest one, of smooth round branches: the same leaves, so the change does not show. */
const CLOSE = 12;
const sizes = ["close", "full", "light"] as const;
const THIN = [9, 21] as const;
/** Numbers for each near tree given to TreeKit.plant. */
export const PLANTED = 8;

function surface(build: Build) {
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute("position", new BufferAttribute(build.position, 3));
	geometry.setAttribute("normal", new BufferAttribute(build.normal, 3));
	geometry.setAttribute("uv", new BufferAttribute(build.uv, 2));
	geometry.setAttribute("aPart", new BufferAttribute(build.part, 4));
	geometry.setAttribute("aStem", new BufferAttribute(build.stem, 4));
	geometry.setIndex(new BufferAttribute(build.index, 1));
	return geometry;
}

/** One draw of many trees of a model. */
function slotOf(build: Build, capacity: number) {
	const geometry = surface(build);
	const tree = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
	const look = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
	tree.setUsage(DynamicDrawUsage);
	look.setUsage(DynamicDrawUsage);
	geometry.setAttribute("aTree", tree);
	geometry.setAttribute("aLook", look);
	geometry.instanceCount = 0;
	// The same trees for the sun's view of them, and after them those that only cast a shadow.
	const casting = new InstancedBufferGeometry();
	casting.setIndex(geometry.index);
	for (const [name, attribute] of Object.entries(geometry.attributes))
		casting.setAttribute(name, attribute);
	casting.instanceCount = 0;
	const dispose = () => {
		geometry.dispose();
		casting.dispose();
	};
	return { geometry, casting, tree, look, capacity, dispose };
}

const colour = (c: Rgb) => ({ value: new Color(c[0], c[1], c[2]) });

/** A kind's own numbers for the shaders; its foliage's are set anew as the season goes. */
function ownUniforms({ look }: Species, layers: readonly [number, number]) {
	const { bark } = look;
	return {
		uPhase: { value: new Vector4(0, 0, 0, 0) },
		uLayers: { value: new Vector2(...layers) },
		uFresh: colour(look.fresh),
		uFull: colour(look.leaf),
		uTurn: { value: look.turn.map((c) => new Vector3(...c)) },
		uFlower: colour(look.flower ?? [1, 1, 1]),
		uThrough: { value: look.through },
		uBarkDark: colour(bark.dark),
		uBarkPale: colour(bark.pale),
		uBarkUpper: colour(bark.upper),
		uBark: {
			value: new Vector4(...bark.grain, bark.bands, bark.plates),
		},
		uBarkMore: { value: new Vector3(bark.rings, bark.above, bark.foot) },
	};
}

/**
 * The trees of species.ts for a scene: one draw per model for those near by and one for those a
 * little further off, and the sheet of the models' pictures that far cards show (cardVertex),
 * drawn again whenever the light or the season has moved on. `stock` is stock.ts's; `uniforms` are
 * the scene's light.
 */
export function createTreeKit(
	scene: Scene,
	renderer: WebGLRenderer,
	uniforms: Uniforms,
	{ models, sprays, layers }: TreeStock,
) {
	const texture = sprayTexture(sprays);
	uniforms.uSprays = { value: texture };
	uniforms.uThin = { value: new Vector2(...THIN) };
	const own = species.map((s, i) => ownUniforms(s, layers[i]!));
	const materials: ShaderMaterial[] = [];
	const material = (i: number, defines: Record<string, string>) => {
		const made = new ShaderMaterial({
			uniforms: { ...uniforms, ...own[i] },
			vertexShader: treeVertex,
			fragmentShader: treeFragment,
			side: DoubleSide,
			// Leaf edges cover part of a pixel: with multisampling the sky shows through unsorted.
			alphaToCoverage: !("PICTURE" in defines),
			defines,
		});
		materials.push(made);
		return made;
	};

	const draws = models.flatMap((model, i) => {
		const shadow = new ShaderMaterial({
			uniforms: { ...uniforms, ...own[i] },
			vertexShader: treeShadowVertex,
			fragmentShader: treeShadowFragment,
			side: DoubleSide,
		});
		materials.push(shadow);
		return sizes.map((size, place) => {
			const build = model[size];
			const slot = slotOf(build, 16);
			const mesh = new Mesh(
				slot.geometry,
				material(i, size === "light" ? {} : { FULL: "1" }),
			);
			mesh.frustumCulled = false;
			mesh.visible = false;
			// Before the rest of the scene the near ones, then those further off.
			mesh.renderOrder = place - sizes.length;
			scene.add(mesh);
			const caster = new Mesh(slot.casting, shadow);
			caster.frustumCulled = false;
			caster.visible = false;
			return { mesh, caster, slot, build };
		});
	});

	const cols = Math.ceil(models.length / ROWS);
	const sheet = new WebGLRenderTarget(CELL * cols, CELL_H * ROWS, {
		samples: 0,
		depthBuffer: true,
	});
	sheet.texture.generateMipmaps = true;
	sheet.texture.minFilter = LinearMipmapLinearFilter;
	sheet.texture.magFilter = LinearFilter;
	const pictures = new Scene();
	const frames = models.map((model, i) => {
		const geometry = surface(model.full);
		geometry.instanceCount = 1;
		const mesh = new Mesh(geometry, material(i, { PICTURE: "1" }));
		mesh.frustumCulled = false;
		mesh.visible = false;
		pictures.add(mesh);
		// A frame twice as tall as wide, the model standing at its bottom, with sway room.
		const high = Math.max(model.height * 1.04, model.half * 4.2);
		const wide = high / 2;
		const col = i % cols;
		const row = Math.floor(i / cols);
		const camera = new OrthographicCamera(
			-wide / 2,
			wide / 2,
			high,
			0,
			-50,
			50,
		);
		camera.position.set(0, 0, 20);
		return {
			mesh,
			col,
			row,
			camera,
			frame: new Vector4(col / cols, row / ROWS, wide / 2, high),
		};
	});
	uniforms.uSheet = { value: sheet.texture };
	uniforms.uFrames = { value: frames.map((frame) => frame.frame) };
	uniforms.uCellUv = { value: new Vector2(1 / cols, 1 / ROWS) };

	let drawnFor = "";
	let paintedAt = Number.NEGATIVE_INFINITY;
	/** Draws the sheet again if the light (`signature`) or the season has changed, at most every REPAINT seconds while moving. */
	function paint(signature: string, clock: number, still: boolean) {
		const now =
			signature +
			own
				.map(({ uPhase }) =>
					uPhase.value.toArray().map((x) => Math.round(x * 40)),
				)
				.join();
		if (now === drawnFor) return;
		if (!still && clock - paintedAt < REPAINT && clock >= paintedAt) return;
		drawnFor = now;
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
		count: models.length,
		/** The models' heights, so a far tree's card can be scaled like the near one. */
		heightOf: (model: number) => models[model]!.height,
		/** The near trees' draws, each with what casts its shadow. */
		draws: draws as readonly { mesh: Mesh; caster: Mesh }[],
		/**
		 * Puts these trees up as the near ones, `PLANTED` numbers each: model (place in species.ts),
		 * x, ground, z, scale of the model, turn, seed, shade. (x, z) is where the eye is, and
		 * `ahead` how far along x it will go before the next listing: a tree is drawn as finely as it
		 * will be near. Those from the number `drawn` on only cast their shadows: cards show them.
		 */
		plant(
			trees: ArrayLike<number>,
			x: number,
			z: number,
			ahead = 0,
			drawn = trees.length,
		) {
			const row: { from: number; far: number; draw: number }[] = [];
			for (let from = 0; from < trees.length; from += PLANTED) {
				const along = trees[from + 1]! - x;
				const far = Math.hypot(
					along - Math.min(ahead, Math.max(0, along)),
					trees[from + 3]! - z,
				);
				const size = far < CLOSE ? 0 : far < FULL ? 1 : 2;
				row.push({ from, far, draw: trees[from]! * sizes.length + size });
			}
			// The nearest first: what they hide need not be coloured.
			const casts = (from: number) => Number(from >= drawn);
			row.sort((a, b) => casts(a.from) - casts(b.from) || a.far - b.far);
			const counts = draws.map(() => 0);
			for (const { draw } of row) counts[draw]!++;
			draws.forEach((draw, d) => {
				if (counts[d]! > draw.slot.capacity) {
					draw.slot.dispose();
					draw.slot = slotOf(draw.build, Math.ceil(counts[d]! * 1.5));
					draw.mesh.geometry = draw.slot.geometry;
					draw.caster.geometry = draw.slot.casting;
				}
				draw.slot.geometry.instanceCount = 0;
				draw.slot.casting.instanceCount = 0;
			});
			for (const { from, draw } of row) {
				const { slot } = draws[draw]!;
				const k = slot.casting.instanceCount++ * 4;
				if (from < drawn) slot.geometry.instanceCount++;
				for (let c = 0; c < 4; c++)
					slot.tree.array[k + c] = trees[from + 1 + c]!;
				for (let c = 0; c < 3; c++)
					slot.look.array[k + c] = trees[from + 5 + c]!;
			}
			for (const { slot, mesh, caster } of draws) {
				slot.tree.needsUpdate = true;
				slot.look.needsUpdate = true;
				mesh.visible = slot.geometry.instanceCount > 0;
				caster.visible = slot.casting.instanceCount > 0;
			}
		},
		/** Sets every kind's foliage for the time of the year (0 to 4 from the start of March). */
		season(season: number) {
			species.forEach(({ year }, i) => {
				const { bare, turned, fresh, bloom } = foliageAt(year, season);
				own[i]!.uPhase.value.set(bare, turned, fresh, bloom);
			});
		},
		paint,
		dispose() {
			for (const { mesh, slot } of draws) {
				scene.remove(mesh);
				slot.dispose();
			}
			for (const frame of frames) frame.mesh.geometry.dispose();
			for (const made of materials) made.dispose();
			texture.dispose();
			sheet.dispose();
		},
	};
}
export type TreeKit = ReturnType<typeof createTreeKit>;
