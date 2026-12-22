import {
	ClampToEdgeWrapping,
	DataArrayTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	NoColorSpace,
	RGBAFormat,
	UnsignedByteType,
} from "three";
import { createRandom } from "../backdrop-gl";

/**
 * A leafy twig as a picture: how the twig branches, what its leaves are and how they sit on it.
 * Lengths in metres, angles in degrees, shares of the spray's length. The twig grows up from the
 * middle of the picture's lower edge.
 */
export type SprayPicture = {
	twig: {
		sides: number;
		angle: number;
		reach: number;
		bend: number;
		/** Finer twigs on each side one. */
		fine?: number;
	};
	leaf: {
		shape: "ovate" | "palm" | "fan" | "blade" | "needle" | "blossom";
		long: number;
		/** Width as a share of the length. */
		wide: number;
	};
	/** How leaves sit on the twig, and how far apart. */
	seat: {
		how:
			| "alternate"
			| "opposite"
			| "pinnate"
			| "brush"
			| "tuft"
			| "rosette"
			| "spur"
			| "hand"
			| "umbel";
		gap: number;
		angle: number;
	};
};

/** A picture's side, in picture elements: each about 2 mm of the spray. */
export const SIDE = 448;
/** Pictures of each kind, from different numbers. */
export const VARIANTS = 2;

type Twig = {
	x: number;
	y: number;
	turn: number;
	long: number;
	bend: number;
	thick: number;
	/** 0 the main one, 1 on its sides, 2 on theirs. */
	rank: number;
};

/** A twig's place and direction at share `t` of its length. */
function along(twig: Twig, t: number) {
	const steps = 6;
	let { x, y, turn } = twig;
	const step = (twig.long * t) / steps;
	for (let i = 0; i < steps; i++) {
		x += Math.cos(turn) * step;
		y += Math.sin(turn) * step;
		turn += (twig.bend * t) / steps;
	}
	return { x, y, turn };
}

const radians = Math.PI / 180;

function twigsOf(picture: SprayPicture, long: number, random: () => number) {
	const { twig, seat } = picture;
	const wavy = () => (random() - 0.5) * 2;
	const main: Twig = {
		x: 0,
		y: 0,
		turn: Math.PI / 2 + wavy() * 0.06,
		long: long * 0.8,
		bend: wavy() * 0.3,
		thick: 0.0085,
		rank: 0,
	};
	const twigs = [main];
	const pairs = seat.how === "opposite" || seat.how === "pinnate";
	for (let i = 0; i < twig.sides; i++) {
		const t = 0.12 + (0.8 * (i + 0.3 * random())) / twig.sides;
		for (const hand of pairs ? [-1, 1] : [i % 2 ? 1 : -1]) {
			const from = along(main, t);
			const turn =
				from.turn + hand * twig.angle * radians * (0.85 + 0.3 * random());
			// Widest a third of the way up, like the spray as a whole.
			const share =
				0.45 + 0.75 * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.22));
			const branch: Twig = {
				...from,
				turn,
				long: long * twig.reach * share * (0.68 + 0.5 * random()),
				bend: -hand * twig.bend * 3 + wavy() * 0.25,
				thick: 0.0052,
				rank: 1,
			};
			twigs.push(branch);
			if (seat.how === "brush" || seat.how === "pinnate") {
				// Conifers' sprays branch again all along.
				const count = seat.how === "pinnate" ? 5 : 3;
				for (let k = 0; k < count; k++) {
					const u = 0.22 + (0.62 * (k + 0.4 * random())) / count;
					const at = along(branch, u);
					const side = k % 2 ? 1 : -1;
					twigs.push({
						...at,
						turn: at.turn + side * twig.angle * radians * 0.9,
						long: branch.long * (0.52 - 0.3 * u),
						bend: -side * twig.bend * 2,
						thick: 0.0035,
						rank: 2,
					});
				}
				continue;
			}
			for (let k = 0; k < (twig.fine ?? 3); k++) {
				const at = along(branch, 0.3 + 0.24 * k + 0.12 * random());
				const side = k % 2 ? 1 : -1;
				twigs.push({
					...at,
					turn: at.turn + side * (34 + 24 * random()) * radians,
					long: branch.long * (0.42 - 0.08 * k) * (0.8 + 0.4 * random()),
					bend: wavy() * 0.5,
					thick: 0.0036,
					rank: 2,
				});
			}
		}
	}
	return twigs;
}

