import {
	ClampToEdgeWrapping,
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	NoColorSpace,
	RGBAFormat,
	UnsignedByteType,
} from "three";
import { createRandom } from "../backdrop-gl";
import { cross } from "../vector";
import {
	buildAlphaMipmaps as buildMips,
	dilateTile,
	type FarTile,
	type MipLevel,
} from "./mipmaps";
import {
	type Blossom,
	blossomSprig,
	type Leafy,
	leafySprig,
	type Sprig,
} from "./sprigs";
export type { MipLevel };

/**
 * How a foliage tile is painted:
 * - `cluster`: volumetric rounded foliage/scale-needle puff (beech, keyaki, cherry, cedar, hinoki, ginkgo, larch).
 * - `pad`: flat-bottomed, softly domed pine needle cloud pad (kuromatsu, akamatsu).
 * - `tier`: horizontal layered palmate maple cluster (momiji, kaede).
 * - `spray`: drooping leafy twig (birch).
 */
export type SprayLayout = "cluster" | "pad" | "tier" | "spray";

export type LeafPicture = {
	layout?: SprayLayout;
	twig: {
		sides: number;
		angle: number;
		reach: number;
		bend: number;
		fine?: number;
	};
	leaf: {
		shape: "ovate" | "palm" | "fan" | "blade" | "needle" | "scale";
		long: number;
		wide: number;
	};
	seat: {
		how:
			| "alternate"
			| "opposite"
			| "pinnate"
			| "brush"
			| "tuft"
			| "rosette"
			| "spur"
			| "hand";
		gap: number;
		angle: number;
	};
};

/** Painted from a sprig that stands in space (./sprigs.ts), its flowers or leaves in their real size. */
export type SprigPicture = (Blossom | Leafy) & {
	layout: "sprig";
	/** So small, far off, that no flower or leaf is seen: how full and how light the picture is to look then. */
	far: FarTile;
};

export type SprayPicture = LeafPicture | SprigPicture;

/** What the picture on tile `tile` is painted from. */
export const sprigOn = (tile: number, picture: SprigPicture, long: number) =>
	"umbels" in picture
		? blossomSprig(long, picture, seedOf(tile))
		: leafySprig(long, picture, seedOf(tile));
const seedOf = (tile: number) => 1201 + tile * 211;

export const SIDE = 256;
export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 4;
export const ATLAS_TILES = ATLAS_COLS * ATLAS_ROWS;
export const ATLAS_W = SIDE * ATLAS_COLS;
export const ATLAS_H = SIDE * ATLAS_ROWS;

type Twig = {
	x: number;
	y: number;
	turn: number;
	long: number;
	bend: number;
	thick: number;
	rank: number;
};

type Placed = {
	x: number;
	y: number;
	turn: number;
	long: number;
	deep: number;
	tilt: number;
};

const radians = Math.PI / 180;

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

function twigsOf(picture: LeafPicture, long: number, random: () => number) {
	const { twig, seat } = picture;
	const wavy = () => (random() - 0.5) * 2;
	const main: Twig = {
		x: 0,
		y: 0,
		turn: Math.PI / 2 + wavy() * 0.06,
		long: long * 0.78,
		bend: wavy() * 0.28,
		thick: 0.008,
		rank: 0,
	};
	const twigs = [main];
	const pairs = seat.how === "opposite" || seat.how === "pinnate";
	for (let i = 0; i < twig.sides; i++) {
		const t = 0.14 + (0.76 * (i + 0.3 * random())) / Math.max(1, twig.sides);
		for (const hand of pairs ? [-1, 1] : [i % 2 ? 1 : -1]) {
			const from = along(main, t);
			const turn =
				from.turn + hand * twig.angle * radians * (0.85 + 0.3 * random());
			const share =
				0.48 + 0.7 * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.22));
			const branch: Twig = {
				...from,
				turn,
				long: long * twig.reach * share * (0.68 + 0.45 * random()),
				bend: -hand * twig.bend * 2.6 + wavy() * 0.22,
				thick: 0.0048,
				rank: 1,
			};
			twigs.push(branch);
			for (let k = 0; k < (twig.fine ?? 2); k++) {
				const at = along(branch, 0.32 + 0.26 * k + 0.1 * random());
				const side = k % 2 ? 1 : -1;
				twigs.push({
					...at,
					turn: at.turn + side * (32 + 22 * random()) * radians,
					long: branch.long * (0.4 - 0.08 * k) * (0.8 + 0.35 * random()),
					bend: wavy() * 0.45,
					thick: 0.0032,
					rank: 2,
				});
			}
		}
	}
	return twigs;
}

