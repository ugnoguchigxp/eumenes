import { DEATH, dx, dy, type Grid, H, STONE, VISIBLE, W, cell } from "./engine";
import type { Piece, Player } from "./match";

/** Drawing of a side's tank on a canvas. Colours are the game's own (the tank is dark in both themes). */
const FILL: readonly string[] = [
	"",
	"#ff5a6e",
	"#3fd17f",
	"#4b8bff",
	"#ffc93c",
	"#b578ff",
];
const LIGHT: readonly string[] = [
	"",
	"#ff9aa6",
	"#8cefb4",
	"#93b9ff",
	"#ffe28f",
	"#d6b3ff",
];
const DARK: readonly string[] = [
	"",
	"#a3202f",
	"#14713a",
	"#1f4fb0",
	"#a37500",
	"#6a32b8",
];
const TANK: readonly string[] = ["#0b141c", "#0e1922"];
/** Part of the hidden row shown above the top, in cells. */
export const TOP = 0.6;
const rowY = (y: number, cs: number) => (y - 1 + TOP) * cs;

export const boardSize = (cs: number) => ({
	width: cs * W,
	height: cs * (VISIBLE + TOP),
});

function rounded(
	c: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
) {
	c.beginPath();
	if (c.roundRect) c.roundRect(x, y, w, h, r);
	else c.rect(x, y, w, h);
}

/** Each colour has its own mark, so drops are told apart without colour. */
function mark(
	c: CanvasRenderingContext2D,
	v: number,
	x: number,
	y: number,
	s: number,
) {
	c.fillStyle = DARK[v] ?? "#000";
	c.strokeStyle = DARK[v] ?? "#000";
	c.lineWidth = s * 0.16;
	c.beginPath();
	if (v === 1) {
		c.arc(x, y, s * 0.42, 0, Math.PI * 2);
		c.stroke();
		return;
	}
	if (v === 2) {
		c.moveTo(x, y - s * 0.5);
		c.lineTo(x + s * 0.5, y + s * 0.4);
		c.lineTo(x - s * 0.5, y + s * 0.4);
	} else if (v === 3) c.rect(x - s * 0.4, y - s * 0.4, s * 0.8, s * 0.8);
	else if (v === 4) {
		c.moveTo(x, y - s * 0.55);
		c.lineTo(x + s * 0.5, y);
		c.lineTo(x, y + s * 0.55);
		c.lineTo(x - s * 0.5, y);
	} else
		for (let i = 0; i < 10; i++) {
			const a = -Math.PI / 2 + (i * Math.PI) / 5;
			const r = i % 2 ? s * 0.24 : s * 0.56;
			c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
		}
	c.closePath();
	c.fill();
}

export function drawDrop(
	c: CanvasRenderingContext2D,
	v: number,
	X: number,
	Y: number,
	s: number,
	scale = 1,
	alpha = 1,
) {
	const w = s * 0.86 * scale;
	const x = X + (s - w) / 2;
	const y = Y + (s - w) / 2;
	c.globalAlpha = alpha;
	if (v === STONE) {
		c.fillStyle = "#8796a5";
		rounded(c, x, y, w, w, w * 0.22);
		c.fill();
		c.fillStyle = "#6d7b88";
		rounded(c, x, y + w * 0.62, w, w * 0.38, w * 0.18);
		c.fill();
		c.strokeStyle = "#4f5b66";
		c.lineWidth = Math.max(1, s * 0.05);
		c.beginPath();
		c.moveTo(x + w * 0.28, y + w * 0.18);
		c.lineTo(x + w * 0.46, y + w * 0.48);
		c.lineTo(x + w * 0.34, y + w * 0.78);
		c.moveTo(x + w * 0.46, y + w * 0.48);
		c.lineTo(x + w * 0.78, y + w * 0.58);
		c.stroke();
		c.globalAlpha = 1;
		return;
	}
	const g = c.createLinearGradient(x, y, x, y + w);
	g.addColorStop(0, LIGHT[v] ?? "#000");
	g.addColorStop(0.55, FILL[v] ?? "#000");
	g.addColorStop(1, DARK[v] ?? "#000");
	c.fillStyle = g;
	rounded(c, x, y, w, w, w * 0.36);
	c.fill();
	c.fillStyle = "rgba(255,255,255,.45)";
	c.beginPath();
	c.ellipse(
		x + w * 0.3,
		y + w * 0.24,
		w * 0.16,
		w * 0.09,
		-0.5,
		0,
		Math.PI * 2,
	);
	c.fill();
	mark(c, v, x + w / 2, y + w * 0.54, w * 0.4);
	c.globalAlpha = 1;
}

function label(
	c: CanvasRenderingContext2D,
	text: string,
	x: number,
	y: number,
	size: number,
	color: string,
) {
	c.font = `700 ${Math.round(size)}px system-ui, sans-serif`;
	c.textAlign = "center";
	c.textBaseline = "middle";
	c.lineJoin = "round";
	c.lineWidth = size * 0.22;
	c.strokeStyle = "#0b141c";
	c.strokeText(text, x, y);
	c.fillStyle = color;
	c.fillText(text, x, y);
}

/** Where each drop of the falling pair would land. */
function landing(g: Grid, p: Piece): [number, number, number][] {
	const cells: [number, number, number][] = [
		[p.x, p.y, p.a],
		[p.x + dx(p.r), p.y + dy(p.r), p.b],
	];
	cells.sort((m, n) => n[1] - m[1]);
	const top: Record<number, number> = {};
	return cells.map(([x, , v]) => {
		let y = top[x];
		if (y === undefined) {
			y = H - 1;
			while (y >= 0 && cell(g, x, y)) y--;
		}
		top[x] = y - 1;
		return [x, y, v];
	});
}

