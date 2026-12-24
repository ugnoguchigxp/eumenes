import {
	ClampToEdgeWrapping,
	DataArrayTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	NoColorSpace,
	RepeatWrapping,
	RGBAFormat,
} from "three";
import { createRandom } from "../backdrop-gl";
import { flowerPainters } from "./flower-pictures";
import {
	type Ctx,
	drawBlade,
	drawBroadLeaf,
	GRASS_FINE,
	pack,
	type Painter,
	TILE,
} from "./strokes";

type Head = { x: number; y: number; dx: number; dy: number };

/**
 * Draws the stalk of a plume or an ear, up to its head, and tells where that is and which way it
 * points. It is marked as part of the head (B), so that it goes when the head is out of season, and
 * as dry (G), which the shader draws as a blade.
 */
function drawStalk(
	ctx: Ctx,
	x0: number,
	h: number,
	lean: number,
	bend: number,
	accentB: number,
): Head {
	drawBlade(ctx, x0, h, 3.8, lean, bend, 0.88, 0.7, accentB);
	const dx = lean + 2 * bend;
	const long = Math.hypot(dx, h);
	return {
		x: x0 + lean + bend,
		y: TILE + 6 - h + Math.abs(bend) * 0.14,
		dx: dx / long,
		dy: -h / long,
	};
}

/**
 * Draws silver grass's plume: long silky branches from the stalk's end, fanning out and drooping to
 * one side. `open` is how wide, from 0 (closed, as when it has just come out) to 1.
 */
function drawPlume(
	ctx: Ctx,
	random: () => number,
	top: Head,
	side: number,
	long: number,
	open: number,
) {
	const branches = 16;
	ctx.lineCap = "round";
	for (let k = 0; k < branches; k++) {
		// From the innermost, which stands on along the stalk, to the outermost, which hangs.
		const f = k / (branches - 1);
		const from = 32 * (1 - f) * random();
		const x0 = top.x + top.dx * from;
		const y0 = top.y + top.dy * from;
		const len = long * (0.62 + 0.38 * random()) * (1 - 0.2 * f);
		const turn = side * (open * (1.05 * f - 0.08) + (random() - 0.5) * 0.2);
		const dx = top.dx * Math.cos(turn) - top.dy * Math.sin(turn);
		const dy = top.dx * Math.sin(turn) + top.dy * Math.cos(turn);
		const x1 = x0 + dx * len * 0.55;
		const y1 = y0 + dy * len * 0.55;
		const x2 = x0 + dx * len * 0.9 + side * 0.16 * len;
		const y2 = y0 + dy * len * 0.9 + len * (0.08 + 0.34 * f * open);
		const bright = 1 - 0.42 * f + 0.2 * (random() - 0.5);
		const steps = 12;
		let x = x0;
		let y = y0;
		for (let i = 1; i <= steps; i++) {
			const t = i / steps;
			const u = 1 - t;
			const nx = u * u * x0 + 2 * u * t * x1 + t * t * x2;
			const ny = u * u * y0 + 2 * u * t * y1 + t * t * y2;
			// In shade where it leaves the stalk, silvery towards the tip.
			const lit = bright * (0.34 + 0.66 * Math.min(1, t * 1.5));
			ctx.strokeStyle = pack(lit, 0.5, 0.56, 1);
			ctx.lineWidth = 0.35 + 1.15 * Math.sin(Math.PI * (0.04 + 0.82 * t));
			ctx.beginPath();
			ctx.moveTo(x, y);
			ctx.lineTo(nx, ny);
			ctx.stroke();
			// Its silky hairs, standing off either way.
			if (t > 0.25) {
				const way = Math.atan2(ny - y, nx - x);
				ctx.lineWidth = 0.55;
				for (const off of [-0.55, 0.55]) {
					const hair = 3 + 2.5 * random();
					ctx.beginPath();
					ctx.moveTo(nx, ny);
					ctx.lineTo(
						nx + Math.cos(way + off) * hair,
						ny + Math.sin(way + off) * hair,
					);
					ctx.stroke();
				}
			}
			x = nx;
			y = ny;
		}
	}
}

