import {
	CanvasTexture,
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	NoColorSpace,
	RGBAFormat,
} from "three";
import { createRandom } from "../backdrop-gl";

/**
 * Procedural 4x2 grass cluster atlas generated once at startup (no external assets).
 * Each 256x256 tile packs lighting and seasonal cues for one turf/weed archetype:
 * - R: blade brightness, root-to-tip AO (0.22..0.98), and subtle central vein contrast
 * - G: hue/dryness variation (0.25 lush young, 0.50 neutral, 0.85 dry straw)
 * - B: accent mask (0.00 grass blade, 0.56 fuzzy plume/foxtail spike, 0.92 flower head)
 * - A: mipmap-safe opaque silhouette anchored past the bottom edge so roots never float
 *
 * Tile layout (row 0 = top half, row 1 = bottom half):
 * 0 dense meadow, 1 airy wild, 2 roadside verge, 3 susuki silver grass,
 * 4 spring dandelion, 5 foxtail, 6 broadleaf roadside weeds, 7 winter stubble
 */
export const GRASS_COLS = 4;
export const GRASS_ROWS = 2;
const TILE = 256;

const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const pack = (r: number, g: number, b: number, a = 1) =>
	`rgba(${clampByte(r * 255)},${clampByte(g * 255)},${clampByte(b * 255)},${a})`;

type Ctx = CanvasRenderingContext2D;

/** Draws a curved, tapering grass blade polygon anchored below y=TILE so roots stay grounded. */
function drawBlade(
	ctx: Ctx,
	x0: number,
	h: number,
	wBase: number,
	lean: number,
	bend: number,
	hueG: number,
	aoBase: number,
	accentB = 0,
	yBase = TILE + 6,
) {
	const steps = 6;
	const left: [number, number][] = [];
	const right: [number, number][] = [];
	for (let i = 0; i <= steps; i++) {
		const t = i / steps;
		const px = x0 + lean * t + bend * t * t;
		const py = yBase - h * t + Math.abs(bend) * t * t * t * 0.14;
		const w = wBase * (1 - 0.86 * t ** 1.35);
		left.push([px - w * 0.5, py]);
		right.push([px + w * 0.5, py]);
	}
	const tipX = x0 + lean + bend;
	const tipY = yBase - h + Math.abs(bend) * 0.14;
	const grad = ctx.createLinearGradient(x0, yBase, tipX, tipY);
	grad.addColorStop(0, pack(aoBase * 0.55, hueG, accentB, 1));
	grad.addColorStop(0.38, pack(aoBase * 0.84, hueG, accentB, 1));
	grad.addColorStop(1, pack(Math.min(0.98, aoBase * 1.18), hueG, accentB, 1));
	ctx.fillStyle = grad;
	ctx.beginPath();
	ctx.moveTo(left[0]![0], left[0]![1]);
	for (let i = 1; i <= steps; i++) ctx.lineTo(left[i]![0], left[i]![1]);
	for (let i = steps; i >= 0; i--) ctx.lineTo(right[i]![0], right[i]![1]);
	ctx.closePath();
	ctx.fill();
	// Subtle bright central rib for crisp close-up texture.
	ctx.strokeStyle = pack(Math.min(0.98, aoBase * 1.24), hueG, accentB, 0.35);
	ctx.lineWidth = Math.max(0.8, wBase * 0.16);
	ctx.beginPath();
	ctx.moveTo(x0, yBase);
	ctx.quadraticCurveTo(x0 + lean * 0.5, yBase - h * 0.5, tipX, tipY + 6);
	ctx.stroke();
}

/** Draws a broad ovate/lobed leaf radiating from the root base. */
function drawBroadLeaf(
	ctx: Ctx,
	x0: number,
	y0: number,
	angle: number,
	len: number,
	wide: number,
	hueG: number,
	ao: number,
	toothed: boolean,
) {
	ctx.save();
	ctx.translate(x0, y0);
	ctx.rotate(angle);
	const grad = ctx.createLinearGradient(0, 0, 0, -len);
	grad.addColorStop(0, pack(ao * 0.58, hueG, 0, 1));
	grad.addColorStop(1, pack(Math.min(0.96, ao * 1.08), hueG, 0, 1));
	ctx.fillStyle = grad;
	ctx.beginPath();
	ctx.moveTo(-wide * 0.18, 4);
	const segs = toothed ? 7 : 5;
	for (let i = 1; i <= segs; i++) {
		const t = i / segs;
		const env = Math.sin(Math.PI * t ** 0.78);
		const tooth = toothed && i < segs && i % 2 === 1 ? 0.62 : 1.0;
		ctx.lineTo(-wide * 0.5 * env * tooth, -len * t);
	}
	ctx.lineTo(0, -len - 4);
	for (let i = segs; i >= 1; i--) {
		const t = i / segs;
		const env = Math.sin(Math.PI * t ** 0.78);
		const tooth = toothed && i < segs && i % 2 === 1 ? 0.62 : 1.0;
		ctx.lineTo(wide * 0.5 * env * tooth, -len * t);
	}
	ctx.lineTo(wide * 0.18, 4);
	ctx.closePath();
	ctx.fill();
	ctx.restore();
}

