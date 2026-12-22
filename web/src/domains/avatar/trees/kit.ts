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
	RGBAFormat,
	type Scene,
	ShaderMaterial,
	Vector2,
	type WebGLRenderer,
} from "three";
import { barkLayerOf, barkTexture } from "./bark";
import { createImpostorBaker } from "./impostor";
import type { Surface } from "./mesh";
import { foliageAt } from "./seasons";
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
import { sprayTexture } from "./sprays";
import type { TreeStock } from "./stock";

type Uniforms = Record<string, { value: unknown }>;

const FULL = 30;
const CLOSE = 12;
const sizes = ["close", "full", "light"] as const;
const THIN = [9, 21] as const;
/** Numbers for each near tree given to TreeKit.plant. */
export const PLANTED = 8;

function makeStaticGeo(surf: Surface) {
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new BufferAttribute(surf.position, 3));
	geometry.setAttribute("normal", new BufferAttribute(surf.normal, 3));
	geometry.setAttribute("uv", new BufferAttribute(surf.uv, 2));
	geometry.setAttribute("aPart", new BufferAttribute(surf.part, 4));
	geometry.setAttribute("aStem", new BufferAttribute(surf.stem, 4));
	geometry.setIndex(new BufferAttribute(surf.index, 1));
	return geometry;
}

function makeSurfaceGeo(surf: Surface) {
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute("position", new BufferAttribute(surf.position, 3));
	geometry.setAttribute("normal", new BufferAttribute(surf.normal, 3));
	geometry.setAttribute("uv", new BufferAttribute(surf.uv, 2));
	geometry.setAttribute("aPart", new BufferAttribute(surf.part, 4));
	geometry.setAttribute("aStem", new BufferAttribute(surf.stem, 4));
	geometry.setIndex(new BufferAttribute(surf.index, 1));
	return geometry;
}

type Slot = {
	geometry: InstancedBufferGeometry;
	tree: InstancedBufferAttribute;
	look: InstancedBufferAttribute;
	capacity: number;
	surf: Surface;
	dispose: () => void;
};