/** Draws a foxtail's ear: a nodding bristly brush. */
function drawEar(ctx: Ctx, random: () => number, top: Head, side: number) {
	const beads = 20;
	const long = 32;
	const start = Math.atan2(top.dy, top.dx);
	let x = top.x;
	let y = top.y;
	ctx.lineCap = "round";
	for (let i = 0; i < beads; i++) {
		const t = i / (beads - 1);
		const along = start + side * 0.95 * t * t;
		x += (Math.cos(along) * long) / beads;
		y += (Math.sin(along) * long) / beads;
		const wide = 3.7 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.14)) ** 0.6;
		ctx.fillStyle = pack(0.68 + 0.24 * random(), 0.5, 0.58, 1);
		ctx.beginPath();
		ctx.ellipse(x, y, 3, Math.max(1.4, wide), along, 0, Math.PI * 2);
		ctx.fill();
		ctx.strokeStyle = pack(0.86 + 0.1 * random(), 0.5, 0.58, 0.75);
		ctx.lineWidth = 1;
		for (const s of [-1, 1]) {
			const out = along + s * (0.6 + 0.45 * random());
			const reach = wide + 4 + 3 * random();
			ctx.beginPath();
			ctx.moveTo(x, y);
			ctx.lineTo(x + Math.cos(out) * reach, y + Math.sin(out) * reach);
			ctx.stroke();
		}
	}
}

/** Draws a round flower / daisy cluster packed into B ≈ 0.90..0.92, its eye told apart by G. */
function drawFlowerHead(
	ctx: Ctx,
	random: () => number,
	cx: number,
	cy: number,
	r: number,
	accentB: number,
	eyeG = 0.48,
) {
	// A daisy has one ring of petals; a dandelion is all petals, ring within ring.
	const full = accentB > 0.91;
	const petals = full ? 15 : 12;
	// Few look straight at us: most are seen aslant, each its own way.
	ctx.save();
	ctx.translate(cx, cy);
	ctx.rotate((random() - 0.5) * 1.2);
	ctx.scale(1, 0.68 + 0.32 * random());
	for (const ring of full ? [1, 0.68, 0.4] : [1]) {
		const far = r * ring;
		for (let i = 0; i < petals; i++) {
			const a = ((i + ring) / petals) * Math.PI * 2 + random() * 0.2;
			const bright = full
				? 0.42 + 0.42 * ring + random() * 0.14
				: 0.86 + random() * 0.12;
			ctx.fillStyle = pack(bright, 0.5, accentB, 1);
			ctx.beginPath();
			ctx.ellipse(
				Math.cos(a) * far * 0.58,
				Math.sin(a) * far * 0.58,
				far * 0.44,
				r * (full ? 0.12 : 0.17),
				a,
				0,
				Math.PI * 2,
			);
			ctx.fill();
		}
	}
	if (!full) {
		ctx.fillStyle = pack(0.72, eyeG, accentB, 1);
		ctx.beginPath();
		ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
		ctx.fill();
	}
	ctx.restore();
}

/** Where a picture's blades come out of the ground: `tufts` of them, with `under` short blades in all. */
type Rooting = {
	tufts: number;
	under: number;
	/** How far the tufts lie apart: 1 over the whole picture, less for one plant. */
	apart: number;
	random: () => number;
};

function paintMeadow(
	ctx: Ctx,
	random: () => number,
	rooting: Rooting,
	count: number,
	hMin: number,
	hMax: number,
	dryShare: number,
	leanBias = 0,
	baseHue = 0.45,
) {
	const { tufts, under, apart, random: more } = rooting;
	const roots = Array.from({ length: tufts }, (_, k) => ({
		x:
			TILE / 2 +
			((k + 0.5 + (more() - 0.5) * 0.5) / tufts - 0.5) * (TILE - 48) * apart,
		y: TILE + 3 - more() * 14,
	}));
	for (let i = 0; i < under; i++) {
		const root = roots[i % tufts]!;
		const x = root.x + (more() - 0.5) * 30;
		drawBlade(
			ctx,
			x,
			38 + more() * 52,
			3 + more() * 2.5,
			(x - root.x) * 0.9,
			(more() - 0.5) * 26,
			baseHue - 0.08 + (more() - 0.5) * 0.2,
			0.42 + more() * 0.2,
			0,
			root.y - more() * 5,
		);
	}
	for (let i = 0; i < count; i++) {
		const u = (i + random() * 0.85) / count;
		const x = 18 + u * (TILE - 36);
		const h = hMin + random() * (hMax - hMin);
		const w = 3.2 + 5.8 * random() ** 1.6;
		const spread = (u - 0.5) * 72 + leanBias;
		const bend = spread * (0.45 + random() * 0.7) + (random() - 0.5) * 38;
		const isDry = random() < dryShare;
		const hueG = isDry
			? 0.78 + random() * 0.16
			: baseHue + (random() - 0.5) * 0.26;
		// Some stand forward in the light and some behind, all across the tuft.
		const ao = 0.52 + more() * 0.32 + random() * 0.1;
		// From its tuft, its tip where it would be growing straight up.
		const root = roots[Math.min(tufts - 1, Math.floor(u * tufts))]!;
		const x0 = root.x + (x - root.x) * 0.45 * apart + (more() - 0.5) * 4;
		const y0 = root.y - more() * 5;
		drawBlade(
			ctx,
			x0,
			h - (TILE + 6 - y0),
			w,
			spread * 0.4 + x - x0,
			bend,
			hueG,
			Math.min(0.95, ao),
			0,
			y0,
		);
	}
}