/** Draws a delicate feathery plume / foxtail spike packed into B ≈ 0.56..0.58. */
function drawSpike(
	ctx: Ctx,
	random: () => number,
	x0: number,
	h: number,
	lean: number,
	bend: number,
	headLen: number,
	headWide: number,
	accentB: number,
	feathery = false,
) {
	drawBlade(ctx, x0, h, 3.2, lean, bend, 0.52, 0.78, 0);
	const topX = x0 + lean + bend;
	const topY = TILE + 6 - h + Math.abs(bend) * 0.14;
	const dx = lean + 2 * bend;
	const dy = -h;
	const ang = Math.atan2(dy, dx) + Math.PI / 2;
	ctx.save();
	ctx.translate(topX, topY);
	ctx.rotate(ang);
	const count = feathery ? 28 : 22;
	for (let i = 0; i < count; i++) {
		const t = i / (count - 1);
		const env = Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08));
		const y = t * headLen;
		const ao = 0.72 + 0.24 * (1 - Math.abs(t - 0.45));
		ctx.fillStyle = pack(ao, 0.5 + (random() - 0.5) * 0.1, accentB, 1);
		if (feathery) {
			const side = i % 2 === 0 ? 1 : -1;
			const len = headWide * env * (0.65 + random() * 0.55);
			ctx.strokeStyle = ctx.fillStyle;
			ctx.lineWidth = 1.6 + random() * 1.1;
			ctx.beginPath();
			ctx.moveTo(0, y);
			ctx.quadraticCurveTo(
				side * len * 0.55,
				y - 3 + random() * 6,
				side * len,
				y - 10 + random() * 4,
			);
			ctx.stroke();
		} else {
			const w = headWide * env * (0.5 + random() * 0.45);
			ctx.beginPath();
			ctx.ellipse(
				(random() - 0.5) * headWide * 0.25,
				y,
				Math.max(1.8, w * 0.42),
				Math.max(2.2, 3.5 + env * 3.5),
				(random() - 0.5) * 0.4,
				0,
				Math.PI * 2,
			);
			ctx.fill();
		}
	}
	ctx.restore();
}

/** Draws a round flower / daisy cluster packed into B ≈ 0.90..0.92. */
function drawFlowerHead(
	ctx: Ctx,
	random: () => number,
	cx: number,
	cy: number,
	r: number,
	accentB: number,
) {
	const petals = 10;
	for (let i = 0; i < petals; i++) {
		const a = (i / petals) * Math.PI * 2 + random() * 0.2;
		const px = cx + Math.cos(a) * r * 0.58;
		const py = cy + Math.sin(a) * r * 0.58;
		ctx.fillStyle = pack(0.88 + random() * 0.1, 0.5, accentB, 1);
		ctx.beginPath();
		ctx.ellipse(px, py, r * 0.44, r * 0.24, a, 0, Math.PI * 2);
		ctx.fill();
	}
	ctx.fillStyle = pack(0.72, 0.48, accentB, 1);
	ctx.beginPath();
	ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2);
	ctx.fill();
}

function paintMeadow(
	ctx: Ctx,
	random: () => number,
	count: number,
	hMin: number,
	hMax: number,
	dryShare: number,
	leanBias = 0,
	baseHue = 0.45,
) {
	for (let i = 0; i < count; i++) {
		const u = (i + random() * 0.85) / count;
		const x = 18 + u * (TILE - 36);
		const h = hMin + random() * (hMax - hMin);
		const w = 6 + random() * 6.5;
		const spread = (u - 0.5) * 72 + leanBias;
		const bend = spread * (0.45 + random() * 0.7) + (random() - 0.5) * 38;
		const isDry = random() < dryShare;
		const hueG = isDry
			? 0.78 + random() * 0.16
			: baseHue + (random() - 0.5) * 0.26;
		const ao = 0.48 + (i / count) * 0.34 + random() * 0.1;
		drawBlade(ctx, x, h, w, spread * 0.4, bend, hueG, Math.min(0.95, ao));
	}
}

function paintSusuki(ctx: Ctx, random: () => number) {
	paintMeadow(ctx, random, 22, 118, 226, 0.2, 12, 0.48);
	for (let i = 0; i < 4; i++) {
		const x = 68 + i * 38 + (random() - 0.5) * 16;
		const lean = (i - 1.5) * 18 + (random() - 0.5) * 16;
		const bend = lean * 1.1 + (random() - 0.5) * 28;
		drawSpike(
			ctx,
			random,
			x,
			216 + random() * 28,
			lean,
			bend,
			64,
			16,
			0.56,
			true,
		);
	}
}

