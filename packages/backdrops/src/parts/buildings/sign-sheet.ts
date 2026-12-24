import { createRandom } from "../backdrop-gl";
import { drawMark } from "../marks";

/**
 * The designs of the town's signs, drawn once on one sheet (./sign-glsl.ts paints with it): red is
 * what is written, dots nobody can read (../marks.ts); green is the bands and the emblems; blue is
 * a picture's tone. The colours are each sign's own, so one design serves many shops.
 */
export const SHEET = [2048, 1024] as const;
/** Where a design lies on the sheet, in pixels from its upper left corner. */
export type Design = readonly [x: number, y: number, w: number, h: number];

const row = (
	count: number,
	x: number,
	y: number,
	w: number,
	h: number,
): Design[] => Array.from({ length: count }, (_, i) => [x + i * w, y, w, h]);
const kinds = {
	/** Faces of the signs that stand out from a wall: tall ones and short ones. */
	tall: row(16, 0, 0, 128, 256),
	short: row(8, 0, 256, 128, 160),
	/** Boards along a wall: those five times as long as high, and those eight times. */
	board: [...row(3, 0, 416, 320, 64), ...row(3, 1024, 448, 320, 64)],
	long: [...row(2, 1024, 320, 512, 64), ...row(2, 1024, 384, 512, 64)],
	/** What is stuck on windows, one to a pane. */
	mark: row(16, 1024, 256, 64, 64),
	/** With a picture, for the hoardings on roofs. */
	hoarding: [...row(3, 0, 512, 576, 256), ...row(3, 0, 768, 576, 256)],
	/** Cloths that hang down a wall. */
	banner: row(4, 1728, 512, 64, 512),
};
export type DesignKind = keyof typeof kinds;
/** Every design, and which of them are of each kind. */
export const designs: Design[] = Object.values(kinds).flat();
export const designsOf = Object.fromEntries(
	Object.entries(kinds).map(([kind, list]) => [
		kind,
		list.map((design) => designs.indexOf(design)),
	]),
) as Record<DesignKind, number[]>;

type C = CanvasRenderingContext2D;
type Roll = () => number;
/** Added to what is there already, so the three do not wipe one another out. */
const INK = "#f00";
const BAND = "#0f0";
const tone = (v: number) => `rgb(0,0,${Math.round(v * 255)})`;
const TAU = Math.PI * 2;

/** Marks in a line from (x, y), `along` it one after another. */
function marks(
	g: C,
	x: number,
	y: number,
	size: number,
	count: number,
	roll: Roll,
	down = false,
) {
	for (let i = 0; i < count; i++)
		drawMark(
			g,
			down ? x : x + (i - (count - 1) / 2) * size,
			down ? y + (i - (count - 1) / 2) * size * 0.96 : y,
			size,
			roll(),
			INK,
		);
}
function path(g: C, style: string, points: readonly (readonly number[])[]) {
	g.fillStyle = style;
	g.beginPath();
	for (const [i, [x, y]] of points.entries())
		if (i) g.lineTo(x!, y!);
		else g.moveTo(x!, y!);
	g.closePath();
	g.fill();
}
function disc(g: C, style: string, x: number, y: number, r: number) {
	g.fillStyle = style;
	g.beginPath();
	g.arc(x, y, r, 0, TAU);
	g.fill();
}
function ring(
	g: C,
	style: string,
	x: number,
	y: number,
	r: number,
	thick: number,
) {
	g.strokeStyle = style;
	g.lineWidth = thick;
	g.beginPath();
	g.arc(x, y, r, 0, TAU);
	g.stroke();
}
function bar(
	g: C,
	style: string,
	x: number,
	y: number,
	w: number,
	h: number,
	round = 0,
) {
	g.fillStyle = style;
	g.beginPath();
	g.roundRect(x, y, w, h, round);
	g.fill();
}

