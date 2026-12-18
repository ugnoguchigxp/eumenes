const { cos, sin, min, max, floor, PI } = Math;
export type Ink = string | CanvasGradient;
export type Point = [number, number];
export const W = 1200,
	H = 760,
	R = 334,
	G = 352,
	B = 481,
	TAU = Math.PI * 2;
export const ice = "#e2efff",
	gold = "#ffca75",
	warm = "255,161,65",
	white = "225,247,255";

export const tower = { x: -34, z: -7, h: 218, landmark: true } as const,
	pitch = 0.247;
export function rotate(x: number, z: number, a: number): Point {
	return [x * cos(a) + z * sin(a), z * cos(a) - x * sin(a)];
}

export const bound = (v: number, a: number, b: number) => min(b, max(a, v));
export const rgba = (a: string, v: number) =>
	"rgba(" + a + "," + bound(v, 0, 1) + ")";
export function hash(i: number) {
	let v = Math.imul(i | 0, 0x45d9f3b);
	v = Math.imul(v ^ (v >>> 16), 0x45d9f3b);
	return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}
export function noise(v: number) {
	let i = floor(v),
		f = v - i;
	return hash(i) + (hash(i + 1) - hash(i)) * (f * f * (3 - 2 * f));
}

export function surface(w: number, h: number) {
	const s = document.createElement("canvas");
	s.width = w;
	s.height = h;
	return s;
}

/** Each mounted globe has its own seeded stream and target canvas. */
export class Painter {
	seed = 37;
	season = 3;
	angle = 0;
	constructor(public c: CanvasRenderingContext2D) {}
	rand() {
		return (
			(this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0) /
			4294967296
		);
	}
	rnd(a: number, b: number) {
		return a + this.rand() * (b - a);
	}
	pick<T>(values: T[]): T {
		return values[floor(this.rand() * values.length)]!;
	}
	paintLayer(w: number, h: number, res: number, draw: () => void) {
		const s = surface(w * res, h * res),
			old = this.c;
		this.c = s.getContext("2d")!;
		this.c.scale(res, res);
		this.c.lineJoin = "round";
		try {
			draw();
		} finally {
			this.c = old;
		}
		return s;
	}
	ellipse(
		x: number,
		y: number,
		w: number,
		h: number,
		fill?: Ink | null,
		stroke?: Ink | null,
		l = 1,
		rot = 0,
	) {
		this.c.beginPath();
		this.c.ellipse(x, y, w, h, rot, 0, TAU);
		if (fill) {
			this.c.fillStyle = fill;
			this.c.fill();
		}
		if (stroke) {
			this.c.strokeStyle = stroke;
			this.c.lineWidth = l;
			this.c.stroke();
		}
	}
	dot(x: number, y: number, r: number, k: Ink) {
		this.ellipse(x, y, r, r, k);
	}
	rect(x: number, y: number, w: number, h: number, k: Ink) {
		this.c.fillStyle = k;
		this.c.fillRect(x, y, w, h);
	}
	fill(k: Ink) {
		this.c.fillStyle = k;
		this.c.fill();
	}
	path(p: number[], k: Ink | null, stroke?: Ink | null, w = 1, close = true) {
		this.c.beginPath();
		for (let i = 0; i < p.length; i += 2) this.c.lineTo(p[i]!, p[i + 1]!);
		if (close) this.c.closePath();
		if (k) {
			this.c.fillStyle = k;
			this.c.fill();
		}
		if (stroke) {
			this.c.strokeStyle = stroke;
			this.c.lineWidth = w;
			this.c.stroke();
		}
	}
	line(x: number, y: number, a: number, b: number, w: number, k: Ink) {
		this.path([x, y, a, b], null, k, w, false);
	}
	gradient(x: number, y: number, a: number, b: number, stops: string[]) {
		const g = this.c.createLinearGradient(x, y, a, b);
		stops.forEach((v, i) => g.addColorStop(i / (stops.length - 1), v));
		return g;
	}
	aura(x: number, y: number, r: number, color: string, k: number) {
		const a = this.c.createRadialGradient(x, y, 0, x, y, r);
		a.addColorStop(0, rgba(color, k));
		a.addColorStop(0.23, rgba(color, k * 0.47));
		a.addColorStop(1, rgba(color, 0));
		this.rect(x - r, y - r, 2 * r, 2 * r, a);
	}
	star(x: number, y: number, r: number, col: Ink, spikes = 4) {
		const p = [];
		for (let i = 0; i < spikes * 2; i++) {
			const a = (PI * i) / spikes,
				d = i % 2 ? r * 0.22 : r;
			p.push(x + d * cos(a), y + d * sin(a));
		}
		this.path(p, col);
	}
}
