import {
	CanvasTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	NoColorSpace,
} from "three";
import { createRandom } from "../backdrop-gl";

/**
 * Procedural 4x2 foliage atlas generated once at startup (no external assets).
 * Each 256x256 tile packs lighting and material cues for one tree species:
 * - R: leaf brightness, vein detail and within-spray AO (0.40..1.0)
 * - G: subtle warm/cool leaf hue shift (0.0..1.0, 0.5 neutral)
 * - B: upward snow mask (0.2..1.0); twig pixels use B <= 0.04 so the shader paints them as bark
 * - A: crisp silhouette alpha with dappled skylight gaps
 *
 * Species tile layout (row 0 = top half, row 1 = bottom half):
 * 0 broad, 1 cedar, 2 cherry, 3 pine, 4 bamboo, 5 maple, 6 birch, 7 ginkgo
 */
export const LEAF_COLS = 4;
export const LEAF_ROWS = 2;
const TILE = 256;

const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const pack = (r: number, g: number, b: number, a = 1) =>
	`rgba(${clampByte(r * 255)},${clampByte(g * 255)},${clampByte(b * 255)},${a})`;
const leafColor = (ao: number, hue: number, snowBias: number) =>
	pack(ao, hue, Math.max(0.18, snowBias), 1);
const twigColor = (ao = 0.55) => pack(ao, 0.5, 0.02, 1);

type Ctx = CanvasRenderingContext2D;

function drawTwig(
	ctx: Ctx,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	w0: number,
	w1: number,
) {
	const dx = x1 - x0;
	const dy = y1 - y0;
	const len = Math.hypot(dx, dy) || 1;
	const nx = -dy / len;
	const ny = dx / len;
	ctx.fillStyle = twigColor(0.54);
	ctx.beginPath();
	ctx.moveTo(x0 + nx * w0 * 0.5, y0 + ny * w0 * 0.5);
	ctx.lineTo(x1 + nx * w1 * 0.5, y1 + ny * w1 * 0.5);
	ctx.lineTo(x1 - nx * w1 * 0.5, y1 - ny * w1 * 0.5);
	ctx.lineTo(x0 - nx * w0 * 0.5, y0 - ny * w0 * 0.5);
	ctx.closePath();
	ctx.fill();
}

function drawBranchingTwigs(
	ctx: Ctx,
	random: () => number,
	cx: number,
	cy: number,
	arms: number,
	reach: number,
	thick: number,
) {
	for (let i = 0; i < arms; i++) {
		const ang = (i / arms) * Math.PI * 2 + (random() - 0.5) * 0.45;
		const len = reach * (0.65 + random() * 0.35);
		const mx = cx + Math.cos(ang) * len * 0.5;
		const my = cy + Math.sin(ang) * len * 0.5;
		const ex = cx + Math.cos(ang + (random() - 0.5) * 0.25) * len;
		const ey = cy + Math.sin(ang + (random() - 0.5) * 0.25) * len;
		drawTwig(ctx, cx, cy, mx, my, thick, thick * 0.65);
		drawTwig(ctx, mx, my, ex, ey, thick * 0.65, thick * 0.3);
		const sideAng = ang + (random() < 0.5 ? -1 : 1) * (0.55 + random() * 0.4);
		const sx = mx + Math.cos(sideAng) * len * 0.48;
		const sy = my + Math.sin(sideAng) * len * 0.48;
		drawTwig(ctx, mx, my, sx, sy, thick * 0.5, thick * 0.25);
	}
}

/** 0: Broadleaf — overlapping serrated ovate leaves radiating from Y twigs. */
function paintBroad(ctx: Ctx, random: () => number) {
	const c = TILE / 2;
	drawBranchingTwigs(ctx, random, c, c, 5, 86, 5);
	const leaves = 58;
	for (let i = 0; i < leaves; i++) {
		const layer = i / leaves;
		const rad = Math.sqrt(random()) * 84;
		const theta = random() * Math.PI * 2;
		const x = c + Math.cos(theta) * rad;
		const y = c + Math.sin(theta) * rad;
		const rot = theta + (random() - 0.5) * 1.1;
		const len = 24 + random() * 20;
		const wid = len * (0.48 + random() * 0.22);
		const ao = 0.42 + 0.54 * layer * (0.7 + 0.3 * (rad / 84));
		const hue = 0.2 + random() * 0.6;
		const snow = 0.38 + 0.55 * (1 - y / TILE) * (0.5 + 0.5 * layer);
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(rot);
		ctx.fillStyle = leafColor(ao, hue, snow);
		ctx.beginPath();
		ctx.moveTo(-len * 0.45, 0);
		ctx.quadraticCurveTo(-len * 0.05, -wid * 0.65, len * 0.55, 0);
		ctx.quadraticCurveTo(-len * 0.05, wid * 0.65, -len * 0.45, 0);
		ctx.fill();
		// Midrib vein highlight/shadow
		ctx.strokeStyle = leafColor(Math.min(1, ao + 0.09), hue, snow);
		ctx.lineWidth = 1.4;
		ctx.beginPath();
		ctx.moveTo(-len * 0.38, 0);
		ctx.lineTo(len * 0.42, 0);
		ctx.stroke();
		ctx.restore();
	}
}

