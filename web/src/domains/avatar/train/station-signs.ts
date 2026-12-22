import {
	CanvasTexture,
	ClampToEdgeWrapping,
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	RGBAFormat,
	type Texture,
	type WebGLRenderer,
} from "three";
import { common } from "../climate/glsl";

const ATLAS_SIZE = 1024;
const PAPER = "#e5e7e3";
const INK = "#1b2026";
const MUTED_INK = "#4f5964";

/** Station sign types stored in instance `aGrid.x`. */
export const SignType = {
	nameBoard: 0,
	pillarPlate: 1,
	departure: 2,
	wayfinding: 3,
	clock: 4,
	vending: 5,
	poster: 6,
} as const;

type StationTheme = {
	color: string;
	emblem: number;
	mainIds: readonly number[];
	kanaIds: readonly number[];
	prevIds: readonly number[];
	nextIds: readonly number[];
	codeBars: readonly number[];
	romajiBars: readonly number[];
};

const STATION_THEMES: readonly StationTheme[] = [
	{
		color: "#2b8055",
		emblem: 0,
		mainIds: [0, 3],
		kanaIds: [0, 2, 4, 1, 5],
		prevIds: [2, 5, 7],
		nextIds: [4, 1, 6],
		codeBars: [10, 14, 9],
		romajiBars: [20, 12, 16, 10, 14],
	},
	{
		color: "#29609c",
		emblem: 1,
		mainIds: [4, 7, 1],
		kanaIds: [3, 0, 5, 2, 4],
		prevIds: [6, 2, 8],
		nextIds: [5, 9, 3],
		codeBars: [12, 12, 11],
		romajiBars: [16, 14, 18, 12, 16],
	},
	{
		color: "#be6a2b",
		emblem: 2,
		mainIds: [5, 8, 2],
		kanaIds: [1, 4, 3, 0, 2],
		prevIds: [7, 4, 6],
		nextIds: [1, 8, 9],
		codeBars: [14, 10, 12],
		romajiBars: [22, 12, 14, 16, 12],
	},
	{
		color: "#3e7248",
		emblem: 3,
		mainIds: [6, 9, 0],
		kanaIds: [5, 1, 2, 4, 3],
		prevIds: [3, 8, 5],
		nextIds: [2, 6, 7],
		codeBars: [11, 13, 10],
		romajiBars: [18, 14, 12, 18, 10],
	},
];

type Stroke = readonly [number, number, number, number];
/** Balanced, non-readable abstract ideograph stroke layouts on a [-0.5, 0.5] square. */
const IDEOGRAPHS: readonly (readonly Stroke[])[] = [
	[
		[-0.36, -0.32, 0.36, -0.32],
		[0.0, -0.42, 0.0, 0.38],
		[-0.28, -0.02, 0.28, -0.02],
		[-0.24, -0.02, -0.38, 0.34],
		[0.2, -0.02, 0.38, 0.34],
	],
	[
		[-0.32, -0.36, 0.32, -0.36],
		[-0.32, -0.36, -0.32, 0.24],
		[0.32, -0.36, 0.32, 0.24],
		[-0.32, 0.24, 0.32, 0.24],
		[-0.24, -0.06, 0.24, -0.06],
		[-0.4, 0.4, 0.4, 0.4],
	],
	[
		[-0.36, -0.38, -0.26, -0.28],
		[-0.4, -0.06, -0.28, 0.02],
		[-0.36, 0.38, -0.26, 0.14],
		[-0.08, -0.36, 0.38, -0.36],
		[0.14, -0.36, 0.14, 0.38],
		[-0.1, 0.0, 0.36, 0.0],
		[-0.14, 0.38, 0.4, 0.38],
	],
	[
		[-0.38, -0.28, 0.38, -0.28],
		[-0.18, -0.42, -0.18, -0.1],
		[0.18, -0.42, 0.18, -0.1],
		[-0.32, 0.0, 0.32, 0.0],
		[-0.24, 0.0, -0.24, 0.38],
		[0.24, 0.0, 0.24, 0.38],
		[-0.24, 0.36, 0.24, 0.36],
	],
	[
		[0.0, -0.42, 0.0, -0.26],
		[-0.38, -0.24, 0.38, -0.24],
		[-0.38, -0.24, -0.38, 0.38],
		[0.06, -0.06, 0.36, -0.06],
		[-0.18, 0.12, 0.38, 0.12],
		[-0.14, -0.08, -0.14, 0.38],
		[-0.14, 0.38, 0.36, 0.38],
	],
	[
		[-0.36, -0.38, -0.08, -0.38],
		[-0.22, -0.38, -0.22, 0.36],
		[-0.38, 0.0, -0.06, 0.0],
		[0.08, -0.34, 0.38, -0.34],
		[0.08, -0.04, 0.38, -0.04],
		[0.23, -0.34, 0.23, 0.36],
		[0.04, 0.36, 0.4, 0.36],
	],
	[
		[-0.34, -0.34, 0.34, -0.34],
		[-0.34, -0.34, -0.16, 0.36],
		[0.34, -0.34, 0.16, 0.36],
		[-0.22, -0.04, 0.22, -0.04],
		[0.0, -0.42, 0.0, 0.36],
		[-0.38, 0.38, 0.38, 0.38],
	],
	[
		[-0.38, -0.36, 0.02, -0.36],
		[-0.18, -0.42, -0.18, 0.38],
		[-0.38, 0.16, 0.02, 0.06],
		[0.14, -0.36, 0.36, -0.1],
		[0.36, -0.36, 0.12, 0.34],
		[0.16, 0.14, 0.4, 0.38],
	],
	[
		[-0.32, -0.38, 0.32, -0.38],
		[-0.32, -0.38, -0.32, 0.02],
		[0.32, -0.38, 0.32, 0.02],
		[-0.32, -0.18, 0.32, -0.18],
		[-0.32, 0.02, 0.32, 0.02],
		[-0.36, 0.22, 0.36, 0.22],
		[-0.16, 0.22, -0.34, 0.4],
		[0.16, 0.22, 0.36, 0.4],
	],
	[
		[-0.08, -0.42, -0.26, -0.18],
		[-0.26, -0.18, 0.26, -0.18],
		[-0.38, 0.04, 0.38, 0.04],
		[0.0, -0.18, 0.0, 0.38],
		[-0.28, 0.24, -0.06, 0.38],
		[0.28, 0.24, 0.08, 0.38],
	],
];