/** Leaf/flower/tuft outline from foot (0,0) to tip (1,0). */
function outline(
	shape: LeafPicture["leaf"]["shape"],
	wide: number,
	half: boolean,
) {
	const path = new Path2D();
	const w = wide / 2;
	if (shape === "palm") {
		const lobes = [-2.15, -1.35, -0.66, 0, 0.66, 1.35, 2.15];
		const reach = [0.36, 0.6, 0.86, 1, 0.86, 0.6, 0.36];
		path.moveTo(0.02, 0);
		lobes.forEach((turn, i) => {
			if (half && turn > 0) return;
			const len = reach[i]! * 0.72;
			const x = 0.28;
			for (const [off, share] of [
				[-0.3, 0.34],
				[-0.13, 0.66],
				[0, 1],
				[0.13, 0.66],
				[0.3, 0.34],
			] as const)
				path.lineTo(
					x + Math.cos(turn + off) * len * share,
					Math.sin(turn + off) * len * share,
				);
		});
	} else if (shape === "fan") {
		path.moveTo(0, 0.014);
		path.lineTo(0.36, 0.025);
		if (!half) path.quadraticCurveTo(0.6, w * 0.78, 0.74, w);
		if (!half) path.quadraticCurveTo(0.98, w * 0.72, 1, 0.07);
		path.lineTo(0.84, 0);
		path.lineTo(1, -0.07);
		path.quadraticCurveTo(0.98, -w * 0.72, 0.74, -w);
		path.quadraticCurveTo(0.6, -w * 0.78, 0.36, -0.025);
		path.lineTo(0, -0.014);
	} else if (shape === "scale") {
		// Fan-shaped tuft of 6 dense short cedar/hinoki scale shoots (not a fern frond!).
		const angles = [-0.95, -0.58, -0.2, 0.2, 0.58, 0.95];
		const lens = [0.68, 0.88, 1.0, 0.96, 0.84, 0.66];
		for (let i = 0; i < angles.length; i++) {
			const a = angles[i]!;
			const len = lens[i]!;
			if (half && a > 0) continue;
			const tipX = Math.cos(a) * len;
			const tipY = Math.sin(a) * len;
			const px = -Math.sin(a) * 0.095;
			const py = Math.cos(a) * 0.095;
			path.moveTo(0, 0);
			path.lineTo(tipX * 0.55 + px, tipY * 0.55 + py);
			path.lineTo(tipX, tipY);
			path.lineTo(tipX * 0.55 - px, tipY * 0.55 - py);
		}
	} else {
		const broad = shape === "blade" ? 0.22 : 0.36;
		path.moveTo(0, 0);
		if (!half)
			path.bezierCurveTo(broad * 0.3, w * 1.3, broad * 1.9, w * 1.3, 1, 0);
		else path.lineTo(1, 0);
		path.bezierCurveTo(broad * 1.9, -w * 1.3, broad * 0.3, -w * 1.3, 0, 0);
	}
	path.closePath();
	return path;
}

