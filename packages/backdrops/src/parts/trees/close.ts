import {
	BufferAttribute,
	DoubleSide,
	DynamicDrawUsage,
	Frustum,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Matrix4,
	Mesh,
	type PerspectiveCamera,
	type Scene,
	ShaderMaterial,
	Sphere,
	Vector2,
	Vector3,
} from "three";
import { cardOf, seated, type SprayData } from "./cards";
import { close } from "./nearness";
import type { Foliaged } from "./seasons";
import { species } from "./species";
import type { FormName, SprigForm } from "./sprig-forms";
import { sprigFragment, sprigVertex } from "./sprig-shaders";
import type { GrownTree, TreeStock } from "./stock";

/** A tile's sprig in each of its forms. */
export type SprigForms = Record<FormName, SprigForm>;
type Sprigs = NonNullable<GrownTree["sprigs"]>;
const names = Object.keys(close.forms) as FormName[];
/** After so many pictures without it, about a minute's walk, a form leaves the graphics card until it is seen again. */
const KEPT = 60 * 24;
/** Shader and list need not agree to the last digit: a card this near a change is listed on both sides of it. */
const SLACK = 0.1;

/** What the card's shaders have to know: from where, and within what distance, solid sprigs stand for cards. */
export const closeUniforms = () => ({
	uCloseFrom: { value: new Vector3() },
	uCloseReach: { value: 0 },
	/** Up to where the two finer forms are seen. */
	uCloseForms: { value: new Vector2() },
});

const fract = (x: number) => x - Math.floor(x);
/** As in the shaders: numbers of a card's seed, or a tree's. */
const pickOf = (seed: number, times: number) =>
	fract(Math.fround(Math.fround(seed) * Math.fround(times)));
const own = (n: number) => {
	const p = fract(n * 0.1031);
	return fract(p * (p + 33.33));
};

/** The numbers of an instance's attributes, four each. */
const ATTRIBUTES = [
	"aTree",
	"aLook",
	"aFoot",
	"aAlong",
	"aRight",
	"aOut",
] as const;