/** A shop's emblem about (x, y), `s` from edge to edge: made up, and like no real one. */
function emblem(g: C, i: number, x: number, y: number, s: number) {
	const r = s / 2;
	switch (i % 10) {
		case 0:
			ring(g, BAND, x, y, r * 0.76, r * 0.36);
			break;
		case 1:
			disc(g, BAND, x - r * 0.3, y, r * 0.52);
			ring(g, BAND, x + r * 0.42, y, r * 0.42, r * 0.2);
			break;
		case 2:
			path(g, BAND, [
				[x, y - r],
				[x + r, y],
				[x, y + r],
				[x - r, y],
			]);
			break;
		case 3:
			for (const k of [-1, 0, 1])
				bar(g, BAND, x + k * r * 0.62 - r * 0.2, y - r, r * 0.4, s, r * 0.2);
			break;
		case 4:
			// Two leaves on a stalk.
			for (const side of [-1, 1]) {
				g.fillStyle = BAND;
				g.beginPath();
				g.moveTo(x, y + r * 0.5);
				g.quadraticCurveTo(
					x + side * r * 0.1,
					y - r,
					x + side * r,
					y - r * 0.6,
				);
				g.quadraticCurveTo(x + side * r, y + r * 0.4, x, y + r * 0.5);
				g.fill();
			}
			bar(g, BAND, x - r * 0.07, y + r * 0.4, r * 0.14, r * 0.6);
			break;
		case 5:
			path(g, BAND, [
				[x - r, y + r * 0.7],
				[x - r * 0.25, y - r * 0.8],
				[x + r * 0.15, y - r * 0.05],
				[x + r * 0.45, y - r * 0.45],
				[x + r, y + r * 0.7],
			]);
			break;
		case 6:
			// Waves.
			g.strokeStyle = BAND;
			g.lineWidth = r * 0.24;
			for (const k of [-0.6, 0, 0.6]) {
				g.beginPath();
				for (let a = 0; a <= 16; a++)
					g.lineTo(
						x - r + (a / 16) * s,
						y + k * r + Math.sin((a / 16) * TAU * 1.5) * r * 0.16,
					);
				g.stroke();
			}
			break;
		case 7:
			bar(g, BAND, x - r * 0.3, y - r, r * 0.6, s);
			bar(g, BAND, x - r, y - r * 0.3, r * 0.7, r * 0.6);
			bar(g, BAND, x + r * 0.3, y - r * 0.3, r * 0.7, r * 0.6);
			break;
		case 8:
			for (let k = 0; k < 5; k++) {
				const a = (k / 5) * TAU - Math.PI / 2;
				disc(
					g,
					BAND,
					x + Math.cos(a) * r * 0.6,
					y + Math.sin(a) * r * 0.6,
					r * 0.36,
				);
			}
			break;
		default:
			bar(g, BAND, x - r * 0.9, y - r * 0.5, r * 1.3, r * 1.1, r * 0.3);
			ring(g, BAND, x + r * 0.45, y, r * 0.3, r * 0.2);
			bar(g, BAND, x - r * 0.9, y + r * 0.74, r * 1.6, r * 0.16);
	}
}

