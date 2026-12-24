import {
	BufferAttribute,
	BufferGeometry,
	Float32BufferAttribute,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	type Scene,
	ShaderMaterial,
} from "three";
import { cardFragment, cardVertex } from "../../parts/trees/far-glsl";
import { modelOf } from "../../parts/trees/species";
import { smooth } from "../../parts/vector";
import type { Land } from "./land";
import { groundFragment, groundVertex } from "./land-shaders";
import { buildTile, far, near, type Ring } from "./terrain";
import { CARDS, SPARSE, trees } from "./trees";
import type { OpenWater, WaterNear, WaterPart } from "../../parts/waters/open";

/** The furthest a card stands; past it the woods are the ground's canopy. */
const CARD_FAR = 1300;

type Piece = { meshes: Mesh[]; near: WaterNear };

/**
 * The ground under and beyond the town: height tiles in two rings, the water over their dips, and
 * cards for the trees on the near ring. Tiles are made as the train comes to them, nearest first
 * and one a frame, and freed once passed.
 */
export function createGround(
	scene: Scene,
	initialLand: Land,
	uniforms: Record<string, { value: unknown }>,
	/** The mountains' own, for the ground alone (../../parts/mountains/three.ts). */
	rangeUniforms: Record<string, { value: unknown }>,
	waterMaterials: OpenWater["materials"],
	/** How many tree models there are. */
	models: number,
) {
	let land = initialLand;
	const groundMaterial = new ShaderMaterial({
		uniforms: { ...uniforms, ...rangeUniforms },
		vertexShader: groundVertex,
		fragmentShader: groundFragment,
	});
	const cardMaterial = new ShaderMaterial({
		uniforms,
		vertexShader: cardVertex,
		fragmentShader: cardFragment(),
		// Soft outlines and the gaps in the crowns cover part of a pixel, without sorting the cards.
		alphaToCoverage: true,
		depthWrite: true,
		defines: { MODELS: models },
	});
	const card = new BufferGeometry();
	card.setAttribute(
		"position",
		new Float32BufferAttribute(
			[-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0],
			3,
		),
	);
	card.setIndex([0, 1, 2, 0, 2, 3]);

	const rings: [string, Ring][] = [
		["near", near],
		["far", far],
	];
	const pieces = new Map<string, Piece & { ring: Ring; index: number }>();

	function make(ring: Ring, index: number): Piece {
		const tile = buildTile(land, ring, index);
		const meshes: Mesh[] = [];
		const nearest: WaterNear = {
			sea: Number.POSITIVE_INFINITY,
			river: Number.POSITIVE_INFINITY,
		};
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new BufferAttribute(tile.position, 3));
		geometry.setAttribute("normal", new BufferAttribute(tile.normal, 3));
		geometry.setAttribute("aLand", new BufferAttribute(tile.land, 4));
		geometry.setAttribute("aExtra", new BufferAttribute(tile.extra, 4));
		geometry.setAttribute("aRange", new BufferAttribute(tile.range, 3));
		geometry.setIndex(new BufferAttribute(tile.indices, 1));
		meshes.push(new Mesh(geometry, groundMaterial));
		if (tile.water) {
			const position = new BufferAttribute(tile.water.position, 3);
			const depth = new BufferAttribute(tile.water.depth, 1);
			const sea = new BufferAttribute(tile.water.sea, 1);
			for (const part of ["sea", "river"] as const satisfies WaterPart[]) {
				const { indices, near } = tile.water.parts[part];
				if (!indices.length) continue;
				const water = new BufferGeometry();
				water.setAttribute("position", position);
				water.setAttribute("aDepth", depth);
				water.setAttribute("aSea", sea);
				water.setIndex(new BufferAttribute(indices, 1));
				meshes.push(new Mesh(water, waterMaterials[part]));
				nearest[part] = near;
			}
		}
		if (ring === near) {
			const start = index * ring.length;
			const planted = trees(land, start, start + ring.length, CARDS, CARD_FAR);
			if (planted.length) {
				const at = new Float32Array(planted.length * 4);
				const kind = new Float32Array(planted.length * 4);
				planted.forEach((tree, i) => {
					const d = -tree.z;
					const model = modelOf(tree.species, tree.seed);
					// The ground between grid corners may lie a little lower than the true height: sink the
					// card's foot further the further off it stands.
					// On far hills it stands in the painted wood to its waist: a ridge shows crowns, not stems.
					const inWood =
						d < SPARSE ? 0 : 0.42 * tree.tall * smooth(4, 24, tree.y);
					at.set(
						[
							tree.x - start,
							tree.y - 0.3 - d * 0.004 - inWood,
							tree.z,
							tree.tall,
						],
						i * 4,
					);
					kind.set([model, tree.seed, tree.shade, tree.turn], i * 4);
				});
				const geometry = new InstancedBufferGeometry();
				geometry.setIndex(card.index!.clone());
				geometry.setAttribute(
					"position",
					card.getAttribute("position").clone(),
				);
				geometry.setAttribute("aAt", new InstancedBufferAttribute(at, 4));
				geometry.setAttribute("aKind", new InstancedBufferAttribute(kind, 4));
				geometry.instanceCount = planted.length;
				const cards = new Mesh(geometry, cardMaterial);
				// Before the ground, that need not be coloured where they hide it.
				cards.renderOrder = -0.5;
				meshes.push(cards);
			}
		}
		for (const mesh of meshes) {
			mesh.frustumCulled = false;
			scene.add(mesh);
		}
		return { meshes, near: nearest };
	}
	function drop(key: string) {
		const piece = pieces.get(key);
		if (!piece) return;
		for (const mesh of piece.meshes) {
			scene.remove(mesh);
			mesh.geometry.dispose();
		}
		pieces.delete(key);
	}

	return {
		/**
		 * At `distance` along the line, seeing `spread` metres either side for each metre back:
		 * keep the tiles in view, make the nearest missing one (all of them when `still`).
		 */
		update(distance: number, spread: number, still: boolean) {
			const wanted = new Set<string>();
			const missing: [number, Ring, number, string][] = [];
			for (const [name, ring] of rings) {
				const reach = -ring.to * spread + ring.length;
				const first = Math.floor((distance - reach) / ring.length);
				const last = Math.floor((distance + reach) / ring.length);
				for (let index = first; index <= last; index++) {
					const key = `${name}:${index}`;
					wanted.add(key);
					if (pieces.has(key)) continue;
					const middle = (index + 0.5) * ring.length;
					// Near tiles first, then far: the near ground is what the eye meets.
					const order = Math.abs(middle - distance) + (ring === far ? 1e7 : 0);
					missing.push([order, ring, index, key]);
				}
			}
			for (const key of pieces.keys()) if (!wanted.has(key)) drop(key);
			missing.sort((a, b) => a[0] - b[0]);
			for (const [, ring, index, key] of still ? missing : missing.slice(0, 1))
				pieces.set(key, { ...make(ring, index), ring, index });
			for (const piece of pieces.values())
				for (const mesh of piece.meshes)
					mesh.position.x = piece.index * piece.ring.length - distance;
		},
		/** How far from the line the nearest water of each part is, among the tiles in sight. */
		get waterNear(): WaterNear {
			const all = [...pieces.values()].map(({ near }) => near);
			return {
				sea: Math.min(Number.POSITIVE_INFINITY, ...all.map(({ sea }) => sea)),
				river: Math.min(
					Number.POSITIVE_INFINITY,
					...all.map(({ river }) => river),
				),
			};
		},
		/** How many tiles are kept, for tests. */
		get tiles() {
			return pieces.size;
		},
		/** Drops all ground tiles and switches to a new route's land. */
		restart(nextLand: Land) {
			for (const key of pieces.keys()) drop(key);
			land = nextLand;
		},
		dispose() {
			for (const key of pieces.keys()) drop(key);
			groundMaterial.dispose();
			cardMaterial.dispose();
			card.dispose();
		},
	};
}