/** Room for `most` of a form on the graphics card. */
function createDraw(form: SprigForm, material: ShaderMaterial, most: number) {
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute("position", new BufferAttribute(form.position, 3));
	geometry.setAttribute("normal", new BufferAttribute(form.normal, 4, true));
	geometry.setAttribute("aBit", new BufferAttribute(form.bit, 4, true));
	geometry.setIndex(new BufferAttribute(form.index, 1));
	const each = ATTRIBUTES.map((name) => {
		const attribute = new InstancedBufferAttribute(
			new Float32Array(most * 4),
			4,
		);
		attribute.setUsage(DynamicDrawUsage);
		geometry.setAttribute(name, attribute);
		return attribute;
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.visible = false;
	// After the solid bark, before the cards: they hide much of both.
	mesh.renderOrder = -3.8;
	return { mesh, geometry, each, count: 0, idle: Number.POSITIVE_INFINITY };
}
type Draw = ReturnType<typeof createDraw>;

/** A tree near enough for its sprigs to be drawn: PLANTED numbers, how far out, and where, its cards' branches are. */
type Near = {
	tree: readonly number[];
	model: number;
	wide: number;
	at: Float32Array;
};

/** Where the branches of `cards` are on a tree, as closeTo in the shaders has them. */
function branchesOf(tree: readonly number[], cards: readonly SprayData[]) {
	const [, x, y, z, size, turn, seed] = tree as [
		number,
		number,
		number,
		number,
		number,
		number,
		number,
	];
	const wide = 0.9 + 0.2 * own(seed + 1.13);
	const deep = 0.9 + 0.2 * own(seed + 2.71);
	const tiltX = (own(seed + 4.07) - 0.5) * 0.1;
	const tiltZ = (own(seed + 5.93) - 0.5) * 0.1;
	const c = Math.cos(turn);
	const s = Math.sin(turn);
	const at = new Float32Array(cards.length * 3);
	cards.forEach(({ at: [px, py, pz] }, i) => {
		const ax = px * wide + tiltX * py;
		const az = pz * deep + tiltZ * py;
		at[i * 3] = (ax * c - az * s) * size + x;
		at[i * 3 + 1] = py * size + y;
		at[i * 3 + 2] = (ax * s + az * c) * size + z;
	});
	return at;
}

/**
 * The solid sprigs round the eye (./nearness.ts: `close`), for the models whose cards are painted from
 * sprigs. Which cards are near and in view is worked out anew for every picture.
 */
export function createCloseSprigs(
	scene: Scene,
	uniforms: Record<string, { value: unknown }>,
	layers: TreeStock["layers"],
) {
	const reach = uniforms.uCloseReach as { value: number };
	const seenTo = uniforms.uCloseForms as { value: Vector2 };
	const from = uniforms.uCloseFrom as { value: Vector3 };
	const materials: ShaderMaterial[] = [];
	const materialOf = (flower: boolean, level: number) => {
		const material = new ShaderMaterial({
			uniforms,
			vertexShader: sprigVertex,
			fragmentShader: sprigFragment,
			side: DoubleSide,
			defines: { LEVEL: level, ...(flower && { FLOWER: "1" }) },
		});
		materials.push(material);
		return material;
	};
	const made = [false, true].map((flower) =>
		names.map((_, level) => materialOf(flower, level)),
	);
	const inFlower = (tile: number) =>
		layers.some(([, , first, many]) => tile >= first && tile < first + many);
	/** For each tile a draw for each form, the finest first. */
	const draws = new Map<number, Draw[]>();
	// One of each material is in the first picture, with nothing to see: it is made before the scene is shown,
	// and no shader has to be made ready as one walks up to the first tree, or to the first in flower.
	const trials = materials.map((material) => {
		const none: SprigForm = {
			position: new Float32Array(9),
			normal: new Int8Array(12),
			bit: new Uint8Array(12),
			index: Uint32Array.of(0, 1, 2),
		};
		const { mesh, geometry } = createDraw(none, material, 1);
		geometry.instanceCount = 1;
		scene.add(mesh);
		return mesh;
	});
	let tried = false;
	function endTrials() {
		for (const mesh of trials.splice(0)) {
			scene.remove(mesh);
			mesh.geometry.dispose();
		}
	}

	/** A model's cards: the tiles they show in flower and in leaf, and where their pictures stand. */
	function cardsOn({ cards }: GrownTree["model"], m: number) {
		const [leaf, leaves, flower, flowers] = layers[m]!;
		const { foliage } = species[m]!;
		const { long, wide, rise } = seated(foliage);
		return cards.map((s) => ({
			blooms: pickOf(s.seed, 7.13),
			leaf: leaf + Math.floor(pickOf(s.seed, 31.7) * leaves),
			flower: flower + Math.floor(pickOf(s.seed, 31.7) * flowers),
			later: close.spread * pickOf(s.seed, 53.3),
			side: long * s.size,
			/** All of the sprig is within this of its branch. */
			within: (long * rise + Math.hypot(long, wide) * 0.53) * s.size,
			...cardOf(s, foliage),
			spray: s,
		}));
	}
	/** Those of the models that have sprigs. */
	const kinds = new Map<
		number,
		{ model: GrownTree["model"]; cards: ReturnType<typeof cardsOn> }
	>();
	let year: readonly Foliaged[] = [];
	let near: Near[] = [];
	const frustum = new Frustum();
	const view = new Matrix4();
	const ball = new Sphere();
	type Found = {
		far: number;
		key: number;
		tree: Near;
		card: number;
		into: Draw[];
	};

	/** What the sprig for a card is drawn with now; none where the twig is bare. */
	function drawsFor(model: number, card: number) {
		const { bloom, bare } = year[model]!;
		const { blooms, flower, leaf } = kinds.get(model)!.cards[card]!;
		if (layers[model]![2] >= 0 && blooms < bloom) return draws.get(flower);
		return bare > 0.995 ? undefined : draws.get(leaf);
	}

	/** The cards within the sprigs' reach and in view, the first to be solid first. */
	function inReach() {
		const found: Found[] = [];
		for (const tree of near) {
			const [, footX, , footZ, size] = tree.tree as [
				number,
				number,
				number,
				number,
				number,
			];
			const off = Math.hypot(footX - from.value.x, footZ - from.value.z);
			if (off - tree.wide > close.reach) continue;
			const own = kinds.get(tree.model)!.cards;
			for (let i = 0; i < own.length; i++) {
				const card = own[i]!;
				const x = tree.at[i * 3]!;
				const y = tree.at[i * 3 + 1]!;
				const z = tree.at[i * 3 + 2]!;
				const far = Math.hypot(
					x - from.value.x,
					y - from.value.y,
					z - from.value.z,
				);
				const key = far + card.later;
				if (key >= close.reach) continue;
				const into = drawsFor(tree.model, i);
				if (!into) continue;
				ball.center.set(x, y, z);
				ball.radius = card.within * size;
				if (frustum.intersectsSphere(ball))
					found.push({ far, key, tree, card: i, into });
			}
		}
		return found.sort((a, b) => a.key - b.key);
	}

	function write(draw: Draw, { tree, card }: Found) {
		const at = draw.count++ * 4;
		const { spray, right, along, side } = kinds.get(tree.model)!.cards[card]!;
		const [model, x, y, z, size, turn, seed, shade] = tree.tree;
		const rows = [
			[x, y, z, size],
			[turn, seed, shade, model],
			[...spray.at, spray.seed],
			[...along, spray.light],
			[...right, spray.due],
			[...spray.out, side],
		] as number[][];
		rows.forEach((row, k) =>
			(draw.each[k]!.array as Float32Array).set(row, at),
		);
	}

	return {
		/** Has the sprigs of model `m` drawn from now on. */
		add(m: number, model: GrownTree["model"], sprigs: Sprigs) {
			for (const [tile, forms] of sprigs) {
				if (draws.has(tile)) continue;
				const each = names.map((name, level) =>
					createDraw(
						forms[name],
						made[inFlower(tile) ? 1 : 0]![level]!,
						close.forms[name].most,
					),
				);
				draws.set(tile, each);
				for (const { mesh } of each) scene.add(mesh);
			}
			kinds.set(m, { model, cards: cardsOn(model, m) });
		},
		/** Lists the trees that sprigs may be drawn on until the next listing, `margin` metres on at the most. */
		plant(trees: ArrayLike<number>, x: number, z: number, margin: number) {
			near = [];
			for (let k = 0; k < trees.length; k += 8) {
				const model = trees[k]!;
				const own = kinds.get(model)?.model;
				if (!own) continue;
				const tree = Array.from({ length: 8 }, (_, c) => trees[k + c]!);
				const wide = own.half * tree[4]! * 1.2;
				const far = Math.hypot(tree[1]! - x, tree[3]! - z);
				if (far - wide > close.reach + margin) continue;
				const at = branchesOf(tree, own.cards);
				near.push({ tree, model, wide, at });
			}
		},
		season(next: readonly Foliaged[]) {
			year = next;
		},
		/** Draws the sprigs round `camera`, or as if one stood at `eye`. */
		look(camera: PerspectiveCamera, eye: Vector3) {
			from.value.copy(eye);
			frustum.setFromProjectionMatrix(
				view.multiplyMatrices(
					camera.projectionMatrix,
					camera.matrixWorldInverse,
				),
			);
			for (const each of draws.values())
				for (const draw of each) draw.count = 0;
			const found = inReach();
			// Where there are too many the reach is less, so that a card and its sprig agree which is seen.
			const { fine, plain, coarse } = close.forms;
			reach.value = Math.min(
				close.reach,
				found[coarse.most]?.key ?? close.reach,
			);
			const nearest = found.map(({ far }) => far).sort((a, b) => a - b);
			const within = ({ to, most }: { to: number; most: number }) =>
				Math.min(to, (nearest[most] ?? 1e6) - SLACK);
			seenTo.value.set(within(fine), within(plain));
			const ends = [...seenTo.value.toArray(), 1e6];
			for (const card of found) {
				if (card.key >= reach.value) break;
				card.into.forEach((draw, level) => {
					const from = level ? ends[level - 1]! - close.swap : 0;
					if (card.far > from - SLACK && card.far < ends[level]! + SLACK)
						write(draw, card);
				});
			}
			if (tried) endTrials();
			tried = true;
			for (const mesh of trials) mesh.visible = true;
			for (const each of draws.values())
				for (const draw of each) {
					const { mesh, geometry, each: attributes, count } = draw;
					mesh.visible = count > 0;
					geometry.instanceCount = count;
					draw.idle = count ? 0 : draw.idle + 1;
					// (Its numbers stay here, and are sent there again with the next picture it is in.)
					if (draw.idle === KEPT) geometry.dispose();
					if (!count) continue;
					for (const attribute of attributes) {
						attribute.clearUpdateRanges();
						attribute.addUpdateRange(0, count * 4);
						attribute.needsUpdate = true;
					}
				}
		},
		dispose() {
			endTrials();
			for (const each of draws.values())
				for (const { mesh, geometry } of each) {
					scene.remove(mesh);
					geometry.dispose();
				}
			for (const material of materials) material.dispose();
		},
	};
}