/** The face of one shop on a sign that stands out from the wall, in six ways to lay it out. */
function face(g: C, i: number, [x, y, w, h]: Design, roll: Roll) {
	const mid = x + w / 2;
	const tall = h > w * 1.5;
	const big = tall ? 74 : 62;
	switch (i % 6) {
		case 0:
			emblem(g, i, mid, y + 46, 62);
			marks(
				g,
				mid,
				y + (tall ? 142 : 112),
				big * 0.9,
				tall ? 2 : 1,
				roll,
				true,
			);
			marks(g, mid, y + h - 20, 22, 5, roll);
			break;
		case 1:
			// A band across the top with the trade on it.
			bar(g, BAND, x, y, w, h * 0.3);
			marks(g, mid, y + h * 0.15, 36, 3, roll);
			marks(g, mid, y + h * (tall ? 0.6 : 0.62), big, tall ? 2 : 1, roll, true);
			marks(g, mid, y + h - 14, 17, 6, roll);
			break;
		case 2:
			// Two columns, the name large and what it sells small.
			marks(g, x + 46, y + h / 2, tall ? 72 : 58, tall ? 3 : 2, roll, true);
			marks(g, x + 102, y + h / 2, 30, tall ? 7 : 4, roll, true);
			bar(g, BAND, x + 82, y + 14, 5, h - 28);
			break;
		case 3:
			bar(g, BAND, x, y + h * 0.66, w, h * 0.34);
			emblem(g, i + 3, mid, y + h * 0.32, tall ? 92 : 72);
			marks(g, mid, y + h * 0.83, 40, 3, roll);
			if (tall) marks(g, mid, y + h * 0.59, 20, 5, roll);
			break;
		case 4:
			path(g, BAND, [
				[x, y],
				[x + w, y],
				[x + w, y + h * 0.2],
				[x, y + h * 0.42],
			]);
			marks(g, mid, y + h * 0.13, 28, 3, roll);
			marks(g, mid, y + h * 0.62, tall ? 88 : 62, 1, roll);
			marks(g, mid, y + h * 0.86, 28, 4, roll);
			break;
		default:
			// The band down one side, the marks beside it.
			bar(g, BAND, x, y, w * 0.24, h);
			marks(g, x + w * 0.6, y + h * 0.42, big, tall ? 2 : 1, roll, true);
			emblem(g, i + 1, x + w * 0.6, y + h - (tall ? 50 : 34), tall ? 50 : 36);
			marks(g, x + w * 0.12, y + h / 2, 20, tall ? 9 : 5, roll, true);
	}
}

/** A board along a wall: an emblem or a band at one end, the name, and a small line. */
function board(g: C, i: number, [x, y, w, h]: Design, roll: Roll) {
	const mid = y + h / 2;
	const long = w > h * 6;
	switch (i % 4) {
		case 0:
			emblem(g, i + 2, x + 38, mid, 42);
			marks(g, x + w * 0.46, mid - 6, 42, long ? 7 : 4, roll);
			marks(g, x + w * 0.46, y + h - 11, 13, long ? 18 : 10, roll);
			marks(g, x + w - (long ? 66 : 34), mid, 20, long ? 5 : 2, roll);
			break;
		case 1:
			bar(g, BAND, x, y, w * 0.26, h);
			marks(g, x + w * 0.13, mid, 26, long ? 4 : 2, roll);
			marks(g, x + w * 0.62, mid, 46, long ? 7 : 4, roll);
			break;
		case 2:
			bar(g, BAND, x, y + h - 14, w, 14);
			marks(g, x + w * 0.4, mid - 7, 44, long ? 8 : 4, roll);
			marks(g, x + w * 0.84, mid - 7, 19, long ? 6 : 3, roll);
			break;
		default:
			marks(g, x + w * 0.5, mid, 40, long ? 8 : 4, roll);
			for (const end of [30, w - 30]) emblem(g, i, x + end, mid, 34);
			marks(g, x + w * 0.5, y + 8, 11, long ? 20 : 12, roll);
	}
}