/** Places elements into a volumetric rounded cluster puff (`layout === "cluster"`). */
function clusterElements(
	picture: LeafPicture,
	long: number,
	wide: number,
	random: () => number,
): Placed[] {
	const { shape } = picture.leaf;
	const cy = long * 0.5;
	const rx = wide * 0.44;
	const ry = long * 0.44;
	const count = shape === "scale" ? 210 : shape === "needle" ? 185 : 138;
	const out: Placed[] = [];
	for (let i = 0; i < count; i++) {
		const layer = i / count; // 0 = inner shaded core, 1 = outer sunlit crown rim
		const theta = random() * Math.PI * 2;
		// Bias slightly outward in outer layers to form scalloped leaf silhouettes.
		const rNorm =
			layer < 0.32
				? Math.sqrt(random()) * 0.58
				: 0.24 + 0.72 * Math.sqrt(random());
		// Soft irregular lobes so the puff never looks like a geometric circle.
		const lobe =
			0.86 + 0.2 * Math.sin(theta * 3 + 1.1) + 0.1 * Math.cos(theta * 5);
		const x = Math.cos(theta) * rx * rNorm * lobe;
		const y = cy + Math.sin(theta) * ry * rNorm * lobe;
		const turn =
			shape === "scale"
				? theta + (random() - 0.5) * 0.9
				: theta + (random() - 0.5) * 1.8;
		const sizeBoost =
			shape === "scale" ? 1.55 : shape === "needle" ? 1.3 : 1.24;
		out.push({
			x,
			y,
			turn,
			long: picture.leaf.long * sizeBoost * (0.76 + 0.48 * random()),
			deep: layer * 0.78 + random() * 0.22,
			tilt: 0.25 + 0.75 * random(),
		});
	}
	return out.sort((a, b) => a.deep - b.deep);
}

/** Places pine needles in a flat-bottomed, domed Japanese cloud pad (`layout === "pad"`). */
function padElements(
	picture: LeafPicture,
	long: number,
	wide: number,
	random: () => number,
): Placed[] {
	const cy = long * 0.42;
	const rx = wide * 0.46;
	const ryTop = long * 0.52;
	const ryBot = long * 0.24;
	const out: Placed[] = [];
	const count = 290;
	for (let i = 0; i < count; i++) {
		const layer = i / count;
		const theta = random() * Math.PI * 2;
		const rNorm =
			layer < 0.35
				? Math.sqrt(random()) * 0.65
				: 0.35 + 0.63 * Math.sqrt(random());
		const sx = Math.cos(theta);
		const sy = Math.sin(theta);
		const ry = sy >= 0 ? ryTop : ryBot;
		const x = sx * rx * rNorm;
		const y = cy + sy * ry * rNorm;
		// Upper rim needles fan upward like fluffy Japanese kuromatsu candle puffs.
		const fanUp = sy >= -0.1 ? Math.PI * 0.5 : theta;
		const turn = fanUp * 0.55 + theta * 0.45 + (random() - 0.5) * 0.8;
		out.push({
			x,
			y,
			turn,
			long: picture.leaf.long * 1.1 * (0.72 + 0.45 * random()),
			deep: layer * 0.7 + Math.max(0, sy) * 0.2 + random() * 0.1,
			tilt: 0.4 + 0.6 * random(),
		});
	}
	return out.sort((a, b) => a.deep - b.deep);
}

/** Places palmate maple leaves into an airy, horizontally flattened tier cluster (`layout === "tier"`). */
function tierElements(
	picture: LeafPicture,
	long: number,
	wide: number,
	random: () => number,
): Placed[] {
	const cy = long * 0.5;
	const rx = wide * 0.46;
	const ry = long * 0.36;
	const count = 135;
	const out: Placed[] = [];
	for (let i = 0; i < count; i++) {
		const layer = i / count;
		const theta = random() * Math.PI * 2;
		const rNorm =
			layer < 0.28
				? Math.sqrt(random()) * 0.56
				: 0.28 + 0.7 * Math.sqrt(random());
		const lobe =
			0.84 + 0.2 * Math.sin(theta * 3 + 0.8) + 0.12 * Math.cos(theta * 5);
		out.push({
			x: Math.cos(theta) * rx * rNorm * lobe,
			y: cy + Math.sin(theta) * ry * rNorm * lobe,
			turn: theta + (random() - 0.5) * 1.9,
			long: picture.leaf.long * 1.05 * (0.78 + 0.46 * random()),
			deep: layer * 0.78 + random() * 0.22,
			tilt: 0.3 + 0.7 * random(),
		});
	}
	return out.sort((a, b) => a.deep - b.deep);
}