function paintSusuki(ctx: Ctx, random: () => number, more: () => number) {
	for (const [i, high] of [226, 190, 210].entries()) {
		const x = 64 + i * 50 + (more() - 0.5) * 20;
		const lean = (i - 1) * 18 + (more() - 0.5) * 14 + 8;
		const bend = lean * 0.9 + (more() - 0.5) * 20;
		const h = high - 40 + (more() - 0.5) * 14;
		const top = drawStalk(ctx, x, h, lean * 0.8, bend * 0.6, 0.56);
		const long = 46 + more() * 26;
		const open = [1.1, 0.4, 0.75][i]! + (more() - 0.5) * 0.2;
		let side = lean < -4 === more() < 0.85 ? -1 : 1;
		// Never past the picture's edge, where it would be cut off.
		if (top.x + side * long > TILE - 6 || top.x + side * long < 6) side = -side;
		drawPlume(ctx, more, top, side, long, open);
	}
	const rooting = { tufts: 5, under: 12, apart: 0.75, random: more };
	paintMeadow(ctx, random, rooting, 34, 112, 208, 0.2, 12, 0.48);
}

function paintDandelion(ctx: Ctx, random: () => number, more: () => number) {
	// Some wide open, some opening, one still a bud.
	for (const [i, wide] of [15, 11, 17, 6, 13].entries()) {
		const x = 58 + i * 35 + (random() - 0.5) * 14;
		const h = 78 + random() * 66;
		const lean = (i - 2) * 11 + (random() - 0.5) * 18;
		drawBlade(ctx, x, h, 4.5, lean, lean * 0.4, 0.36, 0.78);
		drawFlowerHead(ctx, random, x + lean * 1.4, TILE + 6 - h, wide, 0.92);
	}
	for (let i = 0; i < 6; i++) {
		const ang = -1.05 + (i / 5) * 2.1 + (random() - 0.5) * 0.16;
		drawBroadLeaf(
			ctx,
			TILE * 0.5 + (random() - 0.5) * 12,
			TILE - 8,
			ang,
			74 + random() * 34,
			24 + random() * 10,
			0.38,
			0.72 + random() * 0.16,
			true,
		);
	}
	const rooting = { tufts: 4, under: 0, apart: 0.45, random: more };
	paintMeadow(ctx, random, rooting, 18, 70, 146, 0.08, 0, 0.34);
}

function paintFoxtail(ctx: Ctx, random: () => number, more: () => number) {
	for (let i = 0; i < 4; i++) {
		const x = 64 + i * 42 + (more() - 0.5) * 16;
		const lean = (i - 1.5) * 16 + (more() - 0.5) * 14;
		const h = 128 + more() * 64;
		const top = drawStalk(ctx, x, h, lean, lean * 0.6, 0.58);
		drawEar(ctx, more, top, lean < 0 ? -1 : 1);
	}
	const rooting = { tufts: 5, under: 12, apart: 0.75, random: more };
	paintMeadow(ctx, random, rooting, 23, 96, 182, 0.16, 0, 0.48);
}

function paintRoadsideWeeds(
	ctx: Ctx,
	random: () => number,
	more: () => number,
) {
	for (let i = 0; i < 5; i++) {
		const x = 68 + i * 30 + (random() - 0.5) * 18;
		const h = 108 + random() * 62;
		const lean = (i - 2) * 11 + (random() - 0.5) * 16;
		drawBlade(ctx, x, h, 4.0, lean, lean * 0.35, 0.42, 0.78);
		drawFlowerHead(
			ctx,
			random,
			x + lean * 1.35,
			TILE + 6 - h,
			7.5 + random() * 3,
			0.9,
			0.96,
		);
	}
	for (let i = 0; i < 7; i++) {
		const ang = -1.1 + (i / 6) * 2.2 + (random() - 0.5) * 0.14;
		drawBroadLeaf(
			ctx,
			TILE * 0.5 + (random() - 0.5) * 16,
			TILE - 8,
			ang,
			80 + random() * 44,
			28 + random() * 14,
			0.42 + (random() - 0.5) * 0.1,
			0.7 + random() * 0.18,
			i % 2 === 1,
		);
	}
	const rooting = { tufts: 4, under: 0, apart: 0.45, random: more };
	paintMeadow(ctx, random, rooting, 20, 62, 138, 0.12, 0, 0.42);
}

