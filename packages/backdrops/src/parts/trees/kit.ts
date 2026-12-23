import {
	BufferAttribute,
	BufferGeometry,
	ClampToEdgeWrapping,
	DataTexture,
	DoubleSide,
	DynamicDrawUsage,
	FloatType,
	FrontSide,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	NearestFilter,
	type PerspectiveCamera,
	RGBAFormat,
	type Scene,
	ShaderMaterial,
	Vector2,
	type WebGLRenderer,
} from "three";
import type { Vision } from "../vision/kinds";
import { barkLayerOf, barkTexture } from "./bark";
import { seated } from "./cards";
import { closeUniforms, createCloseSprigs } from "./close";
import { createImpostorBaker } from "./impostor";
import type { Surface, TreeModel } from "./mesh";
import { barks, drawnAt } from "./nearness";
import { foliageAt } from "./seasons";
import { createShed } from "./shed-three";
import {
	barkFragment,
	barkShadowFragment,
	barkShadowVertex,
	barkVertex,
	foliageFragment,
	foliageShadowFragment,
	foliageShadowVertex,
	foliageVertex,
	SPECIES_TEX_H,
	SPECIES_TEX_W,
} from "./shaders";
import { species } from "./species";
import { createSprayAtlas } from "./sprays";
import type { GrownTree, TreeStock } from "./stock";
import type { ShadowMap } from "../sun-shadows";

type Uniforms = Record<string, { value: unknown }>;

const finenesses = ["close", "full", "light"] as const;
/** Numbers for each near tree given to TreeKit.plant. */
export const PLANTED = 8;

/** What the graphics card holds of the surfaces: one copy each, however many geometries draw it. */
function createSurfaces() {
	const made = new Map<Surface, BufferGeometry>();
	return (surf: Surface) => {
		let geometry = made.get(surf);
		if (geometry) return geometry;
		geometry = new BufferGeometry();
		geometry.setAttribute("position", new BufferAttribute(surf.position, 3));
		geometry.setAttribute("normal", new BufferAttribute(surf.normal, 3));
		geometry.setAttribute("uv", new BufferAttribute(surf.uv, 2));
		geometry.setAttribute("aPart", new BufferAttribute(surf.part, 4));
		geometry.setAttribute("aStem", new BufferAttribute(surf.stem, 4));
		geometry.setIndex(new BufferAttribute(surf.index, 1));
		made.set(surf, geometry);
		return geometry;
	};
}

/** `surface` drawn for up to `capacity` trees. */
function roomFor(capacity: number, surface: BufferGeometry) {
	const geometry = new InstancedBufferGeometry();
	for (const [name, attribute] of Object.entries(surface.attributes))
		geometry.setAttribute(name, attribute);
	geometry.setIndex(surface.index);
	const tree = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
	const look = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
	tree.setUsage(DynamicDrawUsage);
	look.setUsage(DynamicDrawUsage);
	geometry.setAttribute("aTree", tree);
	geometry.setAttribute("aLook", look);
	geometry.instanceCount = 0;
	return { geometry, tree, look, capacity };
}

/** The trees of one model drawn one way: `count` of them are listed. */
type Slot = ReturnType<typeof roomFor> & {
	mesh: Mesh<InstancedBufferGeometry>;
	surface: BufferGeometry;
	count: number;
};

/** Disposes of `geometry`, but not of the surface that others go on drawing. */
function letGo(geometry: InstancedBufferGeometry, surface: BufferGeometry) {
	for (const name of Object.keys(surface.attributes))
		geometry.deleteAttribute(name);
	geometry.setIndex(null);
	geometry.dispose();
}

