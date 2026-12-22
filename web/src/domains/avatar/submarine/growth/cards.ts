import { BufferGeometry, Float32BufferAttribute } from "three";
import { random } from "../noise";
import type { Rgb } from "../optics/kinds";
import { tuftForms, type TuftForm } from "./kinds";
import { Brush, HEIGHT, pictures, WIDTH } from "./pictures";

/**
 * The two colours a form's plants come in (`Tuft.tint` picks one). A kelp far off has the colours
 * of a near one, so that none changes as it passes from one to the other.
 */
export const tuftColours: Record<TuftForm, readonly [Rgb, Rgb]> = {
	blades: [
		[0.25, 0.38, 0.24],
		[0.48, 0.42, 0.22],
	],
	turf: [
		[0.34, 0.38, 0.22],
		[0.5, 0.32, 0.28],
	],
	ribbon: [
		[0.45, 0.37, 0.17],
		[0.46, 0.25, 0.2],
	],
	whips: [
		[0.66, 0.4, 0.4],
		[0.72, 0.58, 0.34],
	],
	pen: [
		[0.8, 0.54, 0.38],
		[0.68, 0.67, 0.64],
	],
	brittle: [
		[0.62, 0.42, 0.3],
		[0.66, 0.62, 0.54],
	],
	kelp: [
		[0.52, 0.4, 0.16],
		[0.32, 0.24, 0.12],
	],
	kelpFar: [
		[0.52, 0.4, 0.16],
		[0.32, 0.24, 0.12],
	],
};

/**
 * The pictures on the cards, one layer each: colour, and how much of it is there. Their RGB holds
 * only light and dark (a dark foot, ribs, edges) and the paler marks within a leaf, all near white
 * and near grey; the ground colour is the picture's RGB times `tuftColours[form][tint]`.
 */
export type PictureStock = {
	data: Uint8Array;
	width: 128;
	height: 256;
	layers: number;
	/** The layers a form's looks take. */
	layerOf: Record<TuftForm, readonly number[]>;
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
 * as large on a tall plant as on a short one). A card lying flat (brittle stars) is the same: its
 * corners go out different ways. No normal is stored; the face's own serves.
 */

/** The forms whose aCard.x and aCard.y are metres, not shares of the tuft's size. */
export const cardsInMetres: ReadonlySet<TuftForm> = new Set<TuftForm>([
	"kelp",
	"kelpFar",
]);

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

	/** A round stalk `radius` thick, of `joints` lengths, painted from the picture's left edge. */
	stalk(joints: number, radius: number) {
		let below: number[] | undefined;
		for (let i = 0; i <= joints; i++) {
			const t = i / joints;
			const here = [0, 1, 2, 3].map((side) =>
				this.corner(
					side % 2 ? 0.055 : 0.02,
					t,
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
	 * A card of leaves hung on the stalk at `spine`, reaching `reach` metres out the way `angle`
	 * and `tall` metres up, its outer end risen or sunk by `tilt` metres; arched, when in two
	 * pieces.
	 */
	leaves(
		spine: number,
		angle: number,
		reach: number,
		tall: number,
		tilt: number,
		pieces: number,
	) {
		let below: [number, number] | undefined;
		for (let i = 0; i <= pieces; i++) {
			const u = i / pieces;
			const lift = (pieces > 1 ? 0.2 * Math.sin(u * Math.PI) : 0) + tilt * u;
			const here: [number, number] = [
				this.corner(u, 0, spine, u * reach, lift - 0.12, angle, 0.9),
				this.corner(u, 1, spine, u * reach, lift - 0.12 + tall, angle, 0.9),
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

/** A kelp: its stalk, and at each of `nodes` three cards of leaves turned apart. */
function kelpCards(
	cards: Cards,
	joints: number,
	nodes: number,
	reach: number,
	tall: number,
	pieces: number,
) {
	cards.stalk(joints, 0.05);
	const next = random(5750);
	for (let j = 0; j < nodes; j++)
		for (let k = 0; k < 3; k++)
			cards.leaves(
				(j + k / 3 + 0.5 * next()) / (nodes + 0.3),
				// Each node turned on from the last, so no side of the plant is bare.
				j * 2.4 + (k / 3) * Math.PI * 2 + (next() - 0.5),
				reach * (0.65 + 0.55 * next()),
				tall * (0.8 + 0.45 * next()),
				// Most hang, a few lift on their floats.
				0.3 - 0.75 * next(),
				pieces,
			);
}

/** How each form's cards are set. The pictures are painted for these breadths (./pictures.ts). */
const shapes: Record<TuftForm, (cards: Cards) => void> = {
	blades: (c) => c.crossed(3, 0.75, 2, 0.5),
	turf: (c) => c.crossed(3, 1.6, 2, 0.3),
	ribbon: (c) => c.crossed(2, 0.55, 4, 0.8),
	whips: (c) => c.crossed(3, 0.65, 2, 0.15),
	pen: (c) => c.crossed(2, 0.45, 2, 0.4),
	brittle: (c) => {
		const corner = (u: number, v: number) =>
			c.corner(u, v, 0, Math.SQRT1_2, 0, Math.atan2(v - 0.5, u - 0.5), 0);
		c.quad(corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1));
	},
	kelp: (c) => kelpCards(c, 12, 12, 0.85, 1.1, 2),
	kelpFar: (c) => kelpCards(c, 6, 8, 1.05, 1.7, 1),
};

/** The crossed cards of one tuft, with `position` and `aCard` as above. */
export function tuftGeometry(form: TuftForm): BufferGeometry {
	const cards = new Cards();
	shapes[form](cards);
	return cards.geometry();
}

/** The longest the painting goes on before it lets the page breathe, in milliseconds. */
const SPELL = 3;

/** Draws the pictures, stopping now and then so that the page never waits long. */
export function* drawPictures(): Generator<void, PictureStock> {
	const kinds = Object.entries(pictures);
	const layers = kinds.reduce((sum, [, looks]) => sum + looks.length, 0);
	const data = new Uint8Array(WIDTH * HEIGHT * 4 * layers);
	const brush = new Brush();
	const layerOf = {} as Record<TuftForm, number[]>;
	let layer = 0;
	let since = performance.now();
	for (const [name, looks] of kinds) {
		layerOf[name as TuftForm] = [];
		for (const look of looks) {
			const { card, strokes } = look();
			for (const stroke of strokes) {
				brush.paint(data, layer, card, stroke);
				if (performance.now() - since < SPELL) continue;
				yield;
				since = performance.now();
			}
			layerOf[name as TuftForm].push(layer++);
		}
	}
	// A kelp far off wears the pictures of a near one.
	layerOf.kelpFar = layerOf.kelp;
	for (const form of tuftForms)
		if (!layerOf[form]) throw new Error(`no picture for ${form}`);
	return { data, width: WIDTH, height: HEIGHT, layers, layerOf };
}