const shine = (g: C, from: number, to: number, stops: readonly number[]) => {
	const fade = g.createLinearGradient(from, 0, to, 0);
	stops.forEach((v, i) => fade.addColorStop(i / (stops.length - 1), tone(v)));
	return fade as unknown as string;
};
/** Six pictures for the hoardings, `s` high about (x, y). */
const pictures: ((g: C, x: number, y: number, s: number) => void)[] = [
	// A bottle and a glass.
	(g, x, y, s) => {
		const u = s / 10;
		const glass = shine(g, x - 2.6 * u, x + 0.4 * u, [0.35, 0.95, 0.6, 0.4]);
		bar(g, glass, x - 1.7 * u, y - 4.7 * u, 1.2 * u, 3 * u, u * 0.2);
		bar(g, glass, x - 2.6 * u, y - 2 * u, 3 * u, 6.5 * u, u * 0.6);
		bar(g, BAND, x - 2.6 * u, y - 0.4 * u, 3 * u, 2.6 * u);
		path(g, shine(g, x + u, x + 3.4 * u, [0.4, 1, 0.55]), [
			[x + 1.1 * u, y + 0.6 * u],
			[x + 3.5 * u, y + 0.6 * u],
			[x + 3.1 * u, y + 4.5 * u],
			[x + 1.5 * u, y + 4.5 * u],
		]);
	},
	// A bowl with steam over it.
	(g, x, y, s) => {
		const u = s / 10;
		g.strokeStyle = tone(0.75);
		g.lineCap = "round";
		for (const k of [-1.6, 0, 1.6]) {
			g.lineWidth = u * 0.5;
			g.beginPath();
			for (let a = 0; a <= 12; a++)
				g.lineTo(
					x + k * u + Math.sin((a / 12) * TAU) * u * 0.5,
					y - 0.9 * u - (a / 12) * 3.4 * u,
				);
			g.stroke();
		}
		g.fillStyle = shine(g, x - 4 * u, x + 4 * u, [0.4, 0.95, 0.7, 0.45]);
		g.beginPath();
		g.moveTo(x - 4.2 * u, y);
		g.lineTo(x + 4.2 * u, y);
		g.quadraticCurveTo(x + 3.6 * u, y + 4 * u, x + 1.6 * u, y + 4.2 * u);
		g.lineTo(x - 1.6 * u, y + 4.2 * u);
		g.quadraticCurveTo(x - 3.6 * u, y + 4 * u, x - 4.2 * u, y);
		g.fill();
		bar(g, BAND, x - 3.9 * u, y + 0.7 * u, 7.8 * u, 0.7 * u);
		g.lineCap = "butt";
	},
	// Mountains and the sun.
	(g, x, y, s) => {
		const u = s / 10;
		disc(g, BAND, x + 2 * u, y - 2.4 * u, 1.7 * u);
		path(g, tone(0.5), [
			[x - 5.4 * u, y + 4.6 * u],
			[x - 1.6 * u, y - 2.8 * u],
			[x + 2.4 * u, y + 4.6 * u],
		]);
		path(g, tone(0.45), [
			[x - 2.7 * u, y - 0.7 * u],
			[x - 1.6 * u, y - 2.8 * u],
			[x - 0.5 * u, y - 0.7 * u],
			[x - 1.2 * u, y - 0.1 * u],
			[x - 1.7 * u, y - 0.8 * u],
			[x - 2.2 * u, y - 0.1 * u],
		]);
		path(g, tone(0.3), [
			[x + 0.6 * u, y + 1.4 * u],
			[x + 2.6 * u, y - 0.4 * u],
			[x + 5.4 * u, y + 4.6 * u],
			[x + 2.4 * u, y + 4.6 * u],
		]);
	},
	// Spectacles.
	(g, x, y, s) => {
		const u = s / 10;
		for (const side of [-1, 1]) {
			disc(g, tone(0.62), x + side * 2.6 * u, y, 1.9 * u);
			ring(g, BAND, x + side * 2.6 * u, y, 2.1 * u, 0.7 * u);
			path(g, tone(0.38), [
				[x + side * 2.6 * u - 1.1 * u, y + 0.9 * u],
				[x + side * 2.6 * u + 0.5 * u, y - 1.3 * u],
				[x + side * 2.6 * u + 1.1 * u, y - 1 * u],
				[x + side * 2.6 * u - 0.6 * u, y + 1.3 * u],
			]);
		}
		bar(g, BAND, x - 0.7 * u, y - 0.6 * u, 1.4 * u, 0.6 * u);
	},
	// Two fruits on one stalk.
	(g, x, y, s) => {
		const u = s / 10;
		for (const [dx, dy, r] of [
			[-1.7, 1.6, 2.5],
			[1.9, 0.9, 2.3],
		] as const) {
			const fade = g.createRadialGradient(
				x + (dx - 0.8) * u,
				y + (dy - 0.9) * u,
				0,
				x + dx * u,
				y + dy * u,
				r * u,
			);
			fade.addColorStop(0, tone(1));
			fade.addColorStop(0.45, tone(0.6));
			fade.addColorStop(1, tone(0.42));
			disc(g, fade as unknown as string, x + dx * u, y + dy * u, r * u);
		}
		emblem(g, 4, x + 0.2 * u, y - 3 * u, 3.6 * u);
	},
	// A house under a tree's crown.
	(g, x, y, s) => {
		const u = s / 10;
		disc(g, tone(0.45), x + 2.6 * u, y - 1.2 * u, 2.4 * u);
		bar(g, tone(0.4), x + 2.4 * u, y + 1.2 * u, 0.5 * u, 3 * u);
		path(g, BAND, [
			[x - 4.6 * u, y - 0.2 * u],
			[x - 1.4 * u, y - 3.2 * u],
			[x + 1.8 * u, y - 0.2 * u],
		]);
		bar(g, tone(0.95), x - 3.8 * u, y - 0.2 * u, 4.8 * u, 4.4 * u);
		bar(g, BAND, x - 0.9 * u, y + 1.6 * u, 1.3 * u, 2.6 * u);
	},
];