/** A leaf's outline, from its foot at 0 to its tip at 1 along x; `half`: only the side below the midrib. */
function outline(
	shape: SprayPicture["leaf"]["shape"],
	wide: number,
	half: boolean,
) {
	const path = new Path2D();
	const w = wide / 2;
	if (shape === "palm") {
		// Seven pointed lobes round the end of the stalk.
		const lobes = [-2.15, -1.35, -0.66, 0, 0.66, 1.35, 2.15];
		const reach = [0.36, 0.6, 0.86, 1, 0.86, 0.6, 0.36];
		path.moveTo(0.02, 0);
		lobes.forEach((turn, i) => {
			if (half && turn > 0) return;
			const long = reach[i]! * 0.72;
			const x = 0.28;
			for (const [off, share] of [
				[-0.3, 0.34],
				[-0.13, 0.66],
				[0, 1],
				[0.13, 0.66],
				[0.3, 0.34],
			] as const)
				path.lineTo(
					x + Math.cos(turn + off) * long * share,
					Math.sin(turn + off) * long * share,
				);
		});
	} else if (shape === "fan") {
		// A fan on a thin stalk, notched in the middle.
		path.moveTo(0, 0.012);
		path.lineTo(0.42, 0.02);
		if (!half) path.quadraticCurveTo(0.62, w * 0.75, 0.74, w);
		if (!half) path.quadraticCurveTo(0.98, w * 0.7, 1, 0.07);
		path.lineTo(0.84, 0);
		path.lineTo(1, -0.07);
		path.quadraticCurveTo(0.98, -w * 0.7, 0.74, -w);
		path.quadraticCurveTo(0.62, -w * 0.75, 0.42, -0.02);
		path.lineTo(0, -0.012);
	} else if (shape === "blossom") {
		for (let k = 0; k < 5; k++) {
			const turn = (k / 5) * Math.PI * 2;
			const x = 0.5 + Math.cos(turn) * 0.27;
			const y = Math.sin(turn) * 0.27;
			path.moveTo(x + 0.24, y);
			path.ellipse(x, y, 0.24, 0.19, turn, 0, Math.PI * 2);
		}
	} else {
		// Broad near the foot and drawn out to a point; a blade longer drawn.
		const broad = shape === "blade" ? 0.22 : 0.34;
		path.moveTo(0, 0);
		if (!half)
			path.bezierCurveTo(broad * 0.3, w * 1.25, broad * 1.9, w * 1.25, 1, 0);
		else path.lineTo(1, 0);
		path.bezierCurveTo(broad * 1.9, -w * 1.25, broad * 0.3, -w * 1.25, 0, 0);
	}
	path.closePath();
	return path;
}

type Placed = {
	x: number;
	y: number;
	turn: number;
	long: number;
	deep: number;
};