function drawIdeograph(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	size: number,
	index: number,
	color: string,
	weight = 0.115,
) {
	const strokes = IDEOGRAPHS[Math.abs(index) % IDEOGRAPHS.length]!;
	ctx.save();
	ctx.strokeStyle = color;
	ctx.lineWidth = Math.max(1.6, size * weight);
	ctx.lineCap = "round";
	ctx.lineJoin = "round";
	for (const [x1, y1, x2, y2] of strokes) {
		ctx.beginPath();
		ctx.moveTo(cx + x1 * size, cy + y1 * size);
		ctx.lineTo(cx + x2 * size, cy + y2 * size);
		ctx.stroke();
	}
	ctx.restore();
}

function drawIdeographRow(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	size: number,
	gap: number,
	ids: readonly number[],
	color: string,
	weight = 0.115,
) {
	const span = ids.length * size + (ids.length - 1) * gap;
	const startX = cx - span / 2 + size / 2;
	for (let i = 0; i < ids.length; i++) {
		drawIdeograph(
			ctx,
			startX + i * (size + gap),
			cy,
			size,
			ids[i]!,
			color,
			weight,
		);
	}
}

/** Smooth curved abstract kana silhouettes for vertical pillar plates (non-readable). */
function drawKanaMark(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	size: number,
	index: number,
	color: string,
) {
	const s = size * 0.42;
	ctx.save();
	ctx.strokeStyle = color;
	ctx.lineWidth = Math.max(2, size * 0.12);
	ctx.lineCap = "round";
	ctx.lineJoin = "round";
	ctx.beginPath();
	switch (index % 6) {
		case 0:
			ctx.moveTo(cx - s * 0.85, cy - s * 0.45);
			ctx.quadraticCurveTo(cx, cy - s * 0.65, cx + s * 0.85, cy - s * 0.35);
			ctx.moveTo(cx, cy - s * 0.85);
			ctx.quadraticCurveTo(
				cx - s * 0.2,
				cy + s * 0.3,
				cx + s * 0.7,
				cy + s * 0.75,
			);
			break;
		case 1:
			ctx.moveTo(cx - s * 0.55, cy - s * 0.75);
			ctx.quadraticCurveTo(
				cx - s * 0.85,
				cy + s * 0.15,
				cx - s * 0.35,
				cy + s * 0.75,
			);
			ctx.moveTo(cx + s * 0.25, cy - s * 0.65);
			ctx.quadraticCurveTo(cx + s * 0.85, cy, cx + s * 0.3, cy + s * 0.65);
			break;
		case 2:
			ctx.moveTo(cx - s * 0.75, cy - s * 0.35);
			ctx.quadraticCurveTo(
				cx + s * 0.1,
				cy - s * 0.9,
				cx + s * 0.7,
				cy - s * 0.2,
			);
			ctx.quadraticCurveTo(
				cx + s * 0.75,
				cy + s * 0.65,
				cx - s * 0.25,
				cy + s * 0.75,
			);
			break;
		case 3:
			ctx.moveTo(cx - s * 0.65, cy - s * 0.7);
			ctx.lineTo(cx + s * 0.65, cy - s * 0.7);
			ctx.moveTo(cx, cy - s * 0.7);
			ctx.quadraticCurveTo(
				cx - s * 0.7,
				cy + s * 0.15,
				cx + s * 0.15,
				cy + s * 0.75,
			);
			ctx.quadraticCurveTo(
				cx + s * 0.85,
				cy + s * 0.25,
				cx + s * 0.55,
				cy - s * 0.2,
			);
			break;
		case 4:
			ctx.moveTo(cx - s * 0.75, cy - s * 0.55);
			ctx.quadraticCurveTo(
				cx + s * 0.1,
				cy - s * 0.45,
				cx + s * 0.65,
				cy - s * 0.65,
			);
			ctx.moveTo(cx - s * 0.6, cy + s * 0.05);
			ctx.quadraticCurveTo(cx, cy - s * 0.05, cx + s * 0.65, cy + s * 0.05);
			ctx.moveTo(cx + s * 0.1, cy - s * 0.85);
			ctx.quadraticCurveTo(
				cx + s * 0.2,
				cy + s * 0.45,
				cx - s * 0.45,
				cy + s * 0.75,
			);
			break;
		default:
			ctx.moveTo(cx - s * 0.55, cy - s * 0.75);
			ctx.quadraticCurveTo(
				cx + s * 0.55,
				cy - s * 0.45,
				cx - s * 0.35,
				cy + s * 0.1,
			);
			ctx.quadraticCurveTo(
				cx + s * 0.75,
				cy + s * 0.1,
				cx + s * 0.2,
				cy + s * 0.8,
			);
			break;
	}
	ctx.stroke();
	ctx.restore();
}