function createSlot(surf: Surface, capacity: number): Slot {
	const geometry = makeSurfaceGeo(surf);
	const tree = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
	const look = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
	tree.setUsage(DynamicDrawUsage);
	look.setUsage(DynamicDrawUsage);
	geometry.setAttribute("aTree", tree);
	geometry.setAttribute("aLook", look);
	geometry.instanceCount = 0;
	return {
		geometry,
		tree,
		look,
		capacity,
		surf,
		dispose: () => geometry.dispose(),
	};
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
	species.forEach(({ look }, m) => {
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
		setRow(m, 10, bark.plates, bark.bands, 0, 0);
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
	return { data, tex, setRow };
}

function createMaterials(uniforms: Uniforms) {
	return {
		barkMat: new ShaderMaterial({
			uniforms,
			vertexShader: barkVertex,
			fragmentShader: barkFragment,
			side: FrontSide,
		}),
		foliageFullMat: new ShaderMaterial({
			uniforms,
			vertexShader: foliageVertex,
			fragmentShader: foliageFragment,
			side: DoubleSide,
			alphaToCoverage: true,
			defines: { FULL: "1" },
		}),
		foliageLightMat: new ShaderMaterial({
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
 * Shared-material instanced tree renderer:
 * - Split opaque FrontSide bark (drawn first for Early-Z) and alpha-to-coverage foliage.
 * - Foliage and foliage shadows skip completely when deciduous trees are bare.
 * - Shadow casters always use the lightweight LOD regardless of camera distance.
 * - 4-view normal-baked MRT impostors relit dynamically in real time (zero sun-driven rebakes).
 */
export function createTreeKit(
	scene: Scene,
	renderer: WebGLRenderer,
	uniforms: Uniforms,
	{ models, sprays, bark, layers }: TreeStock,
) {
	const sprayTex = sprayTexture(sprays);
	const barkTex = barkTexture(bark);
	const speciesBuf = buildSpeciesData(layers);
	uniforms.uSprays = { value: sprayTex };
	uniforms.uBarkTex = { value: barkTex };
	uniforms.uSpeciesData = { value: speciesBuf.tex };
	uniforms.uThin = { value: new Vector2(...THIN) };

	// Only 5 shared scene materials across all 15 models and 3 LODs.
	const {
		barkMat,
		foliageFullMat,
		foliageLightMat,
		barkShadowMat,
		foliageShadowMat,
	} = createMaterials(uniforms);

	type ModelBundle = {
		barkSlots: Slot[];
		foliageSlots: Slot[];
		barkMeshes: Mesh[];
		foliageMeshes: Mesh[];
		barkShadowSlot: Slot;
		foliageShadowSlot: Slot;
		barkCaster: Mesh;
		foliageCaster: Mesh;
	};

	const bundles: ModelBundle[] = models.map((model) => {
		const barkSlots = sizes.map((s) => createSlot(model[s].bark, 16));
		const foliageSlots = sizes.map((s) => createSlot(model[s].foliage, 16));
		const barkMeshes = barkSlots.map((slot) => {
			const m = new Mesh(slot.geometry, barkMat);
			m.frustumCulled = false;
			m.visible = false;
			// Render all opaque bark before alpha-tested foliage for maximum Early-Z rejection.
			m.renderOrder = -4;
			scene.add(m);
			return m;
		});
		const foliageMeshes = foliageSlots.map((slot, place) => {
			const m = new Mesh(
				slot.geometry,
				place === 2 ? foliageLightMat : foliageFullMat,
			);
			m.frustumCulled = false;
			m.visible = false;
			m.renderOrder = -3 + place;
			scene.add(m);
			return m;
		});
		const barkShadowSlot = createSlot(model.light.bark, 32);
		const foliageShadowSlot = createSlot(model.light.foliage, 32);
		const barkCaster = new Mesh(barkShadowSlot.geometry, barkShadowMat);
		const foliageCaster = new Mesh(
			foliageShadowSlot.geometry,
			foliageShadowMat,
		);
		barkCaster.frustumCulled = false;
		foliageCaster.frustumCulled = false;
		barkCaster.visible = false;
		foliageCaster.visible = false;
		return {
			barkSlots,
			foliageSlots,
			barkMeshes,
			foliageMeshes,
			barkShadowSlot,
			foliageShadowSlot,
			barkCaster,
			foliageCaster,
		};
	});

	const noCaster = new Mesh();
	noCaster.visible = false;
	const draws: { mesh: Mesh; caster: Mesh }[] = [];
	for (const b of bundles) {
		for (let s = 0; s < sizes.length; s++) {
			draws.push({
				mesh: b.barkMeshes[s]!,
				caster: s === 2 ? b.barkCaster : noCaster,
			});
			draws.push({
				mesh: b.foliageMeshes[s]!,
				caster: s === 2 ? b.foliageCaster : noCaster,
			});
		}
	}

	const bakeBarkGeos = models.map((m) => makeStaticGeo(m.full.bark));
	const bakeFoliageGeos = models.map((m) => makeStaticGeo(m.full.foliage));
	const impostor = createImpostorBaker(
		renderer,
		models,
		bakeBarkGeos,
		bakeFoliageGeos,
		speciesBuf.tex,
		sprayTex,
		barkTex,
	);
	uniforms.uSheet = { value: impostor.albedoTex };
	uniforms.uSheetNormal = { value: impostor.normalTex };
	uniforms.uFrames = { value: impostor.frames };

	const hasFoliage = models.map(() => true);
	let seasonKey = "";

	function applyFoliageVisibility() {
		bundles.forEach((b, m) => {
			const alive = hasFoliage[m]!;
			for (let s = 0; s < sizes.length; s++) {
				b.foliageMeshes[s]!.visible =
					alive && b.foliageSlots[s]!.geometry.instanceCount > 0;
			}
			b.foliageCaster.visible =
				alive && b.foliageShadowSlot.geometry.instanceCount > 0;
		});
	}

	function uploadSlot(slot: Slot, count: number) {
		slot.geometry.instanceCount = count;
		if (count > 0) {
			slot.tree.clearUpdateRanges();
			slot.tree.addUpdateRange(0, count * 4);
			slot.tree.needsUpdate = true;
			slot.look.clearUpdateRanges();
			slot.look.addUpdateRange(0, count * 4);
			slot.look.needsUpdate = true;
		}
	}

	function ensureCapacity(slot: Slot, needed: number, owner: Mesh) {
		if (needed <= slot.capacity) return slot;
		const next = createSlot(slot.surf, Math.ceil(needed * 1.5));
		owner.geometry = next.geometry;
		slot.dispose();
		return next;
	}

	function plant(
		trees: ArrayLike<number>,
		x: number,
		z: number,
		ahead = 0,
		drawn = trees.length,
	) {
		const row: { from: number; far: number; model: number; size: number }[] =
			[];
		for (let from = 0; from < trees.length; from += PLANTED) {
			const along = trees[from + 1]! - x;
			const far = Math.hypot(
				along - Math.min(ahead, Math.max(0, along)),
				trees[from + 3]! - z,
			);
			const size = far < CLOSE ? 0 : far < FULL ? 1 : 2;
			row.push({ from, far, model: trees[from]!, size });
		}
		const casts = (from: number) => Number(from >= drawn);
		row.sort((a, b) => casts(a.from) - casts(b.from) || a.far - b.far);

		const visCounts = bundles.map(() => [0, 0, 0]);
		const shdCounts = bundles.map(() => 0);
		for (const item of row) {
			shdCounts[item.model]!++;
			if (item.from < drawn) visCounts[item.model]![item.size]!++;
		}
		bundles.forEach((b, m) => {
			for (let s = 0; s < sizes.length; s++) {
				const need = visCounts[m]![s]!;
				b.barkSlots[s] = ensureCapacity(
					b.barkSlots[s]!,
					need,
					b.barkMeshes[s]!,
				);
				b.foliageSlots[s] = ensureCapacity(
					b.foliageSlots[s]!,
					need,
					b.foliageMeshes[s]!,
				);
			}
			const needS = shdCounts[m]!;
			b.barkShadowSlot = ensureCapacity(b.barkShadowSlot, needS, b.barkCaster);
			b.foliageShadowSlot = ensureCapacity(
				b.foliageShadowSlot,
				needS,
				b.foliageCaster,
			);
		});

		const visCursor = bundles.map(() => [0, 0, 0]);
		const shdCursor = bundles.map(() => 0);
		const writeTo = (slot: Slot, idx: number, from: number, model: number) => {
			const k = idx * 4;
			for (let c = 0; c < 4; c++) slot.tree.array[k + c] = trees[from + 1 + c]!;
			slot.look.array[k] = trees[from + 5]!;
			slot.look.array[k + 1] = trees[from + 6]!;
			slot.look.array[k + 2] = trees[from + 7]!;
			slot.look.array[k + 3] = model;
		};
		for (const { from, model, size } of row) {
			const b = bundles[model]!;
			const sc = shdCursor[model]!++;
			writeTo(b.barkShadowSlot, sc, from, model);
			writeTo(b.foliageShadowSlot, sc, from, model);
			if (from < drawn) {
				const vc = visCursor[model]![size]!++;
				writeTo(b.barkSlots[size]!, vc, from, model);
				writeTo(b.foliageSlots[size]!, vc, from, model);
			}
		}

		bundles.forEach((b, m) => {
			for (let s = 0; s < sizes.length; s++) {
				const c = visCursor[m]![s]!;
				uploadSlot(b.barkSlots[s]!, c);
				uploadSlot(b.foliageSlots[s]!, c);
				b.barkMeshes[s]!.visible = c > 0;
			}
			const sc = shdCursor[m]!;
			uploadSlot(b.barkShadowSlot, sc);
			uploadSlot(b.foliageShadowSlot, sc);
			b.barkCaster.visible = sc > 0;
		});
		applyFoliageVisibility();
	}

	function season(timeOfYear: number) {
		const parts: number[] = [];
		species.forEach(({ year }, m) => {
			const { bare, turned, fresh, bloom } = foliageAt(year, timeOfYear);
			speciesBuf.setRow(m, 0, bare, turned, fresh, bloom);
			hasFoliage[m] = bare < 0.99 || bloom > 0.001;
			parts.push(
				Math.round(bare * 20),
				Math.round(turned * 20),
				Math.round(fresh * 20),
				Math.round(bloom * 20),
			);
		});
		speciesBuf.tex.needsUpdate = true;
		seasonKey = parts.join();
		applyFoliageVisibility();
	}

	/** Re-bakes the 4-view impostor sheet only when season phase changes (ignores sun motion). */
	function paint(_signature: string, _clock: number, _still: boolean) {
		impostor.bake(seasonKey, hasFoliage);
	}

	return {
		count: models.length,
		heightOf: (model: number) => models[model]!.height,
		draws: draws as readonly { mesh: Mesh; caster: Mesh }[],
		plant,
		season,
		paint,
		dispose() {
			for (const b of bundles) {
				for (const m of b.barkMeshes) scene.remove(m);
				for (const m of b.foliageMeshes) scene.remove(m);
				for (const s of b.barkSlots) s.dispose();
				for (const s of b.foliageSlots) s.dispose();
				b.barkShadowSlot.dispose();
				b.foliageShadowSlot.dispose();
			}
			for (const g of bakeBarkGeos) g.dispose();
			for (const g of bakeFoliageGeos) g.dispose();
			barkMat.dispose();
			foliageFullMat.dispose();
			foliageLightMat.dispose();
			barkShadowMat.dispose();
			foliageShadowMat.dispose();
			speciesBuf.tex.dispose();
			sprayTex.dispose();
			barkTex.dispose();
			impostor.dispose();
		},
	};
}
export type TreeKit = ReturnType<typeof createTreeKit>;