/** Places leaves along branching twigs (`layout === "spray"`). */
function twigElements(
	picture: LeafPicture,
	twigs: readonly Twig[],
	random: () => number,
): Placed[] {
	const { leaf, seat, layout } = picture;
	const out: Placed[] = [];
	const angle = seat.angle * radians;
	const isTier = layout === "tier";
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
			long:
				leaf.long * size * (isTier ? 1.05 : 0.88) * (0.85 + 0.36 * random()),
			deep,
			tilt: random(),
		});
	for (const twig of twigs) {
		const count = Math.max(
			1,
			Math.round(twig.long / (seat.gap * (isTier ? 0.78 : 1))),
		);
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
					if (i === count) put(at, 0, 1.1);
					break;
				case "hand":
					if (i === count)
						for (let k = -2; k <= 2; k++)
							put(at, k * 0.36 + loose() * 0.25, 1 - 0.1 * Math.abs(k));
					else if (twig.rank > 0) put(at, hand * angle + loose() * 0.3, 0.85);
					break;
				default:
					put(at, angle + loose() * 0.4, 1 - 0.25 * t);
					put(at, -angle + loose() * 0.4, 1 - 0.25 * t);
					break;
			}
		}
	}
	return out.sort((a, b) => a.deep - b.deep);
}

