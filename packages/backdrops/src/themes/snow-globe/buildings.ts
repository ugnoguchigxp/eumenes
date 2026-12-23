import { bound, hash, noise, warm, pitch, B, TAU, rgba, rotate } from "./paint";
const { cos, sin, abs, sqrt, max, floor, PI } = Math;
import type { Painter, Point } from "./paint";
import type { Block } from "./plan";
const seasonal = [
	[
		["#392c46", "#7b526a", "#c27c94", "#edabc0", "#ffe0dc"],
		["#0e292d", "#23473e", "#49684f", "#74905d", "#9aab68"],
	],
	[
		["#02181f", "#07352f", "#115042", "#24704f", "#639459"],
		["#041c25", "#103b3e", "#205348", "#49745a", "#82a959"],
	],
	[
		["#3b2025", "#7c3020", "#c55120", "#e97d25", "#ffbe42"],
		["#142824", "#304534", "#54602e", "#8e8b3a", "#d4aa44"],
	],
	[
		["#0d2532", "#213e4b", "#425866", "#9caebd", "#e2e9f0"],
		["#0a2327", "#153436", "#265049", "#447365", "#a9c3c7"],
	],
];
function crown(brush: Painter, i: number) {
	return brush.paintLayer(100, 116, 1.8, () => {
		brush.seed = i * 3591 + 81;
		const evergreen = i % 4 === 0,
			colors = seasonal[brush.season]![i % 3 === 0 || evergreen ? 1 : 0]!;
		const stem = "#181f27";
		brush.path([47, 116, 49, 37, 51, 30, 52, 116], stem);
		const pieces = [];
		for (let j = 0; j < 54; j++) {
			const y = brush.rnd(15, 82),
				span = evergreen
					? y * 0.34
					: 34 * sqrt(max(0.08, 1 - ((y - 49) / 37) ** 2));
			const x = 50 + brush.rnd(-span, span);
			if (j < 20) {
				brush.line(50, 104, x, y, 1, stem);
				brush.line(50, 91, x + 3, y, 1, stem);
			}
			pieces.push({ x, y, r: evergreen ? brush.rnd(5, 11) : brush.rnd(9, 16) });
		}
		pieces.sort((a, b) => b.y - a.y);
		for (const { x, y, r } of pieces) {
			brush.ellipse(x, y, r, r * 0.79, colors[0]!);
			for (let k = 0; k < 80; k++) {
				const a = brush.rand() * TAU,
					d = sqrt(brush.rand()),
					u = cos(a) * d,
					v = sin(a) * d;
				const n = bound(
					floor(1.14 + 1.15 * brush.rand() + u * 0.65 - v * 1.68 - y * 0.006),
					0,
					4,
				);
				brush.ellipse(
					x + u * r * 1.2,
					y + v * r,
					brush.rnd(0.54, 3.3),
					brush.rnd(0.55, 2.5),
					colors[n]!,
				);
			}
			for (let k = 0; k < 25; k++)
				brush.dot(
					x + brush.rnd(-r, r),
					y - brush.rnd(0.44, 1.09) * r,
					brush.rnd(0.34, 1.1),
					colors[3 + floor(2 * brush.rand())]!,
				);
		}
	});
}
/** One window texture for each face, reused while the observer turns. */
function createFacades(brush: Painter) {
	const materialsCache = new Map<number, HTMLCanvasElement>();
	return function curtain(
		id: number,
		side: boolean,
		w: number,
		h: number,
		type: number,
	) {
		const key = id * 2 + (side ? 1 : 0);
		if (materialsCache.has(key)) return materialsCache.get(key)!;
		const texture = brush.paintLayer(30, 220, 3.5, () => {
			brush.seed = 739 + id * 2183 + (side ? 83 : 0);
			const top =
				type === 0
					? brush.pick(["#b99b88", "#87898a", "#9b8c93"])
					: brush.pick([
							"#425d7c",
							"#253549",
							"#224064",
							"#765d68",
							"#2b5367",
							"#6d7d95",
						]);
			const foot = brush.pick(["#152138", "#162231", "#192331", "#19293a"]);
			const skyColor =
				brush.season === 1
					? "#aa94a3"
					: brush.season === 0
						? "#da9f95"
						: brush.season === 2
							? "#f5a26a"
							: "#90a1ba";
			brush.rect(
				0,
				0,
				30,
				220,
				brush.gradient(0, 0, 0, 220, [side ? "#2d3c51" : top, foot, foot]),
			);
			const rows = round(h / 2.46),
				cols = round(w / (type === 0 ? 1.91 : 1.26)),
				dh = 220 / rows,
				dw = 30 / cols;
			const style = brush.rand(),
				lit =
					(brush.season === 1 || brush.season === 3 ? 0.45 : 0.29) *
					(0.24 + hash(id * 453) * 1.45);
			const lights = ["#ffcb8f", "#ffc379", "#c1d8eb", "#ffe5b9", "#e8eee9"];
			for (let j = 0; j < rows; j++) {
				const y = j * dh;
				const whole = brush.rand() < lit,
					off = brush.rand() < 0.23,
					tint = brush.pick(lights);
				const band = type === 1 ? 0.66 : type === 4 ? 0.81 : 0.79;
				const floorTone = brush.rnd(0.1, 0.35);
				if (type !== 0)
					brush.rect(0, y, 30, dh * band, rgba("4,19,33", floorTone));
				if (!side && whole && brush.rand() < 0.11)
					brush.rect(0, y, 30, dh * 0.63, rgba(warm, 0.14));
				for (let i = 0; i < cols; i++) {
					const x = dw * i,
						k = hash(i * 37 + id * 72);
					const f = type === 0 ? 0.62 : 0.89;
					const ht = dh * band;
					const reflection = bound(
						1 - (j / rows) * 1.8 + sin(i * 0.71 + id) * 0.12,
						0,
						1,
					);
					const pane = off
						? false
						: type === 0
							? brush.rand() < 0.27
							: whole
								? brush.rand() < 0.74
								: brush.rand() < 0.1;
					const across =
						(0.26 + 0.54 * reflection) * (side ? 0.38 : 1) * (0.42 + 0.5 * k);
					brush.c.globalAlpha = pane ? brush.rnd(0.37, 0.93) : across;
					const paint = pane
						? brush.rand() < 0.8
							? tint
							: brush.pick(lights)
						: type === 0
							? "#0a1e34"
							: j / rows < 0.58 - 0.37 * noise(floor(i / 3) + id)
								? skyColor
								: "#08172b";
					brush.rect(x + dw * 0.09, y + dh * 0.08, dw * f, ht, paint);
					if (pane && brush.rand() < 0.61)
						brush.rect(
							x + 0.09 * dw,
							y + 0.12 * dh,
							dw * f,
							0.17 * dh,
							"#fff5ce",
						);
					brush.c.globalAlpha = 1;
					if (pane && brush.rand() < 0.27)
						brush.rect(
							x + 0.09 * dw,
							y + ht * 0.65,
							dw * f,
							ht * 0.35,
							"#392e3580",
						);
				}
				if (type === 1 || j % 10 === 0)
					brush.rect(0, y, 30, max(0.3, dh * 0.1), "#93aebb85");
				if (j > 0 && j % 15 === 0) brush.rect(0, y, 30, dh * 0.64, "#09172cc5");
			}
			if (type === 3 || type === 4 || type === 0)
				for (let i = 0; i <= cols; i += type === 3 ? 4 : type === 0 ? 1 : 2)
					brush.rect(
						i * dw - 0.1,
						0,
						type === 0 ? 0.71 : 0.39,
						220,
						type === 0 ? "#bab1aa88" : "#b8bec886",
					);
			if (type === 2 && id % 4 === 0)
				for (let y = 0; y < 220; y += 58) {
					brush.line(0.3, y, 29.7, y + 58, 0.48, "#cfe2df73");
					brush.line(29.7, y, 0.3, y + 58, 0.48, "#b1bfc167");
				}
			if (!side && type !== 0) {
				const u = style * 29;
				brush.rect(
					0,
					0,
					30,
					220,
					brush.gradient(u - 7, 0, u + 7, 0, [
						"#ffdfac00",
						"#ffe1bc26",
						"#ffdc9500",
					]),
				);
				brush.rect(
					u,
					0,
					brush.rand() * 3 + 0.3,
					166,
					brush.gradient(0, 0, 0, 166, ["#ffd8a557", "#df966614", "#c0cce100"]),
				);
				if (id % 3 === 0)
					brush.rect(
						0,
						0,
						30,
						220,
						brush.gradient(0, 0, 0, 220, [
							"#3e6c9766",
							"#0a233066",
							"#061c3277",
						]),
					);
			}
			brush.rect(
				0,
				0,
				30,
				220,
				brush.gradient(0, 0, 30, 0, ["#0c172a44", "#ced7ee05", "#0c142739"]),
			);
			if (side) brush.rect(0, 0, 30, 220, "#03102075");
			else if (id % 4 === 2) brush.rect(0, 0, 30, 220, "#0a1a3063");
			if (style < 0.44 && !side) brush.rect(27, 0, 0.42, 220, "#fbcd8c99");
			brush.rect(0, 0, 30, 0.96, "#f3c07791");
		});
		materialsCache.set(key, texture);
		return texture;
	};
}
function round(v: number) {
	return max(2, Math.round(v));
}
/** The foliage sprites and window textures live for a season and survive rotation. */
export function buildingKit(brush: Painter) {
	const curtain = createFacades(brush);
	const foliage = Array.from({ length: 16 }, (_, i) => crown(brush, i));
	function leafy(x: number, y: number, h: number, id: number) {
		const v = foliage[id % foliage.length]!;
		brush.c.drawImage(v, x - h * 0.43, y - h, h * 0.86, h);
	}
	function skyscraper(o: Block, x: number, z: number) {
		const { w, d, h, type, id } = o,
			a = brush.angle + o.a;
		brush.ellipse(
			x + 2,
			B + z * pitch + 1,
			w * 0.62,
			d * pitch * 0.62,
			"#07132148",
		);
		const section = (
			ww: number,
			dd: number,
			b: number,
			top: number,
			roof: boolean,
			terrace: boolean,
		) => {
			const P = (x0: number, z0: number): Point => {
				const [u, v] = rotate(x0, z0, a);
				return [x + u, B + (z + v) * pitch - top];
			};
			for (const side of [false, true]) {
				const width = side ? dd : ww,
					depth = side ? ww : dd;
				const q = side ? a + PI * 0.5 : a,
					co = cos(q),
					si = sin(q);
				if (abs(co) < 0.015) continue;
				const sign = co > 0 ? 1 : -1;
				brush.c.save();
				brush.c.transform(
					co * sign,
					-pitch * si * sign,
					0,
					1,
					x + si * sign * depth * 0.5,
					B + (z + abs(co) * depth * 0.5) * pitch - top,
				);
				const tex = curtain(id, side, w, h, type);
				brush.c.drawImage(
					tex,
					0,
					tex.height * (1 - top / h),
					tex.width,
					(tex.height * (top - b)) / h,
					-width * 0.5 - 0.09,
					0,
					width + 0.18,
					top - b + 0.14,
				);
				brush.rect(
					-width * 0.5,
					0,
					width,
					0.48,
					brush.season === 3 ? "#bac5d6" : "#a6b5b9",
				);
				if (o.crown)
					for (let i = 0; i < 2; i++)
						brush.rect((width - 1) * (i - 0.5), 0, 0.54, top - b, "#f2d190af");
				if (type === 4) {
					for (let y = 5; y < top - b; y += 11)
						brush.rect(-width * 0.5, y, width, 0.48, "#b8cedb83");
				}
				if (!roof) brush.rect(-width * 0.5, 0, width, 1.8, "#0e1729aa");
				const lightAngle = -0.65;
				const shade = 0.5 - 0.5 * cos(q - lightAngle);
				if (shade > 0.02)
					brush.rect(
						-width * 0.5,
						0,
						width,
						top - b,
						rgba("6,16,32", shade * 0.28),
					);
				brush.c.restore();
			}
			const A = P(-ww / 2, -dd / 2),
				C = P(ww / 2, -dd / 2),
				D = P(ww / 2, dd / 2),
				E = P(-ww / 2, dd / 2);
			brush.path(
				[...A, ...C, ...D, ...E],
				brush.season === 3 ? "#a0b2c7" : terrace ? "#304f44" : "#4b5360",
				"#b5bdc07a",
				0.42,
			);
			if (terrace) {
				for (let k = 0; k < 11; k++) {
					const p = P(
						(hash(id * 41 + k) - 0.5) * ww * 0.93,
						(hash(id * 13 + k) - 0.5) * dd * 0.94,
					);
					leafy(p[0], p[1], 1.8 + hash(k * 21 + id) * 3.4, k + id);
				}
			}
		};
		let last = 0;
		const tiers = o.crown ? 3 : type === 4 ? 2 : hash(id * 127) < 0.69 ? 1 : 2;
		for (let k = 0; k < tiers; k++) {
			const scale = 1 - k * (o.crown ? 0.191 : 0.143);
			const top = k === tiers - 1 ? h : round(h * (1 - 0.12 * (tiers - 1 - k)));
			section(
				w * scale,
				d * scale,
				last,
				top,
				k === tiers - 1,
				!o.crown &&
					((type === 4 && id % 3 === 0) ||
						(type === 2 && id % 6 === 0) ||
						(h < 50 && id % 3 === 0)),
			);
			last = top;
		}
		const y = B + z * pitch - h;
		if (type !== 4 && id % 5 !== 0) {
			for (let k = 0; k < 1 + (id % 4); k++) {
				const size = 1.1 + hash(id + k * 4) * 3.7,
					u = x - 6 + k * 3.25,
					sw = 1.6 + hash(id + k * 19) * 3.3;
				brush.rect(u, y - size, sw, size, "#253344");
				brush.rect(u, y - size, sw, 0.45, "#b5c0c7");
			}
		}
		if (o.crown || h > 114) {
			for (const dx of o.crown ? [-2.2, 2.2] : [0.56]) {
				const high = y - (o.crown ? 19 : 5);
				brush.line(x + dx, high, x + dx, y, 0.55, "#8897a5");
				brush.dot(x + dx, high, 0.61, "#ff7a63");
				brush.aura(x + dx, high, 3, "255,70,46", 0.69);
			}
			if (o.crown) {
				brush.aura(x, y, 12, warm, 0.43);
				brush.rect(x - 3, y - 1, 6, 1.7, "#ffcf82");
			}
		}
	}

	return { skyscraper, leafy };
}