/** Where every leaf of the spray goes. */
function leavesOf(
	picture: SprayPicture,
	twigs: readonly Twig[],
	random: () => number,
) {
	const { leaf, seat } = picture;
	const out: Placed[] = [];
	const angle = seat.angle * radians;
	const put = (
		at: { x: number; y: number; turn: number },
		off: number,
		size = 1,
		deep = random(),
	) =>
		out.push({
			x: at.x,
			y: at.y,
			turn: at.turn + off,
			long: leaf.long * size * (0.78 + 0.4 * random()),
			deep,
		});
	for (const twig of twigs) {
		const count = Math.max(1, Math.round(twig.long / seat.gap));
		const from = twig.rank === 0 ? 0.24 : 0.12;
		for (let i = 0; i <= count; i++) {
			const t = from + (1 - from) * (i / count);
			const at = along(twig, t);
			const hand = i % 2 ? 1 : -1;
			const loose = () => (random() - 0.5) * 0.7;
			switch (seat.how) {
				case "alternate":
					put(at, i === count ? loose() * 0.4 : hand * angle + loose());
					break;
				case "opposite":
					put(at, angle + loose() * 0.6);
					put(at, -angle + loose() * 0.6);
					if (i === count) put(at, 0, 1.05);
					break;
				case "pinnate":
				case "brush":
					put(at, angle + loose() * 0.3, 1 - 0.35 * t);
					put(at, -angle + loose() * 0.3, 1 - 0.35 * t);
					break;
				case "tuft":
					// Needles crowd the shoot's outer half.
					if (t < 0.38 || (twig.rank === 0 && t < 0.55)) break;
					for (let k = 0; k < 3; k++)
						put(at, (random() - 0.5) * 2 * (angle * 1.9 - angle * t));
					break;
				case "rosette":
					for (let k = 0; k < 15; k++)
						put(
							at,
							(k / 15) * Math.PI * 2 + loose() * 0.5,
							0.75 + 0.4 * random(),
						);
					break;
				case "spur":
					for (let k = 0; k < 4; k++)
						put(
							at,
							hand * (0.5 + 0.55 * k) + loose() * 0.6,
							0.75 + 0.35 * random(),
						);
					break;
				case "hand":
					// A hand of blades at the end of each twig, a few along it.
					if (i === count)
						for (let k = -2; k <= 2; k++)
							put(at, k * 0.36 + loose() * 0.25, 1 - 0.1 * Math.abs(k));
					else if (twig.rank > 0) put(at, hand * angle + loose() * 0.3, 0.8);
					break;
				case "umbel": {
					// Four or five flowers on short stalks from one bud, and some not open yet: a
					// loose ball round the twig, with twig to be seen between one and the next.
					const heart = random();
					const lean = hand * (0.4 + 0.8 * random());
					const off = 0.5 * leaf.long;
					const x = at.x + Math.cos(at.turn + lean) * off;
					const y = at.y + Math.sin(at.turn + lean) * off;
					const open = 4 + Math.floor(random() * 2);
					for (let k = 0; k < open + 2; k++) {
						const turn = random() * Math.PI * 2;
						const out =
							leaf.long * (k < open ? 0.62 : 0.95) * Math.sqrt(random());
						const size = k < open ? 1 : 0.42;
						put(
							{
								x: x + Math.cos(turn) * out,
								y: y + Math.sin(turn) * out,
								turn,
							},
							0,
							size,
							heart * 0.7 + random() * 0.3,
						);
					}
				}
			}
		}
	}
	return out.sort((a, b) => a.deep - b.deep);
}

/**
 * Paints one spray into `layer`: red, how light a leaf is with its fold and midrib; green, each
 * leaf's place in the order they turn and fall in; blue, where the bare
 * twigs are; alpha, where the leaves are. So one look-up gives the twig with any share of its
 * leaves gone.
 */