/** Crisp rounded horizontal capsule bars representing caption/furigana/romaji rhythm. */
function drawTextBars(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	widths: readonly number[],
	height: number,
	gap: number,
	color: string,
	align: "left" | "center" | "right" = "left",
) {
	const total =
		widths.reduce((sum, w) => sum + w, 0) +
		Math.max(0, widths.length - 1) * gap;
	let cx =
		align === "center" ? x - total / 2 : align === "right" ? x - total : x;
	const r = height / 2;
	ctx.fillStyle = color;
	for (const w of widths) {
		ctx.beginPath();
		ctx.roundRect(cx, y - r, w, height, r);
		ctx.fill();
		cx += w + gap;
	}
}

/** Glowing LED dot-matrix clusters representing abstract timetable/destination readouts. */
function drawLedPattern(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	count: number,
	cell: number,
	gap: number,
	color: string,
	seed: number,
) {
	const dot = Math.max(2, cell * 0.26);
	const pitch = (cell - dot) / 2;
	ctx.fillStyle = color;
	for (let i = 0; i < count; i++) {
		const bx = x + i * (cell + gap);
		for (let r = 0; r < 3; r++) {
			for (let c = 0; c < 3; c++) {
				const bit = ((i + 1) * 37 + r * 13 + c * 7 + seed * 19) % 11;
				if (bit > 3) {
					ctx.fillRect(bx + c * pitch, y - cell / 2 + r * pitch, dot, dot);
				}
			}
		}
	}
}

function drawTriangle(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	size: number,
	dir: -1 | 1,
	color: string,
) {
	ctx.fillStyle = color;
	ctx.beginPath();
	ctx.moveTo(x + dir * size * 0.55, y);
	ctx.lineTo(x - dir * size * 0.45, y - size * 0.55);
	ctx.lineTo(x - dir * size * 0.45, y + size * 0.55);
	ctx.closePath();
	ctx.fill();
}

function drawEmblem(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	size: number,
	kind: number,
	color: string,
) {
	ctx.save();
	ctx.fillStyle = color;
	ctx.strokeStyle = color;
	ctx.lineWidth = Math.max(2, size * 0.14);
	if (kind === 0) {
		ctx.beginPath();
		ctx.arc(cx, cy, size * 0.34, 0, Math.PI * 2);
		ctx.stroke();
	} else if (kind === 1) {
		ctx.fillRect(cx - size * 0.36, cy - size * 0.07, size * 0.72, size * 0.14);
		ctx.beginPath();
		ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
		ctx.fill();
	} else if (kind === 2) {
		ctx.beginPath();
		ctx.moveTo(cx, cy - size * 0.36);
		ctx.lineTo(cx + size * 0.36, cy);
		ctx.lineTo(cx, cy + size * 0.36);
		ctx.lineTo(cx - size * 0.36, cy);
		ctx.closePath();
		ctx.stroke();
	} else {
		ctx.fillRect(cx - size * 0.34, cy - size * 0.3, size * 0.68, size * 0.16);
		ctx.fillRect(cx - size * 0.22, cy + size * 0.08, size * 0.44, size * 0.2);
	}
	ctx.restore();
}