const field = (random: () => number): Rooting => ({
	tufts: 6,
	apart: 0.85,
	under: 18,
	random,
});
/**
 * Procedural grass cluster pictures generated once at startup (no external assets), one layer of an
 * array texture each. A tile packs lighting and seasonal cues for one turf/weed archetype:
 * - R: blade brightness, root-to-tip AO (0.22..0.98), and subtle central vein contrast
 * - G: hue/dryness variation (0.25 lush young, 0.50 neutral, 0.85 dry straw)
 * - B: accent mask (0.00 grass blade, 0.56 fuzzy plume/foxtail spike, 0.92 flower head)
 *   Plumes, ears, flowers and their stalks lie behind the blades: out of season the shader takes them
 *   away, and they must leave no holes in what grows before them
 * - A: the silhouette. The blades come out of the ground in tufts, at uneven heights just above the
 *   bottom edge: rooted along the edge itself they would end in one dark straight line
 *
 * Colour is stored times its cover (A), so that the small copies for grass far off average the blades
 * and not the empty picture round them; the shader divides by A where it wants a blade's own value.
 *
 * Layers:
 * 0 dense meadow, 1 airy wild, 2 roadside verge, 3 susuki silver grass,
 * 4 spring dandelion, 5 foxtail, 6 broadleaf roadside weeds, 7 winter stubble,
 * and from FIRST_FLOWER (./flowers.ts) on, the flowers of the season's beds
 */
const painters: readonly Painter[] = [
	(ctx, r, m) => paintMeadow(ctx, r, field(m), 42, 118, 214, 0.14, 0, 0.44),
	(ctx, r, m) => paintMeadow(ctx, r, field(m), 36, 132, 232, 0.18, 18, 0.48),
	(ctx, r, m) => paintMeadow(ctx, r, field(m), 42, 86, 166, 0.1, 0, 0.38),
	paintSusuki,
	paintDandelion,
	paintFoxtail,
	paintRoadsideWeeds,
	(ctx, r, m) => {
		const rooting = { tufts: 4, under: 0, apart: 0.8, random: m };
		paintMeadow(ctx, r, rooting, 26, 48, 116, 0.85, 8, 0.8);
	},
	...flowerPainters,
];

/**
 * Builds the grass pictures, once per scene: `fine` picture elements to each of a tile's own, and of `layers`
 * only those, in that order.
 */
export function createGrassAtlas({
	fine = GRASS_FINE,
	layers = painters.map((_, layer) => layer),
}: { fine?: number; layers?: readonly number[] } = {}): DataArrayTexture {
	const canvas = document.createElement("canvas");
	const side = TILE * fine;
	canvas.width = side;
	canvas.height = side;
	const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
	const row = side * 4;
	const data = new Uint8Array(row * side * layers.length);
	layers.forEach((layer, place) => {
		ctx.clearRect(0, 0, side, side);
		ctx.save();
		ctx.scale(fine, fine);
		painters[layer]!(
			ctx,
			createRandom(4100 + layer * 97),
			createRandom(7300 + layer * 97),
		);
		ctx.restore();
		const picture = ctx.getImageData(0, 0, side, side).data;
		for (let y = 0; y < side; y++) {
			// The texture's first row is the foot of the grass.
			const to = (place * side + (side - 1 - y)) * row;
			for (let k = y * row, o = to; o < to + row; k += 4, o += 4) {
				const cover = picture[k + 3]!;
				// Most of a picture is empty.
				if (cover === 0) continue;
				data[o] = (picture[k]! * cover) / 255 + 0.5;
				data[o + 1] = (picture[k + 1]! * cover) / 255 + 0.5;
				data[o + 2] = (picture[k + 2]! * cover) / 255 + 0.5;
				data[o + 3] = cover;
			}
		}
	});
	const texture = new DataArrayTexture(data, side, side, layers.length);
	texture.format = RGBAFormat;
	texture.colorSpace = NoColorSpace;
	// Cards far off show their picture more than once, side by side.
	texture.wrapS = RepeatWrapping;
	texture.wrapT = ClampToEdgeWrapping;
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	// Short cards are squeezed far more upright than across: without this they blur into slabs.
	texture.anisotropy = 8;
	texture.needsUpdate = true;
	return texture;
}