function paint(
	picture: SprayPicture,
	long: number,
	wide: number,
	seed: number,
	shade: CanvasRenderingContext2D,
	mask: CanvasRenderingContext2D,
	layer: Uint8Array,
) {
	const random = createRandom(seed);
	const twigs = twigsOf(picture, long, random);
	const leaves = leavesOf(picture, twigs, random);
	// All of it within the picture's edges.
	let aside = 0;
	let high = 0;
	for (const leaf of leaves) {
		aside = Math.max(aside, Math.abs(leaf.x + Math.cos(leaf.turn) * leaf.long));
		high = Math.max(high, leaf.y + Math.sin(leaf.turn) * leaf.long);
	}
	const fit = Math.min((wide * 0.485) / aside, (long * 0.985) / high, 1.15);
	for (const context of [shade, mask]) {
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.globalCompositeOperation = "source-over";
		context.fillStyle = context === shade ? "rgb(190,128,0)" : "#000";
		context.fillRect(0, 0, SIDE, SIDE);
		// Metres, the foot at the middle of the lower edge, up the picture.
		context.setTransform(
			(SIDE / wide) * fit,
			0,
			0,
			(-SIDE / long) * fit,
			SIDE / 2,
			SIDE,
		);
	}
	mask.globalCompositeOperation = "lighter";
	mask.strokeStyle = "rgb(0,0,255)";
	mask.lineCap = "round";
	for (const twig of twigs) {
		const steps = 8;
		for (let i = 0; i < steps; i++) {
			const a = along(twig, i / steps);
			const b = along(twig, (i + 1) / steps);
			mask.lineWidth = twig.thick * (1 - (0.55 * i) / steps);
			mask.beginPath();
			mask.moveTo(a.x, a.y);
			mask.lineTo(b.x, b.y);
			mask.stroke();
		}
	}
	mask.globalCompositeOperation = "lighten";
	const { shape, wide: share } = picture.leaf;
	const needle = shape === "needle";
	const whole = outline(shape, share, false);
	const half = outline(shape, share, true);
	leaves.forEach((leaf, i) => {
		// Those behind are darker, and those near the foot: the spray's own shade. The ones in front
		// fall last, so that what is left is always whole leaves.
		const rank = i / leaves.length;
		const out = Math.min(1, Math.hypot(leaf.x, leaf.y) / (long * 0.7));
		const level = 0.5 + 0.28 * rank + 0.14 * out + 0.12 * (random() - 0.5);
		const own = Math.floor(rank * 256);
		const tone = (k: number) =>
			`rgb(${Math.round(Math.min(1, level * k) * 255)},${own},0)`;
		// Flowers look every way: most are seen a little from the side.
		const seen = shape === "blossom" ? 0.55 + 0.45 * random() : 1;
		for (const context of [shade, mask]) {
			context.save();
			context.translate(leaf.x, leaf.y);
			context.rotate(leaf.turn);
			context.scale(leaf.long * seen, leaf.long);
		}
		if (needle) {
			for (const context of [shade, mask]) {
				context.lineCap = "round";
				context.lineWidth = Math.max(share, (1.15 * wide) / SIDE / leaf.long);
				context.strokeStyle = context === shade ? tone(1) : "rgb(255,0,0)";
				context.beginPath();
				context.moveTo(0, 0);
				context.quadraticCurveTo(0.5, 0.05, 1, 0);
				context.stroke();
			}
		} else {
			shade.fillStyle = tone(1);
			shade.fill(whole);
			if (shape !== "blossom") {
				shade.fillStyle = tone(0.84);
				shade.fill(half);
				shade.strokeStyle = tone(1.13);
				shade.lineWidth = 0.035;
				shade.beginPath();
				shade.moveTo(0.06, 0);
				shade.lineTo(0.86, 0);
				shade.stroke();
			} else {
				shade.fillStyle = tone(0.72);
				shade.beginPath();
				shade.arc(0.5, 0, 0.09, 0, Math.PI * 2);
				shade.fill();
			}
			mask.fillStyle = "rgb(255,0,0)";
			mask.fill(whole);
		}
		shade.restore();
		mask.restore();
	});
	const shades = shade.getImageData(0, 0, SIDE, SIDE).data;
	const masks = mask.getImageData(0, 0, SIDE, SIDE).data;
	for (let y = 0; y < SIDE; y++)
		for (let x = 0; x < SIDE; x++) {
			// The texture's rows run up.
			const from = ((SIDE - 1 - y) * SIDE + x) * 4;
			const to = (y * SIDE + x) * 4;
			layer[to] = shades[from]!;
			layer[to + 1] = shades[from + 1]!;
			layer[to + 2] = masks[from + 2]!;
			layer[to + 3] = masks[from]!;
		}
}

export type SprayKind = { picture: SprayPicture; long: number; wide: number };

/** Paints every spray of `kinds`, `VARIANTS` layers each in turn, giving way after each kind. */
export async function paintSprays(
	kinds: readonly SprayKind[],
	pause: () => Promise<void>,
) {
	const context = () => {
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = SIDE;
		return canvas.getContext("2d", { willReadFrequently: true })!;
	};
	const shade = context();
	const mask = context();
	const layers = kinds.length * VARIANTS;
	const size = SIDE * SIDE * 4;
	const data = new Uint8Array(size * layers);
	for (const [k, { picture, long, wide }] of kinds.entries()) {
		for (let v = 0; v < VARIANTS; v++) {
			const layer = k * VARIANTS + v;
			paint(
				picture,
				long,
				wide,
				1201 + layer * 211,
				shade,
				mask,
				data.subarray(layer * size, (layer + 1) * size),
			);
		}
		await pause();
	}
	return data;
}

/** The painted sprays on the graphics card. */
export function sprayTexture(data: Uint8Array<ArrayBuffer>) {
	const layers = data.length / (SIDE * SIDE * 4);
	const texture = new DataArrayTexture(data, SIDE, SIDE, layers);
	texture.format = RGBAFormat;
	texture.type = UnsignedByteType;
	texture.colorSpace = NoColorSpace;
	texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.magFilter = LinearFilter;
	texture.generateMipmaps = true;
	texture.anisotropy = 4;
	texture.needsUpdate = true;
	return texture;
}