function drawNameBoard(
	ctx: CanvasRenderingContext2D,
	t: StationTheme,
	x: number,
	y: number,
) {
	const w = 512;
	const h = 160;
	ctx.fillStyle = PAPER;
	ctx.fillRect(x, y, w, h);
	ctx.strokeStyle = "#8a9198";
	ctx.lineWidth = 4;
	ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
	// Horizontal line-colour band with white center marker and geometric chevrons.
	const bandY = y + 98;
	const bandH = 26;
	ctx.fillStyle = t.color;
	ctx.fillRect(x + 4, bandY, w - 8, bandH);
	ctx.fillStyle = PAPER;
	ctx.fillRect(x + w / 2 - 42, bandY + 4, 84, bandH - 8);
	drawTriangle(ctx, x + 22, bandY + bandH / 2, 14, -1, PAPER);
	drawTriangle(ctx, x + w - 22, bandY + bandH / 2, 14, 1, PAPER);
	// Left geometric station badge (no letters or numbers).
	const bx = x + 126;
	const by = y + 24;
	ctx.fillStyle = t.color;
	ctx.fillRect(bx, by, 44, 52);
	ctx.fillStyle = PAPER;
	ctx.fillRect(bx + 4, by + 4, 36, 44);
	ctx.fillStyle = t.color;
	ctx.fillRect(bx + 8, by + 8, 28, 8);
	drawEmblem(ctx, bx + 22, by + 32, 22, t.emblem, INK);
	// Center abstract furigana bars and primary ideographs.
	drawTextBars(
		ctx,
		x + w / 2 + 24,
		y + 23,
		[14, 10, 16, 12, 10],
		5,
		5,
		MUTED_INK,
		"center",
	);
	drawIdeographRow(ctx, x + w / 2 + 24, y + 63, 38, 12, t.mainIds, INK, 0.13);
	drawTextBars(ctx, x + w / 2, y + 141, t.romajiBars, 6, 6, INK, "center");
	// Previous (left) and next (right) abstract station marks.
	drawIdeographRow(ctx, x + 52, y + 76, 16, 6, t.prevIds, MUTED_INK, 0.13);
	drawTextBars(ctx, x + 20, y + 141, t.codeBars, 4, 4, MUTED_INK, "left");
	drawIdeographRow(ctx, x + w - 52, y + 76, 16, 6, t.nextIds, MUTED_INK, 0.13);
	drawTextBars(
		ctx,
		x + w - 20,
		y + 141,
		[...t.codeBars].reverse(),
		4,
		4,
		MUTED_INK,
		"right",
	);
}

function drawPillarPlate(
	ctx: CanvasRenderingContext2D,
	t: StationTheme,
	x: number,
	y: number,
) {
	const w = 128;
	const h = 320;
	ctx.fillStyle = PAPER;
	ctx.fillRect(x, y, w, h);
	ctx.strokeStyle = "#7a828a";
	ctx.lineWidth = 4;
	ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
	// Colored header with geometric emblem (no letters).
	ctx.fillStyle = t.color;
	ctx.fillRect(x + 4, y + 4, w - 8, 52);
	drawEmblem(ctx, x + w / 2, y + 30, 30, t.emblem, PAPER);
	// Vertical column of graceful curved abstract kana marks.
	const step = 36;
	const startY = y + 92;
	for (let i = 0; i < t.kanaIds.length; i++) {
		drawKanaMark(ctx, x + w / 2, startY + i * step, 30, t.kanaIds[i]!, INK);
	}
	// Bottom line divider, compact abstract ideographs, and thin bar.
	ctx.fillStyle = t.color;
	ctx.fillRect(x + 14, y + 262, w - 28, 6);
	drawIdeographRow(
		ctx,
		x + w / 2,
		y + 285,
		18,
		6,
		t.mainIds.slice(0, 2),
		INK,
		0.13,
	);
	drawTextBars(ctx, x + w / 2, y + 306, t.codeBars, 4, 4, MUTED_INK, "center");
}