function buildSpeciesData(layers: TreeStock["layers"]) {
	const data = new Float32Array(SPECIES_TEX_W * SPECIES_TEX_H * 4);
	const setRow = (
		m: number,
		row: number,
		r: number,
		g: number,
		b: number,
		a: number,
	) => {
		const o = (row * SPECIES_TEX_W + m) * 4;
		data[o] = r;
		data[o + 1] = g;
		data[o + 2] = b;
		data[o + 3] = a;
	};
	species.forEach(({ look, foliage }, m) => {
		const [lStart, lCount, fStart, fCount] = layers[m]!;
		const { bark } = look;
		setRow(m, 0, 0, 0, 0, 0);
		setRow(m, 1, look.fresh[0], look.fresh[1], look.fresh[2], look.through);
		setRow(m, 2, look.leaf[0], look.leaf[1], look.leaf[2], lStart);
		setRow(m, 3, look.turn[0][0], look.turn[0][1], look.turn[0][2], fStart);
		setRow(m, 4, look.turn[1][0], look.turn[1][1], look.turn[1][2], lCount);
		setRow(m, 5, look.turn[2][0], look.turn[2][1], look.turn[2][2], fCount);
		const fl = look.flower ?? [1, 1, 1];
		setRow(m, 6, fl[0], fl[1], fl[2], barkLayerOf(bark.kind));
		setRow(m, 7, bark.dark[0], bark.dark[1], bark.dark[2], bark.foot);
		setRow(m, 8, bark.pale[0], bark.pale[1], bark.pale[2], bark.above);
		setRow(m, 9, bark.upper[0], bark.upper[1], bark.upper[2], bark.rings);
		// (The third: whether it has solid sprigs, once it is there.)
		setRow(m, 10, bark.plates, bark.bands, 0, look.glows ?? 1);
		const { rise, hang, up } = seated(foliage);
		setRow(m, 11, rise, hang, foliage.crossed ? 1 : 0, up);
	});
	const tex = new DataTexture(
		data,
		SPECIES_TEX_W,
		SPECIES_TEX_H,
		RGBAFormat,
		FloatType,
	);
	tex.minFilter = NearestFilter;
	tex.magFilter = NearestFilter;
	tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
	tex.generateMipmaps = false;
	tex.needsUpdate = true;
	/** Has solid sprigs stand for the cards of model `m` near by. */
	const solid = (m: number) => {
		data[(10 * SPECIES_TEX_W + m) * 4 + 2] = 1;
		tex.needsUpdate = true;
	};
	return { data, tex, setRow, solid };
}

function createMaterials(uniforms: Uniforms, woods?: ShadowMap) {
	const bark = barkFragment(woods);
	return {
		barkMat: new ShaderMaterial({
			uniforms,
			vertexShader: barkVertex,
			fragmentShader: bark,
			side: FrontSide,
		}),
		/** For the trees whose bark is giving way to a finer or coarser one (./nearness.ts). */
		dissolvingMats: finenesses.map((fineness) => {
			const { from, to } = barks[fineness];
			return new ShaderMaterial({
				uniforms: { ...uniforms, uSeen: { value: new Vector2(from, to) } },
				vertexShader: barkVertex,
				fragmentShader: bark,
				side: FrontSide,
				alphaToCoverage: true,
				defines: { DISSOLVE: "1" },
			});
		}),
		foliageMat: new ShaderMaterial({
			uniforms,
			vertexShader: foliageVertex,
			fragmentShader: foliageFragment,
			side: DoubleSide,
			alphaToCoverage: true,
		}),
		barkShadowMat: new ShaderMaterial({
			uniforms,
			vertexShader: barkShadowVertex,
			fragmentShader: barkShadowFragment,
			side: FrontSide,
		}),
		foliageShadowMat: new ShaderMaterial({
			uniforms,
			vertexShader: foliageShadowVertex,
			fragmentShader: foliageShadowFragment,
			side: DoubleSide,
		}),
	};
}

