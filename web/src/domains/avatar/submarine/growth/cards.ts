import { BufferGeometry, Float32BufferAttribute } from "three";
import { random } from "../noise";
import type { Rgb } from "../optics/kinds";
import type { TuftForm } from "./kinds";
import { breadthOf } from "./pictures";

const kelp: readonly [Rgb, Rgb] = [
	[0.8, 0.79, 0.6],
	[0.56, 0.54, 0.48],
];
/**
 * What a form's picture is multiplied by: two shades of each (`Tuft.tint` picks one). A kelp far
 * off has those of a near one, so that none changes as it passes from one to the other.
 */
export const tuftColours: Record<TuftForm, readonly [Rgb, Rgb]> = {
	blades: [
		[0.7, 0.8, 0.64],
		[1.12, 0.84, 0.62],
	],
	turf: [
		[0.9, 1, 0.84],
		[1.15, 0.86, 0.94],
	],
	ribbon: [
		[0.84, 0.84, 0.76],
		[0.76, 0.58, 0.72],
	],
	whips: [
		[0.94, 0.82, 0.88],
		[1, 1.08, 0.78],
	],
	pen: [
		[0.86, 0.78, 0.7],
		[0.76, 0.9, 1],
	],
	kelp,
	kelpFar: kelp,
};

/*
 * What each corner of a tuft's cards holds, for the shader that draws them (../shaders/tufts.ts):
 *
 * - position.x: u, across the picture, 0 to 1;
 * - position.y: how far up the plant's spine the corner hangs, 0 to 1 of the tuft's height
 *   (swaying goes by this);
 * - position.z: v, up the picture, 0 (the picture's first row, its foot) to 1;
 * - aCard.x: how far out from the spine, along the level way `aCard.z + yaw`, that is
 *   (cos, 0, sin) of that angle;
 * - aCard.y: how far up from the spine point;
 * - aCard.z: that way's angle in radians, before the tuft's own yaw is added;
 * - aCard.w: how much of the light behind comes through, 0 to 1.
 *
 * So a corner stands at foot + (0, position.y * size + aCard.y * k, 0)
 * + aCard.x * k * (cos(aCard.z + yaw), 0, sin(aCard.z + yaw)), where k is the tuft's size, but 1
 * for the forms in `cardsInMetres`, whose aCard.x and aCard.y are true metres (a kelp's leaves are
 * as large on a tall plant as on a short one). No normal is stored; the face's own serves.
 */

/** The forms whose aCard.x and aCard.y are metres, not shares of the tuft's size. */
export const cardsInMetres: ReadonlySet<TuftForm> = new Set<TuftForm>([
	"kelp",
	"kelpFar",
]);

/** Of the kelp's picture: how far across its stem is, and how far up its lowest leaves begin. */
const STEM = 0.495;
const BARE = 0.08;

/** The corners and triangles of one tuft as they are being made. */
class Cards {
	private readonly position: number[] = [];
	private readonly card: number[] = [];
	private readonly index: number[] = [];

	/** A corner: the picture's (u, v), its place up the spine, and its reach from there. */
	corner(
		u: number,
		v: number,
		spine: number,
		out: number,
		up: number,
		angle: number,
		through: number,
	) {
		this.position.push(u, spine, v);
		this.card.push(out, up, angle, through);
		return this.position.length / 3 - 1;
	}

	quad(a: number, b: number, c: number, d: number) {
		this.index.push(a, b, c, b, d, c);
	}

	/**
	 * `count` upright cards crossed on the spine, `wide` across (in the tuft's size), each in
	 * `rows` pieces from foot to top so that it can bend.
	 */
	crossed(count: number, wide: number, rows: number, through: number) {
		for (let c = 0; c < count; c++) {
			const angle = 0.35 + (c / count) * Math.PI;
			let below: [number, number] | undefined;
			for (let i = 0; i <= rows; i++) {
				const v = i / rows;
				const here: [number, number] = [
					this.corner(0, v, v, -wide / 2, 0, angle, through),
					this.corner(1, v, v, wide / 2, 0, angle, through),
				];
				if (below) this.quad(below[0], below[1], here[0], here[1]);
				below = here;
			}
		}
	}