/** A hoarding's picture on one side and what it says on the other. */
function hoarding(g: C, i: number, [x, y, w, h]: Design, roll: Roll) {
	pictures[i]!(g, x + w * 0.24, y + h * 0.5, h * 0.82);
	const mid = x + w * 0.7;
	const wide = w * 0.52;
	if (i % 3 === 0) {
		marks(g, mid, y + h * 0.32, 88, 3, roll);
		bar(g, BAND, mid - wide / 2, y + h * 0.56, wide, 12);
		marks(g, mid, y + h * 0.75, 38, 7, roll);
	} else if (i % 3 === 1) {
		marks(g, mid, y + h * 0.2, 34, 7, roll);
		marks(g, mid, y + h * 0.52, 112, 2, roll);
		bar(g, BAND, mid - wide / 2, y + h * 0.78, wide, 42, 8);
		marks(g, mid, y + h * 0.78 + 21, 34, 6, roll);
	} else {
		bar(g, BAND, x + w * 0.46, y, w * 0.54, h * 0.3);
		marks(g, x + w * 0.73, y + h * 0.15, 48, 5, roll);
		marks(g, x + w * 0.73, y + h * 0.56, 76, 3, roll);
		marks(g, x + w * 0.73, y + h * 0.85, 26, 10, roll);
	}
}

/** One of the marks a row of windows is stuck with. */
function sticker(g: C, i: number, [x, y, w, h]: Design, roll: Roll) {
	if (i % 4 === 3) emblem(g, i, x + w / 2, y + h / 2, w * 0.74);
	else {
		marks(g, x + w / 2, y + h * 0.42, 50, 1, roll);
		marks(g, x + w / 2, y + h * 0.88, 12, 4, roll);
	}
}
function banner(g: C, i: number, [x, y, w, h]: Design, roll: Roll) {
	if (i % 2) bar(g, BAND, x, y, w, h * 0.16);
	else emblem(g, i + 2, x + w / 2, y + 44, 40);
	marks(g, x + w / 2, y + h * 0.52, 46, 7, roll, true);
	marks(g, x + w / 2, y + h * 0.9, 18, 3, roll);
	if (i > 1) bar(g, BAND, x, y + h - 22, w, 22);
}

const draws: Record<DesignKind, typeof face> = {
	tall: face,
	short: (g, i, at, roll) => face(g, i + 2, at, roll),
	board,
	long: (g, i, at, roll) => board(g, i + 1, at, roll),
	mark: sticker,
	hoarding,
	banner,
};
/** Draws every design, each within its own place. */
export function drawSigns(g: CanvasRenderingContext2D) {
	g.fillStyle = "#000";
	g.fillRect(0, 0, ...SHEET);
	g.globalCompositeOperation = "lighter";
	for (const kind of Object.keys(kinds) as DesignKind[])
		kinds[kind].forEach((at, i) => {
			g.save();
			g.beginPath();
			g.rect(...at);
			g.clip();
			draws[kind](g, i, at, createRandom(at[0] * 7 + at[1] * 13 + 5));
			g.restore();
		});
}