/**
 * Shared-material instanced tree renderer. A model takes up nothing until it is in the stock and is drawn:
 * - Split FrontSide bark (drawn first for Early-Z) and alpha-to-coverage foliage. The bark is solid but
 *   for the few trees where a finer or coarser one is dissolving in or out (./nearness.ts).
 * - Foliage and foliage shadows skip completely when deciduous trees are bare.
 * - Shadow casters are the same at any distance.
 * - 4-view normal-baked MRT impostors relit dynamically in real time (zero sun-driven rebakes).
 */
export function createTreeKit(
	scene: Scene,
	renderer: WebGLRenderer,
	uniforms: Uniforms,
	stock: TreeStock,
	/**
	 * `sheds`: petals and leaves come down from them (./shed.ts), blown about by `blow`. `woods`: one goes
	 * in among them, so moss grows on their feet and the shadows of that map fall on their trunks.
	 */
	{ sheds = false, woods }: { sheds?: boolean; woods?: ShadowMap } = {},
) {
	const { layers } = stock;
	const letSprigsGo = stock.hold?.();
	Object.assign(uniforms, closeUniforms());
	const closeBy = stock.hold && createCloseSprigs(scene, uniforms, layers);
	const atlas = createSprayAtlas(renderer);
	const barkTex = barkTexture(stock.bark);
	const speciesBuf = buildSpeciesData(layers);
	uniforms.uSprays = { value: atlas.texture };
	uniforms.uBarkTex = { value: barkTex };
	uniforms.uSpeciesData = { value: speciesBuf.tex };

	// A few materials, shared by all the models.
	const {
		barkMat,
		dissolvingMats,
		foliageMat,
		barkShadowMat,
		foliageShadowMat,
	} = createMaterials(uniforms, woods);

	const shed = sheds ? createShed(scene, uniforms) : undefined;

	const surfaceOf = createSurfaces();
	const slots: Slot[] = [];
	function createSlot(surf: Surface, material: ShaderMaterial, order?: number) {
		const surface = surfaceOf(surf);
		const room = roomFor(16, surface);
		const mesh = new Mesh(room.geometry, material);
		mesh.frustumCulled = false;
		mesh.visible = false;
		const slot: Slot = { ...room, mesh, surface, count: 0 };
		slots.push(slot);
		// (What casts a shadow is in the shadows' own scene.)
		if (order !== undefined) {
			mesh.renderOrder = order;
			scene.add(mesh);
		}
		return slot;
	}
	/** The ways one model is drawn. */
	const bundleOf = (model: TreeModel) => ({
		// All solid bark goes before the foliage, for maximum Early-Z rejection.
		solid: finenesses.map((f) => createSlot(model[f].bark, barkMat, -4)),
		dissolving: finenesses.map((f, i) =>
			createSlot(model[f].bark, dissolvingMats[i]!, -3.5),
		),
		/** With the cards' second planes, and without. */
		crossed: createSlot(model.full.foliage, foliageMat, -3),
		single: createSlot(model.light.foliage, foliageMat, -2),
		barkCast: createSlot(model.cast.bark, barkShadowMat),
		foliageCast: createSlot(model.cast.foliage, foliageShadowMat),
	});
	const bundles = new Map<number, ReturnType<typeof bundleOf>>();
	const noCaster = new Mesh();
	noCaster.visible = false;
	const draws: { mesh: Mesh; caster: Mesh }[] = [];

	const impostor = createImpostorBaker(
		renderer,
		species.length,
		speciesBuf.tex,
		atlas.texture,
		barkTex,
	);
	uniforms.uSheet = { value: impostor.albedoTex };
	uniforms.uSheetNormal = { value: impostor.normalTex };
	uniforms.uFrames = { value: impostor.frames };

	const laid = new Set<number>();
	/** Takes up a model that is in the stock: from now on its trees are drawn. */
	function take(m: number, { model, sprays, sprigs }: GrownTree) {
		for (const [tile, levels] of sprays) {
			if (laid.has(tile)) continue;
			laid.add(tile);
			atlas.put(tile, levels);
		}
		const b = bundleOf(model);
		bundles.set(m, b);
		draws.push(
			{ mesh: b.solid[0]!.mesh, caster: b.barkCast.mesh },
			{ mesh: b.crossed.mesh, caster: b.foliageCast.mesh },
			...[...b.solid.slice(1), ...b.dissolving, b.single].map(({ mesh }) => ({
				mesh,
				caster: noCaster,
			})),
		);
		const { full } = model;
		impostor.add(m, model, surfaceOf(full.bark), surfaceOf(full.foliage));
		shed?.add(m, model);
		if (!closeBy || !sprigs) return;
		closeBy.add(m, model, sprigs);
		speciesBuf.solid(m);
	}
	const wanted = new Set<number>();
	let trouble: { why: unknown } | undefined;
	/** Takes up those that have been made since, `most` of them at once. Returns whether none is still to come. */
	function come(most = Number.POSITIVE_INFINITY) {
		if (trouble) throw trouble.why;
		let left = most;
		for (const m of wanted) {
			const own = stock.grown.get(m);
			if (!own || !left) continue;
			take(m, own);
			wanted.delete(m);
			left--;
		}
		return !wanted.size;
	}
	for (const m of stock.grown.keys()) wanted.add(m);
	come();

	const hasFoliage = species.map(() => true);
	/** How far on in its year each model is, as far as one sees it from afar. */
	let phases: string[] = species.map(() => "");

	function applyFoliageVisibility() {
		for (const [m, b] of bundles)
			for (const { mesh, count } of [b.crossed, b.single, b.foliageCast])
				mesh.visible = hasFoliage[m]! && count > 0;
	}

	/**
	 * Lists the trees to draw, PLANTED numbers each, seen from `x`, `z` until the next listing: by then
	 * the eye may have gone `ahead` metres along x, and `about` any way. From `drawn` on they only cast
	 * shadows. `base`: where the scene's origin is on the land.
	 */
	function plant(
		trees: ArrayLike<number>,
		x: number,
		z: number,
		{
			ahead = 0,
			about = 0,
			base = [0, 0],
		}: { ahead?: number; about?: number; base?: readonly [number, number] },
		drawn = trees.length,
	) {
		const row: {
			from: number;
			far: number;
			slots: Slot[];
		}[] = [];
		for (const slot of slots) slot.count = 0;
		for (let from = 0; from < trees.length; from += PLANTED) {
			const b = bundles.get(trees[from]!)!;
			const along = trees[from + 1]! - x;
			const aside = trees[from + 3]! - z;
			const least =
				Math.hypot(along - Math.min(ahead, Math.max(0, along)), aside) - about;
			const most =
				Math.hypot(Math.max(Math.abs(along), Math.abs(along - ahead)), aside) +
				about;
			const into = [b.barkCast, b.foliageCast];
			if (from < drawn) {
				const { bark, crossed } = drawnAt(least, most);
				for (const { fineness, dissolving } of bark)
					into.push(
						b[dissolving ? "dissolving" : "solid"][
							finenesses.indexOf(fineness)
						]!,
					);
				into.push(crossed ? b.crossed : b.single);
			}
			for (const slot of into) slot.count++;
			row.push({ from, far: least, slots: into });
		}
		for (const slot of slots) {
			if (slot.count > slot.capacity) {
				letGo(slot.geometry, slot.surface);
				Object.assign(slot, roomFor(Math.ceil(slot.count * 1.5), slot.surface));
				slot.mesh.geometry = slot.geometry;
			}
			slot.count = 0;
		}
		// The nearest first: they hide what is behind them.
		row.sort((a, b) => a.far - b.far);
		for (const { from, slots: into } of row)
			for (const slot of into) {
				const k = slot.count++ * 4;
				for (let c = 0; c < 4; c++)
					slot.tree.array[k + c] = trees[from + 1 + c]!;
				for (let c = 0; c < 3; c++)
					slot.look.array[k + c] = trees[from + 5 + c]!;
				slot.look.array[k + 3] = trees[from]!;
			}
		for (const slot of slots) {
			slot.geometry.instanceCount = slot.count;
			slot.mesh.visible = slot.count > 0;
			if (!slot.count) continue;
			for (const attribute of [slot.tree, slot.look]) {
				attribute.clearUpdateRanges();
				attribute.addUpdateRange(0, slot.count * 4);
				attribute.needsUpdate = true;
			}
		}
		applyFoliageVisibility();
		const near: number[] = Array.prototype.slice.call(trees, 0, drawn);
		closeBy?.plant(near, x, z, ahead + about);
		shed?.plant(near, x, z, ahead + about, base);
	}

	function season(timeOfYear: number) {
		const now = species.map(({ year }) => foliageAt(year, timeOfYear));
		closeBy?.season(now);
		shed?.season(timeOfYear);
		phases = now.map(({ bare, turned, fresh, bloom }, m) => {
			speciesBuf.setRow(m, 0, bare, turned, fresh, bloom);
			hasFoliage[m] = bare < 0.99 || bloom > 0.001;
			return [bare, turned, fresh, bloom]
				.map((share) => Math.round(share * 20))
				.join();
		});
		speciesBuf.tex.needsUpdate = true;
		applyFoliageVisibility();
	}

	/** Bakes the 4-view impostors of the models that are new, or whose season's phase has changed (ignores sun motion). */
	function paint(_signature: string, _clock: number, _still: boolean) {
		impostor.bake(phases, hasFoliage);
	}

	return {
		/** How many models there may be. */
		count: species.length,
		/** Asks for models that the stock may not have yet: each is drawn once it is there (`come`). */
		want(models: Iterable<number>) {
			const lacking = [...models].filter(
				(m) => !wanted.has(m) && !bundles.has(m),
			);
			if (!lacking.length) return;
			for (const m of lacking) wanted.add(m);
			stock.grow(lacking).catch((why: unknown) => {
				trouble = { why };
			});
		},
		come,
		has: (model: number) => bundles.has(model),
		heightOf: (model: number) => stock.grown.get(model)!.model.height,
		/** More of them come with every model. */
		draws: draws as readonly { mesh: Mesh; caster: Mesh }[],
		plant,
		season,
		/**
		 * Draws the sprigs near `camera` solid, in every picture anew, once the trees are listed; as if seen
		 * from `eye` if that is given. Only with a stock that has them.
		 */
		closeUp: (camera: PerspectiveCamera, eye = camera.position) =>
			closeBy?.look(camera, eye),
		/**
		 * Before each picture of trees that shed: the weather, `clock` seconds on. With `still` what is in the
		 * air is always the same. In a vision, which paints anew what stands there, there is nothing in the air.
		 */
		blow: (
			weather: { wind: number; rain: number },
			clock: number,
			still = false,
			vision: Vision = "none",
		) => shed?.blow(weather, still ? 0 : clock, vision === "none"),
		/** How many trees let something fall now, for tests. */
		get shedding() {
			return shed?.trees ?? 0;
		},
		paint,
		dispose() {
			closeBy?.dispose();
			shed?.dispose();
			letSprigsGo?.();
			for (const { mesh, geometry, surface } of slots) {
				scene.remove(mesh);
				// With the surface's own attributes this time: nothing else has them let go on the card.
				geometry.dispose();
				surface.dispose();
			}
			for (const material of [
				barkMat,
				...dissolvingMats,
				foliageMat,
				barkShadowMat,
				foliageShadowMat,
			])
				material.dispose();
			speciesBuf.tex.dispose();
			atlas.dispose();
			barkTex.dispose();
			impostor.dispose();
		},
	};
}
export type TreeKit = ReturnType<typeof createTreeKit>;