function paintLeaves(
	picture: LeafPicture,
	long: number,
	wide: number,
	seed: number,
	shade: CanvasRenderingContext2D,
	mask: CanvasRenderingContext2D,
) {
	const random = createRandom(seed);
	const layout: SprayLayout = picture.layout ?? "spray";
	const isPuff = layout === "cluster" || layout === "pad" || layout === "tier";
	const twigs = isPuff ? [] : twigsOf(picture, long, random);
	const leaves =
		layout === "cluster"
			? clusterElements(picture, long, wide, random)
			: layout === "pad"
				? padElements(picture, long, wide, random)
				: layout === "tier"
					? tierElements(picture, long, wide, random)
					: twigElements(picture, twigs, random);

	let aside = 0.01;
	let high = 0.01;
	let lowY = 0;
	for (const leaf of leaves) {
		const tx = leaf.x + Math.cos(leaf.turn) * leaf.long * 0.85;
		const ty = leaf.y + Math.sin(leaf.turn) * leaf.long * 0.85;
		aside = Math.max(aside, Math.abs(tx), Math.abs(leaf.x));
		high = Math.max(high, ty, leaf.y);
		lowY = Math.min(lowY, ty, leaf.y);
	}
	const spanY = Math.max(0.05, high - lowY);
	const fit = isPuff
		? Math.min((wide * 0.48) / aside, (long * 0.94) / spanY, 1.15)
		: Math.min((wide * 0.48) / aside, (long * 0.98) / high, 1.15);
	const shiftY = isPuff ? -(lowY + high) * 0.5 : 0;
	const baseY = isPuff ? SIDE / 2 : SIDE;

	for (const context of [shade, mask]) {
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.globalCompositeOperation = "source-over";
		context.fillStyle = context === shade ? "rgb(185,128,0)" : "#000";
		context.fillRect(0, 0, SIDE, SIDE);
		context.setTransform(
			(SIDE / wide) * fit,
			0,
			0,
			(-SIDE / long) * fit,
			SIDE / 2,
			baseY,
		);
		if (shiftY !== 0) context.translate(0, shiftY);
	}

	// Draw soft inner shadow disc inside cloud pads & dense clusters so cores feel volumetric.
	if (isPuff) {
		const cy = layout === "pad" ? long * 0.42 : long * 0.5;
		const coreRx =
			wide * (layout === "pad" ? 0.36 : layout === "tier" ? 0.24 : 0.28);
		const coreRy =
			long * (layout === "pad" ? 0.24 : layout === "tier" ? 0.16 : 0.28);
		shade.fillStyle = layout === "tier" ? "rgb(112,84,0)" : "rgb(82,60,0)";
		shade.beginPath();
		shade.ellipse(0, cy, coreRx, coreRy, 0, 0, Math.PI * 2);
		shade.fill();
		mask.fillStyle =
			layout === "pad"
				? "rgb(230,0,0)"
				: layout === "tier"
					? "rgb(115,0,0)"
					: "rgb(210,0,0)";
		mask.beginPath();
		mask.ellipse(0, cy, coreRx * 0.92, coreRy * 0.92, 0, 0, Math.PI * 2);
		mask.fill();
	} else {
		mask.globalCompositeOperation = "lighter";
		mask.strokeStyle = "rgb(0,0,255)";
		mask.lineCap = "round";
		for (const twig of twigs) {
			const steps = 6;
			let prev = along(twig, 0);
			for (let i = 1; i <= steps; i++) {
				const next = along(twig, i / steps);
				mask.lineWidth = twig.thick * (1 - (0.5 * i) / steps);
				mask.beginPath();
				mask.moveTo(prev.x, prev.y);
				mask.lineTo(next.x, next.y);
				mask.stroke();
				prev = next;
			}
		}
	}

	mask.globalCompositeOperation = "lighten";
	const { shape, wide: share } = picture.leaf;
	const needle = shape === "needle";
	const whole = outline(shape, share, false);
	const half = outline(shape, share, true);
	const cyCenter = long * 0.5;

	leaves.forEach((leaf, i) => {
		const rank = i / leaves.length;
		const radial = isPuff
			? Math.min(
					1,
					Math.hypot(
						leaf.x / (wide * 0.44),
						(leaf.y - cyCenter) / (long * 0.44),
					),
				)
			: Math.min(1, Math.hypot(leaf.x, leaf.y) / (long * 0.7));
		const verticalLift =
			layout === "pad"
				? Math.max(0, Math.min(1, (leaf.y - long * 0.28) / (long * 0.45)))
				: 0.5;
		const foreshorten = needle
			? 0.85 + 0.15 * leaf.tilt
			: 0.74 + 0.26 * leaf.tilt;
		const level = isPuff
			? (layout === "pad"
					? 0.28 + 0.34 * rank + 0.34 * verticalLift
					: 0.34 + 0.44 * rank + 0.2 * radial) *
				(0.88 + 0.2 * leaf.tilt)
			: (0.48 + 0.3 * rank + 0.14 * radial + 0.08 * (random() - 0.5)) *
				(0.86 + 0.22 * leaf.tilt);
		const own = Math.floor(rank * 255);
		const tone = (k: number) =>
			`rgb(${Math.round(Math.min(1, Math.max(0.12, level * k)) * 255)},${own},0)`;

		if (!needle && rank > 0.2) {
			shade.save();
			shade.translate(leaf.x + leaf.long * 0.04, leaf.y - leaf.long * 0.1);
			shade.rotate(leaf.turn);
			shade.scale(leaf.long * foreshorten * 1.05, leaf.long * 1.05);
			shade.globalAlpha = 0.18;
			shade.fillStyle = `rgb(24,${own},0)`;
			shade.fill(whole);
			shade.restore();
		}

		for (const context of [shade, mask]) {
			context.save();
			context.translate(leaf.x, leaf.y);
			context.rotate(leaf.turn);
			context.scale(leaf.long * foreshorten, leaf.long);
		}
		if (needle) {
			for (const context of [shade, mask]) {
				context.lineCap = "round";
				context.lineWidth = Math.max(
					share * 1.45,
					(1.6 * wide) / SIDE / leaf.long,
				);
				context.strokeStyle = context === shade ? tone(1) : "rgb(255,0,0)";
				context.beginPath();
				context.moveTo(0, 0);
				context.quadraticCurveTo(0.5, 0.05, 1, 0);
				context.stroke();
			}
		} else {
			shade.fillStyle = tone(1);
			shade.fill(whole);
			if (shape !== "scale") {
				shade.fillStyle = tone(0.82);
				shade.fill(half);
				shade.strokeStyle = tone(1.12);
				shade.lineWidth = 0.036;
				shade.beginPath();
				shade.moveTo(0.06, 0);
				shade.lineTo(0.86, 0);
				shade.stroke();
			}
			mask.fillStyle = "rgb(255,0,0)";
			mask.fill(whole);
		}
		shade.restore();
		mask.restore();
	});
}