/** 1: Cedar / Hinoki — dense feathery drooping scale-leaf sprays. */
function paintCedar(ctx: Ctx, random: () => number) {
	const c = TILE / 2;
	drawBranchingTwigs(ctx, random, c, c + 12, 5, 88, 4.5);
	const fronds = 42;
	for (let i = 0; i < fronds; i++) {
		const layer = i / fronds;
		const rad = Math.sqrt(random()) * 76;
		const theta = random() * Math.PI * 2;
		const x = c + Math.cos(theta) * rad;
		const y = c + Math.sin(theta) * rad;
		const rot = theta + (random() - 0.5) * 0.9;
		const len = 34 + random() * 26;
		const ao = 0.4 + 0.55 * layer;
		const hue = 0.25 + random() * 0.5;
		const snow = 0.32 + 0.62 * (1 - y / TILE) * (0.45 + 0.55 * layer);
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(rot);
		ctx.strokeStyle = leafColor(ao * 0.9, hue, snow);
		ctx.lineWidth = 2.6;
		ctx.beginPath();
		ctx.moveTo(-len * 0.4, 0);
		ctx.lineTo(len * 0.5, 0);
		ctx.stroke();
		ctx.fillStyle = leafColor(ao, hue, snow);
		const pairs = 8;
		for (let p = 0; p < pairs; p++) {
			const t = p / (pairs - 1);
			const px = -len * 0.35 + t * len * 0.85;
			const size = (1 - t * 0.55) * 14 + 4;
			for (const s of [-1, 1]) {
				ctx.beginPath();
				ctx.moveTo(px, 0);
				ctx.quadraticCurveTo(
					px + size * 0.45,
					s * size * 0.72,
					px + size * 0.95,
					s * size * 0.22,
				);
				ctx.quadraticCurveTo(px + size * 0.3, s * size * 0.12, px, 0);
				ctx.fill();
			}
		}
		ctx.restore();
	}
}