function drawDepartureBoard(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
) {
	const w = 512;
	const h = 160;
	ctx.fillStyle = "#121519";
	ctx.fillRect(x, y, w, h);
	// Top header strip with geometric badge and muted capsule bars.
	ctx.fillStyle = "#1d242d";
	ctx.fillRect(x, y, w, 34);
	ctx.fillStyle = "#2b8055";
	ctx.fillRect(x + 12, y + 6, 48, 22);
	ctx.fillStyle = PAPER;
	ctx.fillRect(x + 33, y + 10, 6, 14);
	drawTextBars(ctx, x + 76, y + 17, [38, 26, 48, 24], 6, 8, "#8c98a4", "left");
	ctx.fillStyle = "#232a33";
	ctx.fillRect(x + 10, y + 76, w - 20, 2);
	ctx.fillRect(x + 10, y + 120, w - 20, 2);
	// Row 1: Rapid glow badge + abstract amber time slots + green destination dots.
	ctx.fillStyle = "#d66832";
	ctx.fillRect(x + 14, y + 44, 72, 24);
	drawLedPattern(ctx, x + 28, y + 56, 2, 14, 12, "#f2efe6", 1);
	drawLedPattern(ctx, x + 104, y + 56, 2, 14, 4, "#e8a84a", 3);
	ctx.fillStyle = "#e8a84a";
	ctx.fillRect(x + 144, y + 50, 4, 4);
	ctx.fillRect(x + 144, y + 58, 4, 4);
	drawLedPattern(ctx, x + 154, y + 56, 2, 14, 4, "#e8a84a", 5);
	drawLedPattern(ctx, x + 206, y + 56, 6, 16, 8, "#62d48c", 2);
	drawLedPattern(ctx, x + 448, y + 56, 2, 14, 6, "#62d48c", 6);
	// Row 2: Local glow badge + abstract amber time slots + green destination dots.
	ctx.fillStyle = "#2e8b57";
	ctx.fillRect(x + 14, y + 86, 72, 24);
	drawLedPattern(ctx, x + 28, y + 98, 2, 14, 12, "#f2efe6", 4);
	drawLedPattern(ctx, x + 104, y + 98, 2, 14, 4, "#e8a84a", 7);
	ctx.fillStyle = "#e8a84a";
	ctx.fillRect(x + 144, y + 92, 4, 4);
	ctx.fillRect(x + 144, y + 100, 4, 4);
	drawLedPattern(ctx, x + 154, y + 98, 2, 14, 4, "#e8a84a", 9);
	drawLedPattern(ctx, x + 206, y + 98, 5, 16, 8, "#62d48c", 8);
	drawLedPattern(ctx, x + 448, y + 98, 2, 14, 6, "#62d48c", 11);
	// Bottom dim-amber ticker dot pattern.
	drawLedPattern(ctx, x + 98, y + 141, 14, 10, 12, "#cf9140", 13);
	// Subtle LED pitch grid overlay.
	ctx.fillStyle = "rgba(0,0,0,0.24)";
	for (let gy = y + 36; gy < y + h; gy += 4) ctx.fillRect(x, gy, w, 1);
	for (let gx = x; gx < x + w; gx += 4) ctx.fillRect(gx, y + 34, 1, h - 34);
}

function drawWayfinding(ctx: CanvasRenderingContext2D, x: number, y: number) {
	const w = 512;
	const h = 160;
	ctx.fillStyle = "#1f2630";
	ctx.fillRect(x, y, w, h);
	// Left yellow-accent exit block: upward arrow + stair pictogram + abstract title bars.
	ctx.fillStyle = "#d9aa2b";
	ctx.fillRect(x + 10, y + 12, 232, h - 24);
	ctx.strokeStyle = INK;
	ctx.lineWidth = 5;
	ctx.lineCap = "round";
	ctx.lineJoin = "round";
	ctx.beginPath();
	ctx.moveTo(x + 36, y + 72);
	ctx.lineTo(x + 36, y + 38);
	ctx.moveTo(x + 25, y + 50);
	ctx.lineTo(x + 36, y + 38);
	ctx.lineTo(x + 47, y + 50);
	ctx.stroke();
	ctx.beginPath();
	ctx.moveTo(x + 62, y + 70);
	ctx.lineTo(x + 76, y + 70);
	ctx.lineTo(x + 76, y + 58);
	ctx.lineTo(x + 90, y + 58);
	ctx.lineTo(x + 90, y + 46);
	ctx.lineTo(x + 104, y + 46);
	ctx.stroke();
	drawIdeographRow(ctx, x + 174, y + 56, 22, 8, [3, 6, 1], INK, 0.14);
	drawTextBars(ctx, x + 28, y + 112, [42, 28, 18, 44], 7, 8, INK, "left");
	// Right platform track block: geometric line badge + abstract destination strokes.
	ctx.fillStyle = "#2b8055";
	ctx.fillRect(x + 266, y + 30, 56, 56);
	ctx.fillStyle = PAPER;
	ctx.fillRect(x + 290, y + 40, 8, 36);
	drawIdeographRow(ctx, x + 384, y + 56, 24, 9, [4, 0, 7], PAPER, 0.14);
	drawTextBars(
		ctx,
		x + 268,
		y + 114,
		[34, 22, 48, 26, 30],
		7,
		8,
		"#cfd6dc",
		"left",
	);
}