/** A flower seen from above, a metre across: five petals, each with the notch at its tip. */
function flowerOutline() {
	const path = new Path2D();
	for (let k = 0; k < 5; k++) {
		const turn = (k / 5) * Math.PI * 2;
		const to = (x: number, y: number): [number, number] => [
			x * Math.cos(turn) - y * Math.sin(turn),
			x * Math.sin(turn) + y * Math.cos(turn),
		];
		for (const hand of [-1, 1]) {
			const edge = [to(0.16, 0.19 * hand), to(0.42, 0.27 * hand)] as const;
			path.moveTo(...to(0.02, 0));
			path.bezierCurveTo(...edge[0], ...edge[1], ...to(0.5, 0.085 * hand));
			path.lineTo(...to(0.445, 0));
		}
	}
	return path;
}

/** Paints a sprig as it looks from the front of its card. */
function paintSprig(
	{ twigs, flowers, leaves }: Sprig,
	long: number,
	wide: number,
	blade: number,
	shade: CanvasRenderingContext2D,
	mask: CanvasRenderingContext2D,
) {
	for (const context of [shade, mask]) {
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.globalCompositeOperation = "source-over";
		context.fillStyle = context === shade ? "rgb(128,128,0)" : "#000";
		context.fillRect(0, 0, SIDE, SIDE);
		context.setTransform(SIDE / wide, 0, 0, -SIDE / long, SIDE / 2, SIDE);
	}
	mask.globalCompositeOperation = "lighter";
	mask.strokeStyle = "rgb(0,0,255)";
	mask.lineCap = "round";
	for (const { from, to, radius } of twigs) {
		mask.lineWidth = radius * 2;
		mask.beginPath();
		mask.moveTo(from[0], from[1]);
		mask.lineTo(to[0], to[1]);
		mask.stroke();
	}
	mask.globalCompositeOperation = "lighten";
	mask.fillStyle = "rgb(255,0,0)";
	const whole = flowerOutline();
	for (const { at, facing, turn, size, light } of flowers.sort(
		(a, b) => a.at[2] - b.at[2],
	)) {
		const aside = Math.atan2(facing[1], facing[0]);
		const tone = (k: number) => `rgb(${Math.round(light * k * 255)},128,0)`;
		const place = (context: CanvasRenderingContext2D, x: number, y: number) => {
			context.save();
			context.translate(x, y);
			// Seen from the side the round flower is an ellipse.
			context.rotate(aside);
			context.scale(size * Math.max(0.35, Math.abs(facing[2])), size);
			context.rotate(turn - aside);
		};
		// What lies behind it is a little in its shade.
		place(shade, at[0] + size * 0.06, at[1] - size * 0.16);
		shade.globalAlpha = 0.22;
		shade.fillStyle = "rgb(24,128,0)";
		shade.fill(whole);
		shade.restore();
		place(shade, at[0], at[1]);
		shade.fillStyle = tone(1);
		shade.fill(whole);
		shade.fillStyle = tone(0.7);
		shade.beginPath();
		shade.arc(0, 0, 0.11, 0, Math.PI * 2);
		shade.fill();
		shade.restore();
		place(mask, at[0], at[1]);
		mask.fill(whole);
		mask.restore();
	}
	const leaf = outline("ovate", blade, false);
	const half = outline("ovate", blade, true);
	for (const { at, way, facing, long: size, light, due } of leaves.sort(
		(a, b) => a.at[2] - b.at[2],
	)) {
		const side = cross(facing, way);
		const own = Math.round(due * 255);
		const tone = (k: number) =>
			`rgb(${Math.round(Math.min(1, light * k) * 255)},${own},0)`;
		const place = (context: CanvasRenderingContext2D, x: number, y: number) => {
			context.save();
			context.transform(
				way[0] * size,
				way[1] * size,
				side[0] * size,
				side[1] * size,
				x,
				y,
			);
		};
		place(shade, at[0] + size * 0.04, at[1] - size * 0.1);
		shade.globalAlpha = 0.2;
		shade.fillStyle = `rgb(24,${own},0)`;
		shade.fill(leaf);
		shade.restore();
		place(shade, at[0], at[1]);
		shade.fillStyle = tone(1);
		shade.fill(leaf);
		shade.fillStyle = tone(0.84);
		shade.fill(half);
		shade.restore();
		place(mask, at[0], at[1]);
		mask.fill(leaf);
		mask.restore();
	}
}