export function drawBoard(
	c: CanvasRenderingContext2D,
	p: Player,
	cs: number,
	loser: boolean,
) {
	const { width, height } = boardSize(cs);
	const g = p.grid;
	c.clearRect(0, 0, width, height);
	for (let x = 0; x < W; x++) {
		c.fillStyle = TANK[x % 2] ?? "#000";
		c.fillRect(x * cs, 0, cs, height);
	}
	// The cell that loses the game when filled.
	c.strokeStyle = "rgba(242,92,84,.75)";
	c.lineWidth = Math.max(2, cs * 0.08);
	const mx = DEATH.x * cs + cs * 0.3;
	const my = rowY(DEATH.y, cs) + cs * 0.3;
	const dw = cs * 0.4;
	c.beginPath();
	c.moveTo(mx, my);
	c.lineTo(mx + dw, my + dw);
	c.moveTo(mx + dw, my);
	c.lineTo(mx, my + dw);
	c.stroke();
	const settling = p.state === "settle";
	const progress = settling ? Math.min(1, 1 - p.t / p.dur) : 1;
	const ease = progress * progress;
	const clearing = new Set<string>();
	if (p.state === "clear" && p.clear)
		for (const [x, y] of [...p.clear.cells, ...p.clear.stones])
			clearing.add(`${x},${y}`);
	const cp = p.state === "clear" ? 1 - p.t / p.dur : 0;
	// Bridges join touching drops of one colour.
	if (!settling)
		for (let y = 1; y < H; y++)
			for (let x = 0; x < W; x++) {
				const v = cell(g, x, y);
				if (!v || v === STONE) continue;
				c.fillStyle = FILL[v] ?? "#000";
				if (x + 1 < W && cell(g, x + 1, y) === v)
					c.fillRect(x * cs + cs / 2, rowY(y, cs) + cs * 0.3, cs, cs * 0.4);
				if (y + 1 < H && cell(g, x, y + 1) === v)
					c.fillRect(x * cs + cs * 0.3, rowY(y, cs) + cs / 2, cs * 0.4, cs);
			}
	for (let y = 0; y < H; y++)
		for (let x = 0; x < W; x++) {
			const v = cell(g, x, y);
			if (!v) continue;
			const off = settling ? cell(p.dist, x, y) * (1 - ease) : 0;
			let scale = 1;
			let alpha = 1;
			if (clearing.has(`${x},${y}`)) {
				if (cp < 0.6) alpha = Math.floor(cp * 12) % 2 ? 0.35 : 1;
				else scale = 1 - (cp - 0.6) / 0.4;
			}
			if (scale > 0)
				drawDrop(c, v, x * cs, rowY(y - off, cs), cs, scale, alpha);
		}
	const piece = p.piece;
	if (piece && p.state === "fall") {
		c.lineWidth = 2;
		for (const [x, y, v] of landing(g, piece)) {
			if (y < 1) continue;
			c.strokeStyle = FILL[v] ?? "#000";
			c.globalAlpha = 0.55;
			rounded(
				c,
				x * cs + cs * 0.22,
				rowY(y, cs) + cs * 0.22,
				cs * 0.56,
				cs * 0.56,
				cs * 0.2,
			);
			c.stroke();
			c.globalAlpha = 1;
		}
		const fy = piece.y + p.frac;
		drawDrop(c, piece.a, piece.x * cs, rowY(fy, cs), cs);
		drawDrop(
			c,
			piece.b,
			(piece.x + dx(piece.r)) * cs,
			rowY(fy + dy(piece.r), cs),
			cs,
		);
		c.strokeStyle = "rgba(253,240,213,.9)";
		rounded(
			c,
			piece.x * cs + cs * 0.1,
			rowY(fy, cs) + cs * 0.1,
			cs * 0.8,
			cs * 0.8,
			cs * 0.3,
		);
		c.stroke();
	}
	if (loser) {
		c.fillStyle = "rgba(11,20,28,.6)";
		c.fillRect(0, 0, width, height);
		label(c, "まけ", width / 2, cs * 6, cs * 1.3, "#f25c54");
	}
	for (const e of p.effects) {
		c.globalAlpha = Math.max(0, Math.min(1, 2 - e.t / 450));
		const x = Math.min(Math.max(e.x * cs, cs * 1.6), cs * 4.4);
		label(
			c,
			e.text,
			x,
			rowY(e.y, cs) - (e.t / 900) * cs,
			cs * 0.8,
			e.text === "相殺" ? "#7ae0c3" : "#fdf0d5",
		);
		c.globalAlpha = 1;
	}
}

/** The next two pairs, second drop on top. */
export function drawNext(
	c: CanvasRenderingContext2D,
	pairs: readonly [number, number][],
	m: number,
) {
	c.clearRect(0, 0, m * 2 + Math.round(m * 0.7), m * 2);
	pairs.forEach(([a, b], k) => {
		const x = k ? m + Math.round(m * 0.7) : 0;
		const s = k ? m * 0.82 : m;
		const top = k ? m * 0.18 : 0;
		drawDrop(c, b, x, top, s);
		drawDrop(c, a, x, top + s, s);
	});
}