	/** A round stalk `radius` thick, of `joints` lengths, wearing the stem of the kelp's picture. */
	stalk(joints: number, radius: number) {
		let below: number[] | undefined;
		for (let i = 0; i <= joints; i++) {
			const t = i / joints;
			const here = [0, 1, 2, 3].map((side) =>
				this.corner(
					STEM + (side % 2 ? 0.012 : -0.012),
					BARE,
					t,
					radius * (1 - 0.5 * t),
					0,
					(side * Math.PI) / 2,
					0,
				),
			);
			if (below)
				for (let k = 0; k < 4; k++)
					this.quad(
						below[k]!,
						below[(k + 1) % 4]!,
						here[k]!,
						here[(k + 1) % 4]!,
					);
			below = here;
		}
	}

	/**
	 * A length of the plant, as its picture shows it: `tall` metres of the stalk from `spine` up,
	 * with the leaves on both sides of it the way `angle` and back, their ends risen or sunk by
	 * `tilt` metres.
	 */
	leaves(spine: number, angle: number, tall: number, tilt: number) {
		const wide = tall * breadthOf("kelp");
		let below: [number, number] | undefined;
		// (Its lowest part is bare stem.)
		for (const u of [0, STEM, 1]) {
			const out = (u - STEM) * wide;
			const lift = u === STEM ? 0 : tilt;
			const here: [number, number] = [
				this.corner(u, BARE, spine, out, lift, angle, 0.9),
				this.corner(u, 1, spine, out, lift + tall * (1 - BARE), angle, 0.9),
			];
			if (below) this.quad(below[0], here[0], below[1], here[1]);
			below = here;
		}
	}

	geometry() {
		const geometry = new BufferGeometry();
		geometry.setAttribute(
			"position",
			new Float32BufferAttribute(this.position, 3),
		);
		geometry.setAttribute("aCard", new Float32BufferAttribute(this.card, 4));
		geometry.setIndex(this.index);
		return geometry;
	}
}

/** A kelp: its stalk, and up it `many` lengths of leaves about `tall` metres each, every one turned on from the last. */
function kelpCards(cards: Cards, joints: number, many: number, tall: number) {
	cards.stalk(joints, 0.028);
	const next = random(5750);
	for (let k = 0; k < many; k++)
		cards.leaves(
			(k + 0.5 * next()) / (many + 0.6),
			k * 2.4 + (next() - 0.5),
			tall * (0.8 + 0.45 * next()),
			// Most hang, a few lift on their floats.
			0.25 - 0.7 * next(),
		);
}

/** How each form's cards are set, as broad as the pictures were painted. */
const shapes: Record<TuftForm, (cards: Cards) => void> = {
	blades: (c) => c.crossed(3, breadthOf("blades"), 2, 0.5),
	// (Drawn in: its foot as painted would stand off a rock's round face.)
	turf: (c) => c.crossed(3, breadthOf("turf") * 0.55, 1, 0.3),
	ribbon: (c) => c.crossed(2, breadthOf("ribbon"), 4, 0.8),
	whips: (c) => c.crossed(3, breadthOf("whips"), 2, 0.15),
	pen: (c) => c.crossed(2, breadthOf("pen"), 2, 0.4),
	kelp: (c) => kelpCards(c, 12, 22, 2.2),
	kelpFar: (c) => kelpCards(c, 6, 11, 3.1),
};

/** The crossed cards of one tuft, with `position` and `aCard` as above. */
export function tuftGeometry(form: TuftForm): BufferGeometry {
	const cards = new Cards();
	shapes[form](cards);
	return cards.geometry();
}