/** The painted tile's bytes: light, when it falls, twig, leaf. */
function readTile(
	shade: CanvasRenderingContext2D,
	mask: CanvasRenderingContext2D,
	out: Uint8Array,
) {
	const shades = shade.getImageData(0, 0, SIDE, SIDE).data;
	const masks = mask.getImageData(0, 0, SIDE, SIDE).data;
	for (let y = 0; y < SIDE; y++) {
		for (let x = 0; x < SIDE; x++) {
			const from = ((SIDE - 1 - y) * SIDE + x) * 4;
			const to = (y * SIDE + x) * 4;
			out[to] = shades[from]!;
			out[to + 1] = shades[from + 1]!;
			out[to + 2] = masks[from + 2]!;
			out[to + 3] = masks[from]!;
		}
	}
	dilateTile(out, SIDE, SIDE);
}

export const buildAlphaMipmaps = (
	level0: Uint8Array<ArrayBuffer>,
	far?: ReadonlyMap<number, FarTile>,
) => buildMips(level0, SIDE, ATLAS_COLS, ATLAS_ROWS, far);

export type SprayKind = {
	picture: SprayPicture;
	long: number;
	wide: number;
	variants: number;
};

export async function paintSprays(
	kinds: readonly SprayKind[],
	pause: () => Promise<void>,
): Promise<MipLevel[]> {
	const context = () => {
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = SIDE;
		return canvas.getContext("2d", { willReadFrequently: true })!;
	};
	const shade = context();
	const mask = context();
	const level0 = new Uint8Array(ATLAS_W * ATLAS_H * 4);
	const tileBuf = new Uint8Array(SIDE * SIDE * 4);
	const far = new Map<number, FarTile>();
	let tileIndex = 0;
	for (const { picture, long, wide, variants } of kinds) {
		for (let v = 0; v < variants && tileIndex < ATLAS_TILES; v++, tileIndex++) {
			if (picture.layout === "sprig") {
				const blade = "leaf" in picture ? picture.wide : 0;
				const sprig = sprigOn(tileIndex, picture, long);
				paintSprig(sprig, long, wide, blade, shade, mask);
				far.set(tileIndex, picture.far);
			} else paintLeaves(picture, long, wide, seedOf(tileIndex), shade, mask);
			readTile(shade, mask, tileBuf);
			const tx = tileIndex % ATLAS_COLS;
			const ty = Math.floor(tileIndex / ATLAS_COLS);
			for (let y = 0; y < SIDE; y++) {
				const srcOff = y * SIDE * 4;
				const dstOff = ((ty * SIDE + y) * ATLAS_W + tx * SIDE) * 4;
				level0.set(tileBuf.subarray(srcOff, srcOff + SIDE * 4), dstOff);
			}
		}
		await pause();
	}
	return buildAlphaMipmaps(level0, far);
}

export function sprayTexture(mipmaps: MipLevel[]): DataTexture {
	const level0 = mipmaps[0]!;
	const texture = new DataTexture(
		level0.data,
		level0.width,
		level0.height,
		RGBAFormat,
		UnsignedByteType,
	);
	texture.colorSpace = NoColorSpace;
	texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.magFilter = LinearFilter;
	texture.generateMipmaps = false;
	texture.mipmaps = mipmaps as unknown as DataTexture["mipmaps"];
	texture.anisotropy = 4;
	texture.needsUpdate = true;
	return texture;
}