function drawClockFace(ctx: CanvasRenderingContext2D, x: number, y: number) {
	const size = 256;
	const cx = x + size / 2;
	const cy = y + size / 2;
	ctx.fillStyle = "#22262b";
	ctx.fillRect(x, y, size, size);
	ctx.beginPath();
	ctx.arc(cx, cy, 118, 0, Math.PI * 2);
	ctx.fillStyle = "#3c424a";
	ctx.fill();
	ctx.beginPath();
	ctx.arc(cx, cy, 108, 0, Math.PI * 2);
	ctx.fillStyle = "#e4e5e0";
	ctx.fill();
	ctx.strokeStyle = "#adb2b6";
	ctx.lineWidth = 3;
	ctx.stroke();
	// 60 fine minute ticks and minimalist rectangular baton hour indices (no numerals).
	for (let i = 0; i < 60; i++) {
		const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
		const cardinal = i % 15 === 0;
		const hour = i % 5 === 0;
		const r0 = cardinal ? 74 : hour ? 82 : 95;
		const r1 = 102;
		ctx.beginPath();
		ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
		ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
		ctx.strokeStyle = INK;
		ctx.lineCap = "butt";
		ctx.lineWidth = cardinal ? 8 : hour ? 5 : 2;
		ctx.stroke();
	}
}

function drawVending(ctx: CanvasRenderingContext2D, x: number, y: number) {
	const w = 256;
	const h = 384;
	ctx.fillStyle = "#d9dbd7";
	ctx.fillRect(x, y, w, h);
	ctx.fillStyle = "#262c34";
	ctx.fillRect(x + 10, y + 12, w - 20, 224);
	ctx.fillStyle = "#e2e5df";
	ctx.fillRect(x + 16, y + 18, w - 32, 212);
	const cans = [
		"#2e7a48",
		"#58a060",
		"#3b5d8a",
		"#c85b3a",
		"#8c5a3c",
		"#2a3542",
		"#d6a438",
		"#c9cfd2",
	];
	for (let row = 0; row < 3; row++) {
		const ry = y + 26 + row * 68;
		ctx.fillStyle = "#cfd4cf";
		ctx.fillRect(x + 20, ry + 42, w - 40, 6);
		for (let col = 0; col < 7; col++) {
			const cx = x + 24 + col * 30;
			const ch = (row + col) % 2 === 0 ? 40 : 28;
			ctx.fillStyle = cans[(row * 5 + col) % cans.length]!;
			ctx.fillRect(cx + 3, ry + 42 - ch, 20, ch);
			ctx.fillStyle = "rgba(255,255,255,0.45)";
			ctx.fillRect(cx + 6, ry + 42 - ch + 5, 14, 7);
		}
		ctx.fillStyle = row === 2 ? "#b8443a" : "#2f6ea2";
		ctx.fillRect(x + 20, ry + 49, w - 40, 12);
		for (let col = 0; col < 7; col++) {
			ctx.fillStyle = "#2b3038";
			ctx.fillRect(x + 30 + col * 30, ry + 51, 14, 8);
		}
	}
	ctx.fillStyle = "rgba(255,255,255,0.16)";
	ctx.beginPath();
	ctx.moveTo(x + 42, y + 18);
	ctx.lineTo(x + 92, y + 18);
	ctx.lineTo(x + 28, y + 230);
	ctx.lineTo(x + 16, y + 230);
	ctx.closePath();
	ctx.fill();
	// Lower panel: IC reader, 3 tiny green LED segments (no price numerals), pickup flap.
	ctx.fillStyle = "#2a313a";
	ctx.fillRect(x + 144, y + 248, 86, 52);
	ctx.fillStyle = "#2e6ca4";
	ctx.fillRect(x + 154, y + 258, 32, 32);
	ctx.fillStyle = "#14181d";
	ctx.fillRect(x + 194, y + 258, 28, 12);
	drawTextBars(ctx, x + 198, y + 264, [5, 5, 5], 3, 2, "#5ad07f", "left");
	ctx.fillStyle = "#23282f";
	ctx.fillRect(x + 22, y + 312, w - 44, 52);
	ctx.fillStyle = "#363d46";
	ctx.fillRect(x + 28, y + 318, w - 56, 40);
	ctx.fillStyle = "#1a1e24";
	ctx.fillRect(x + 28, y + 344, w - 56, 14);
}