/** 2: Cherry — tight five-petal blossom clusters (also reads cleanly as summer leaves). */
function paintCherry(ctx: Ctx, random: () => number) {
	const c = TILE / 2;
	drawBranchingTwigs(ctx, random, c, c, 6, 84, 4);
	const clusters = 24;
	for (let i = 0; i < clusters; i++) {
		const layer = i / clusters;
		const rad = Math.sqrt(random()) * 82;
		const theta = random() * Math.PI * 2;
		const x = c + Math.cos(theta) * rad;
		const y = c + Math.sin(theta) * rad;
		const baseAo = 0.48 + 0.48 * layer;
		const snow = 0.36 + 0.56 * (1 - y / TILE);
		// Slight darker calyx/shadow back leaf behind each cluster
		const flowers = 2 + Math.floor(random() * 2);
		for (let f = 0; f < flowers; f++) {
			const fx = x + (random() - 0.5) * 20;
			const fy = y + (random() - 0.5) * 20;
			const pr = 9 + random() * 6.5;
			const rot0 = random() * Math.PI * 2;
			const hue = 0.2 + random() * 0.65;
			const ao = Math.min(1, baseAo + (random() - 0.3) * 0.12);
			ctx.save();
			ctx.translate(fx, fy);
			ctx.rotate(rot0);
			ctx.fillStyle = leafColor(ao, hue, snow);
			for (let k = 0; k < 5; k++) {
				ctx.rotate((Math.PI * 2) / 5);
				ctx.beginPath();
				ctx.ellipse(pr * 0.62, 0, pr * 0.56, pr * 0.42, 0, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.fillStyle = leafColor(Math.max(0.38, ao - 0.2), 0.72, snow);
			ctx.beginPath();
			ctx.arc(0, 0, pr * 0.22, 0, Math.PI * 2);
			ctx.fill();
			ctx.restore();
		}
	}
}

/** 3: Pine — radiating tufts of fine curved pine needles. */
function paintPine(ctx: Ctx, random: () => number) {
	const c = TILE / 2;
	drawBranchingTwigs(ctx, random, c, c + 6, 5, 80, 5.5);
	const tufts = 15;
	for (let i = 0; i < tufts; i++) {
		const layer = i / tufts;
		const rad = i < 2 ? random() * 26 : 26 + random() * 54;
		const theta = (i / tufts) * Math.PI * 2 + (random() - 0.5) * 0.6;
		const x = c + Math.cos(theta) * rad;
		const y = c + Math.sin(theta) * rad;
		const needles = 22 + Math.floor(random() * 10);
		const aoBase = 0.42 + 0.5 * layer;
		const snow = 0.34 + 0.6 * (1 - y / TILE);
		// Solid dark core so the rosette stays grounded at distance.
		ctx.fillStyle = leafColor(aoBase * 0.72, 0.4, snow);
		ctx.beginPath();
		ctx.arc(x, y, 8, 0, Math.PI * 2);
		ctx.fill();
		for (let n = 0; n < needles; n++) {
			const ang = (n / needles) * Math.PI * 2 + (random() - 0.5) * 0.22;
			const len = 22 + random() * 22;
			const ao = Math.min(1, aoBase + random() * 0.16);
			const hue = 0.25 + random() * 0.5;
			ctx.strokeStyle = leafColor(ao, hue, snow);
			ctx.lineWidth = 2.6 + random() * 1.4;
			ctx.lineCap = "round";
			ctx.beginPath();
			ctx.moveTo(x, y);
			ctx.quadraticCurveTo(
				x + Math.cos(ang + 0.08) * len * 0.55,
				y + Math.sin(ang + 0.08) * len * 0.55,
				x + Math.cos(ang) * len,
				y + Math.sin(ang) * len,
			);
			ctx.stroke();
		}
	}
}

/**
 * 4: Bamboo — hanging sprays: thin twigs from the top, each ending in a loose hand of four to six
 * long, narrow leaves that droop down and a little out. Drawn the right way up for upright cards
 * (the top of the tile is up).
 */
function paintBamboo(ctx: Ctx, random: () => number) {
	const sprays = 12;
	for (let i = 0; i < sprays; i++) {
		const layer = i / sprays;
		const x = 48 + random() * 160;
		const y = 34 + random() * 120;
		const lean = (random() - 0.5) * 0.9;
		drawTwig(
			ctx,
			x - lean * 40 + (random() - 0.5) * 24,
			Math.max(4, y - 34 - random() * 26),
			x,
			y,
			2.2,
			1.3,
		);
		const count = 4 + Math.floor(random() * 3);
		const aoBase = 0.46 + 0.48 * layer;
		for (let k = 0; k < count; k++) {
			// Straight down is π/2 here; the hand fans about ±0.55 rad round its own lean.
			const spread = (k / (count - 1) - 0.5) * 1.1 + (random() - 0.5) * 0.18;
			const ang = Math.PI * 0.5 + lean + spread;
			const len = 52 + random() * 30;
			const wid = 4.2 + random() * 2;
			const bend = (random() - 0.5) * 8 + spread * 10;
			const hue = 0.25 + random() * 0.5;
			const snow = 0.28 + 0.4 * (1 - y / TILE);
			ctx.save();
			ctx.translate(x, y);
			ctx.rotate(ang);
			ctx.fillStyle = leafColor(
				Math.min(1, aoBase + random() * 0.14),
				hue,
				snow,
			);
			ctx.beginPath();
			ctx.moveTo(0, 0);
			ctx.quadraticCurveTo(len * 0.34, -wid + bend * 0.4, len, bend);
			ctx.quadraticCurveTo(len * 0.38, wid + bend * 0.4, 0, 0);
			ctx.fill();
			ctx.restore();
		}
	}
}

/** 5: Maple — delicate palmate 7-lobed momiji leaves fanning across thin twigs. */
function paintMaple(ctx: Ctx, random: () => number) {
	const c = TILE / 2;
	drawBranchingTwigs(ctx, random, c, c, 6, 88, 3.5);
	const leaves = 46;
	for (let i = 0; i < leaves; i++) {
		const layer = i / leaves;
		const rad = Math.sqrt(random()) * 84;
		const theta = random() * Math.PI * 2;
		const x = c + Math.cos(theta) * rad;
		const y = c + Math.sin(theta) * rad;
		const r = 18 + random() * 14;
		const ao = 0.42 + 0.55 * layer;
		const hue = 0.15 + random() * 0.72;
		const snow = 0.34 + 0.56 * (1 - y / TILE);
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(random() * Math.PI * 2);
		ctx.fillStyle = leafColor(ao, hue, snow);
		ctx.beginPath();
		const lobes = 7;
		for (let l = 0; l < lobes; l++) {
			const ang =
				-Math.PI * 0.85 + (l / (lobes - 1)) * Math.PI * 1.7 - Math.PI * 0.5;
			const lobeLen = r * (1 - Math.abs(l - 3) * 0.15);
			const nextAng = ang + 0.25;
			const prevAng = ang - 0.25;
			if (l === 0) ctx.moveTo(0, 0);
			ctx.lineTo(
				Math.cos(prevAng) * lobeLen * 0.42,
				Math.sin(prevAng) * lobeLen * 0.42,
			);
			ctx.lineTo(Math.cos(ang) * lobeLen, Math.sin(ang) * lobeLen);
			ctx.lineTo(
				Math.cos(nextAng) * lobeLen * 0.42,
				Math.sin(nextAng) * lobeLen * 0.42,
			);
		}
		ctx.closePath();
		ctx.fill();
		ctx.restore();
	}
}

/** 6: Birch — airy small diamond-ovate leaves suspended along fine pendulous twigs. */
function paintBirch(ctx: Ctx, random: () => number) {
	const c = TILE / 2;
	drawBranchingTwigs(ctx, random, c, c, 6, 86, 3.0);
	const leaves = 52;
	for (let i = 0; i < leaves; i++) {
		const layer = i / leaves;
		const rad = Math.sqrt(random()) * 86;
		const theta = random() * Math.PI * 2;
		const x = c + Math.cos(theta) * rad;
		const y = c + Math.sin(theta) * rad;
		const len = 18 + random() * 14;
		const wid = len * 0.62;
		const ao = 0.48 + 0.5 * layer;
		const hue = 0.2 + random() * 0.6;
		const snow = 0.3 + 0.52 * (1 - y / TILE);
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(random() * Math.PI * 2);
		ctx.fillStyle = leafColor(ao, hue, snow);
		ctx.beginPath();
		ctx.moveTo(-len * 0.4, 0);
		ctx.lineTo(0, -wid * 0.55);
		ctx.lineTo(len * 0.6, 0);
		ctx.lineTo(0, wid * 0.55);
		ctx.closePath();
		ctx.fill();
		ctx.restore();
	}
}

/** 7: Ginkgo — iconic notched fan-shaped leaves clustered on short spurs. */
function paintGinkgo(ctx: Ctx, random: () => number) {
	const c = TILE / 2;
	drawBranchingTwigs(ctx, random, c, c + 6, 5, 82, 4.5);
	const leaves = 46;
	for (let i = 0; i < leaves; i++) {
		const layer = i / leaves;
		const rad = Math.sqrt(random()) * 82;
		const theta = random() * Math.PI * 2;
		const x = c + Math.cos(theta) * rad;
		const y = c + Math.sin(theta) * rad;
		const r = 21 + random() * 13;
		const ao = 0.44 + 0.53 * layer;
		const hue = 0.2 + random() * 0.6;
		const snow = 0.36 + 0.54 * (1 - y / TILE);
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(theta + (random() - 0.5) * 0.9 - Math.PI * 0.5);
		ctx.fillStyle = leafColor(ao, hue, snow);
		ctx.beginPath();
		ctx.moveTo(0, 0);
		ctx.arc(0, 0, r, -Math.PI * 0.85, -Math.PI * 0.53);
		ctx.lineTo(0, -r * 0.68);
		ctx.arc(0, 0, r, -Math.PI * 0.47, -Math.PI * 0.15);
		ctx.closePath();
		ctx.fill();
		ctx.strokeStyle = leafColor(Math.min(1, ao + 0.08), hue, snow);
		ctx.lineWidth = 1.1;
		ctx.beginPath();
		ctx.moveTo(0, 0);
		ctx.lineTo(-r * 0.32, -r * 0.78);
		ctx.moveTo(0, 0);
		ctx.lineTo(r * 0.32, -r * 0.78);
		ctx.stroke();
		ctx.restore();
	}
}

const painters = [
	paintBroad,
	paintCedar,
	paintCherry,
	paintPine,
	paintBamboo,
	paintMaple,
	paintBirch,
	paintGinkgo,
];

/** Builds the shared 1024x512 procedural foliage atlas texture once at runtime. */
export function createLeafAtlas(): CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = TILE * LEAF_COLS;
	canvas.height = TILE * LEAF_ROWS;
	const ctx = canvas.getContext("2d")!;
	ctx.clearRect(0, 0, canvas.width, canvas.height);

	painters.forEach((paint, species) => {
		const col = species % LEAF_COLS;
		const row = Math.floor(species / LEAF_COLS);
		const random = createRandom(0x202612 + species * 997);
		ctx.save();
		ctx.beginPath();
		ctx.rect(col * TILE, row * TILE, TILE, TILE);
		ctx.clip();
		ctx.translate(col * TILE, row * TILE);
		paint(ctx, random);
		ctx.restore();
	});

	const texture = new CanvasTexture(canvas);
	texture.colorSpace = NoColorSpace;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.magFilter = LinearFilter;
	texture.generateMipmaps = true;
	texture.flipY = true;
	texture.needsUpdate = true;
	return texture;
}