function paintDandelion(ctx: Ctx, random: () => number) {
	for (let i = 0; i < 6; i++) {
		const ang = -1.05 + (i / 5) * 2.1 + (random() - 0.5) * 0.16;
		drawBroadLeaf(
			ctx,
			TILE * 0.5 + (random() - 0.5) * 36,
			TILE + 4,
			ang,
			74 + random() * 34,
			24 + random() * 10,
			0.38,
			0.72 + random() * 0.16,
			true,
		);
	}
	paintMeadow(ctx, random, 14, 70, 146, 0.08, 0, 0.34);
	for (let i = 0; i < 4; i++) {
		const x = 62 + i * 44 + (random() - 0.5) * 14;
		const h = 112 + random() * 64;
		const lean = (i - 1.5) * 14 + (random() - 0.5) * 18;
		drawBlade(ctx, x, h, 4.5, lean, lean * 0.4, 0.36, 0.78);
		drawFlowerHead(
			ctx,
			random,
			x + lean * 1.4,
			TILE + 6 - h,
			14 + random() * 5,
			0.92,
		);
	}
}

function paintFoxtail(ctx: Ctx, random: () => number) {
	paintMeadow(ctx, random, 18, 96, 182, 0.16, 0, 0.48);
	for (let i = 0; i < 4; i++) {
		const x = 64 + i * 42 + (random() - 0.5) * 16;
		const lean = (i - 1.5) * 16 + (random() - 0.5) * 14;
		drawSpike(
			ctx,
			random,
			x,
			188 + random() * 34,
			lean,
			lean * 1.25,
			38,
			12,
			0.58,
			false,
		);
	}
}

function paintRoadsideWeeds(ctx: Ctx, random: () => number) {
	for (let i = 0; i < 7; i++) {
		const ang = -1.1 + (i / 6) * 2.2 + (random() - 0.5) * 0.14;
		drawBroadLeaf(
			ctx,
			TILE * 0.5 + (random() - 0.5) * 58,
			TILE + 4,
			ang,
			80 + random() * 44,
			28 + random() * 14,
			0.42 + (random() - 0.5) * 0.1,
			0.7 + random() * 0.18,
			i % 2 === 1,
		);
	}
	paintMeadow(ctx, random, 16, 62, 138, 0.12, 0, 0.42);
	for (let i = 0; i < 3; i++) {
		const x = 76 + i * 52 + (random() - 0.5) * 16;
		const h = 116 + random() * 48;
		const lean = (i - 1) * 18 + (random() - 0.5) * 14;
		drawBlade(ctx, x, h, 4.0, lean, lean * 0.35, 0.42, 0.78);
		drawFlowerHead(
			ctx,
			random,
			x + lean * 1.35,
			TILE + 6 - h,
			10 + random() * 4,
			0.9,
		);
	}
}

const painters: readonly ((ctx: Ctx, random: () => number) => void)[] = [
	(ctx, r) => paintMeadow(ctx, r, 26, 118, 214, 0.14, 0, 0.44),
	(ctx, r) => paintMeadow(ctx, r, 22, 132, 232, 0.18, 18, 0.48),
	(ctx, r) => paintMeadow(ctx, r, 26, 86, 166, 0.1, 0, 0.38),
	paintSusuki,
	paintDandelion,
	paintFoxtail,
	paintRoadsideWeeds,
	(ctx, r) => paintMeadow(ctx, r, 20, 48, 116, 0.85, 8, 0.8),
];

/** Builds the shared 1024x512 procedural grass atlas texture once per walk scene. */
export function createGrassAtlas(): CanvasTexture | DataTexture {
	if (typeof document === "undefined") {
		const tex = new DataTexture(
			new Uint8Array([180, 128, 0, 255]),
			1,
			1,
			RGBAFormat,
		);
		tex.needsUpdate = true;
		return tex;
	}
	const canvas = document.createElement("canvas");
	canvas.width = TILE * GRASS_COLS;
	canvas.height = TILE * GRASS_ROWS;
	const ctx = canvas.getContext("2d")!;
	ctx.clearRect(0, 0, canvas.width, canvas.height);

	for (let i = 0; i < painters.length; i++) {
		const col = i % GRASS_COLS;
		const row = Math.floor(i / GRASS_COLS);
		const random = createRandom(4100 + i * 97);
		ctx.save();
		ctx.beginPath();
		ctx.rect(col * TILE, row * TILE, TILE, TILE);
		ctx.clip();
		ctx.translate(col * TILE, row * TILE);
		painters[i]!(ctx, random);
		ctx.restore();
	}

	const texture = new CanvasTexture(canvas);
	texture.colorSpace = NoColorSpace;
	texture.wrapS = texture.wrapT = 1001; // ClampToEdgeWrapping
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.needsUpdate = true;
	return texture;
}