function drawPoster(
	ctx: CanvasRenderingContext2D,
	variant: number,
	x: number,
	y: number,
) {
	const w = 256;
	const h = 192;
	if (variant === 0) {
		ctx.fillStyle = "#24344e";
		ctx.fillRect(x, y, w, h);
		ctx.fillStyle = "#e3d6ad";
		ctx.beginPath();
		ctx.arc(x + 188, y + 54, 24, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#3f536e";
		ctx.beginPath();
		ctx.moveTo(x, y + 142);
		ctx.lineTo(x + 92, y + 72);
		ctx.lineTo(x + 178, y + 142);
		ctx.lineTo(x + 256, y + 96);
		ctx.lineTo(x + 256, y + 192);
		ctx.lineTo(x, y + 192);
		ctx.fill();
		drawTextBars(ctx, x + 22, y + 158, [56, 32, 40], 8, 8, "#d9d8d0", "left");
		drawTextBars(ctx, x + 22, y + 172, [28, 18, 24], 4, 6, "#a4b1bf", "left");
	} else if (variant === 1) {
		ctx.fillStyle = "#e2ddd2";
		ctx.fillRect(x, y, w, h);
		ctx.fillStyle = "#b5433b";
		ctx.fillRect(x + 24, y + 24, 74, 110);
		ctx.fillStyle = "#2f6b74";
		ctx.beginPath();
		ctx.arc(x + 132, y + 96, 42, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#c89634";
		ctx.fillRect(x + 80, y + 38, 108, 16);
		drawTextBars(ctx, x + 24, y + 160, [44, 28, 36], 8, 8, INK, "left");
		drawTextBars(ctx, x + 156, y + 160, [26, 16, 28], 5, 6, MUTED_INK, "left");
	} else if (variant === 2) {
		ctx.fillStyle = "#e1decb";
		ctx.fillRect(x, y, w, h);
		ctx.fillStyle = "#52704b";
		ctx.fillRect(x, y, w / 2 - 8, h);
		ctx.fillStyle = "#c8b58f";
		ctx.beginPath();
		ctx.arc(x + 124, y + 86, 40, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#486540";
		ctx.beginPath();
		ctx.arc(x + 124, y + 86, 29, 0, Math.PI * 2);
		ctx.fill();
		drawTextBars(ctx, x + w / 2, y + 160, [48, 24, 52], 7, 8, INK, "center");
	} else {
		ctx.fillStyle = "#316d88";
		ctx.fillRect(x, y, w, h);
		ctx.fillStyle = "#d9c89d";
		ctx.beginPath();
		ctx.arc(x + 196, y + 52, 22, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#4f96a8";
		ctx.fillRect(x, y + 100, w, 92);
		ctx.fillStyle = "#dce5e7";
		ctx.fillRect(x, y + 114, w, 6);
		ctx.fillStyle = "#1f4d66";
		ctx.fillRect(x, y + 132, w, 60);
		drawTextBars(ctx, x + 22, y + 155, [48, 30, 38], 8, 8, "#e2e5e1", "left");
		drawTextBars(ctx, x + 22, y + 171, [26, 18, 32], 4, 6, "#a4c2cf", "left");
	}
	ctx.strokeStyle = "#8a9299";
	ctx.lineWidth = 6;
	ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
}

/** Builds a shared 1024×1024 CanvasTexture containing abstracted Japanese station signage. */
export function createStationSignAtlas(renderer: WebGLRenderer): Texture {
	if (typeof document === "undefined") {
		const tex = new DataTexture(
			new Uint8Array([220, 220, 215, 255]),
			1,
			1,
			RGBAFormat,
		);
		tex.needsUpdate = true;
		return tex;
	}
	const canvas = document.createElement("canvas");
	canvas.width = ATLAS_SIZE;
	canvas.height = ATLAS_SIZE;
	const ctx = canvas.getContext("2d");
	if (!ctx) {
		const tex = new DataTexture(
			new Uint8Array([220, 220, 215, 255]),
			1,
			1,
			RGBAFormat,
		);
		tex.needsUpdate = true;
		return tex;
	}
	ctx.fillStyle = "#22272e";
	ctx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
	for (let i = 0; i < 4; i++) {
		const t = STATION_THEMES[i]!;
		drawNameBoard(ctx, t, (i % 2) * 512, Math.floor(i / 2) * 160);
		drawPillarPlate(ctx, t, i * 128, 320);
		drawPoster(ctx, i, 512 + (i % 2) * 256, 640 + Math.floor(i / 2) * 192);
	}
	drawDepartureBoard(ctx, 512, 320);
	drawWayfinding(ctx, 512, 480);
	drawClockFace(ctx, 0, 640);
	drawVending(ctx, 256, 640);
	const texture = new CanvasTexture(canvas);
	texture.flipY = true;
	texture.wrapS = ClampToEdgeWrapping;
	texture.wrapT = ClampToEdgeWrapping;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.magFilter = LinearFilter;
	texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
	texture.needsUpdate = true;
	return texture;
}

export const stationSignVertex = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aSize;
attribute vec4 aLook;
attribute vec4 aGrid;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vLook;
varying vec4 vGrid;
void main() {
	vec3 local = position * aSize.xyz;
	vec3 n = normalize(normal / aSize.xyz);
	float c = cos(aAt.w);
	float s = sin(aAt.w);
	local.xy = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
	n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
	vec4 world = modelMatrix * vec4(local + aAt.xyz, 1.0);
	vLocal = local;
	vNormal = n;
	vWorld = world.xyz;
	vSize = aSize;
	vLook = aLook;
	vGrid = aGrid;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const stationSignFragment = /* glsl */ `
${common}
uniform sampler2D uAtlas;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vLook;
varying vec4 vGrid;

float segDist(vec2 p, vec2 a, vec2 b) {
	vec2 pa = p - a;
	vec2 ba = b - a;
	float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
	return length(pa - ba * h);
}

vec4 atlasRect(float type, float variant) {
	float v = floor(clamp(variant, 0.0, 3.0) + 0.5);
	if (type < 0.5) {
		float col = mod(v, 2.0);
		float row = floor(v / 2.0);
		return vec4(col * 512.0, row * 160.0, 512.0, 160.0);
	}
	if (type < 1.5) return vec4(v * 128.0, 320.0, 128.0, 320.0);
	if (type < 2.5) return vec4(512.0, 320.0, 512.0, 160.0);
	if (type < 3.5) return vec4(512.0, 480.0, 512.0, 160.0);
	if (type < 4.5) return vec4(0.0, 640.0, 256.0, 256.0);
	if (type < 5.5) return vec4(256.0, 640.0, 256.0, 384.0);
	float pc = mod(v, 2.0);
	float pr = floor(v / 2.0);
	return vec4(512.0 + pc * 256.0, 640.0 + pr * 192.0, 256.0, 192.0);
}

void main() {
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / max(dist, 1e-4);
	float sun = max(dot(n, uSunDir), 0.0) * uSunStrength;
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
	vec3 light = ambient + uSunColour * sun * 0.65;
	vec3 housing = vLook.rgb * light;

	if (abs(n.z) < 0.5) {
		gl_FragColor = vec4(fogged(housing, dist, view), 1.0);
		return;
	}
	float type = floor(vGrid.x + 0.5);
	float variant = floor(vGrid.y + 0.5);
	float glow = vGrid.z;
	vec2 uv = vec2(vLocal.x / max(vSize.x, 0.01) + 0.5, vLocal.y / max(vSize.y, 0.01));
	if (n.z < 0.0) uv.x = 1.0 - uv.x;

	bool isClock = type > 3.5 && type < 4.5;
	bool isVending = type > 4.5 && type < 5.5;
	float bx = isClock || isVending ? 0.0 : 0.016;
	float by = isClock || isVending ? 0.0 : 0.032;
	if (uv.x < bx || uv.x > 1.0 - bx || uv.y < by || uv.y > 1.0 - by) {
		gl_FragColor = vec4(fogged(housing, dist, view), 1.0);
		return;
	}
	vec2 inner = (uv - vec2(bx, by)) / max(vec2(1.0 - 2.0 * bx, 1.0 - 2.0 * by), vec2(0.01));
	vec4 rect = atlasRect(type, variant);
	float pad = 1.0 / 1024.0;
	vec2 u0 = vec2(rect.x / 1024.0 + pad, 1.0 - (rect.y + rect.w) / 1024.0 + pad);
	vec2 u1 = vec2((rect.x + rect.z) / 1024.0 - pad, 1.0 - rect.y / 1024.0 - pad);
	vec3 tex = texture2D(uAtlas, mix(u0, u1, clamp(inner, 0.0, 1.0))).rgb;

	if (isClock) {
		vec2 cp = inner - 0.5;
		float secs = uClock + 9.0 * 60.0 + 10.0 * 3600.0;
		float minA = mod(secs / 3600.0, 1.0) * 6.2831853;
		float hrA = mod(secs / 43200.0, 1.0) * 6.2831853;
		float secA = mod(secs / 60.0, 1.0) * 6.2831853;
		float dHr = segDist(cp, vec2(0.0), vec2(sin(hrA), cos(hrA)) * 0.23);
		float dMin = segDist(cp, vec2(0.0), vec2(sin(minA), cos(minA)) * 0.34);
		float dSec = segDist(cp, -vec2(sin(secA), cos(secA)) * 0.06, vec2(sin(secA), cos(secA)) * 0.37);
		float hand = max(1.0 - smoothstep(0.014, 0.021, dHr), 1.0 - smoothstep(0.009, 0.015, dMin));
		tex = mix(tex, vec3(0.09, 0.1, 0.12), hand);
		tex = mix(tex, vec3(0.72, 0.18, 0.16), 1.0 - smoothstep(0.004, 0.008, dSec));
		tex = mix(tex, vec3(0.14, 0.15, 0.17), 1.0 - smoothstep(0.018, 0.026, length(cp)));
	}

	bool isLed = type > 1.5 && type < 2.5;
	vec3 col;
	if (isLed) {
		float luma = dot(tex, vec3(0.333));
		float emit = smoothstep(0.12, 0.35, luma);
		col = mix(tex * light * 0.85, tex * mix(0.88, 0.94, uNight), emit);
	} else {
		float litGlow = glow * (isVending ? step(0.38, inner.y) : 1.0);
		vec3 diffuse = tex * (ambient + uSunColour * sun * 0.55);
		vec3 backlit = tex * mix(0.34, 0.88, uNight) * litGlow;
		col = clamp(diffuse * (1.0 - 0.32 * litGlow * uNight) + backlit * 0.68, 0.0, 0.92);
	}
	gl_FragColor = vec4(fogged(col, dist, view), 1.0);
}
`;
