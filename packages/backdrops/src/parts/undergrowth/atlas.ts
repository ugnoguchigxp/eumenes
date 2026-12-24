import { CanvasTexture, LinearMipmapLinearFilter } from "three";
import { random } from "../value-noise";
import { plantKinds, type PlantName } from "./kinds";

/** Metres to a side of the picture do not matter: it is this many picture elements across and up. */
const SIZE = 2048;

type Pen = CanvasRenderingContext2D;

/** Draws every plant's blade, and its flowers half the picture over it, each into its own place (./kinds.ts). */
export function plantPicture() {
	const canvas = document.createElement("canvas");
	canvas.width = SIZE;
	canvas.height = SIZE;
	const g = canvas.getContext("2d")!;
	const r = random(91);
	const green = (h: number, s: number, l: number) =>
		`hsl(${h + 8 * (r() - 0.5)} ${s}% ${l + 7 * (r() - 0.5)}%)`;
	const leaf = (
		x: number,
		y: number,
		angle: number,
		long: number,
		wide: number,
		colour: string,
		rib = "",
	) => {
		g.save();
		g.translate(x, y);
		g.rotate(angle);
		g.beginPath();
		g.moveTo(0, 0);
		g.bezierCurveTo(long * 0.25, -wide, long * 0.7, -wide * 0.8, long, 0);
		g.bezierCurveTo(long * 0.7, wide * 0.8, long * 0.25, wide, 0, 0);
		g.fillStyle = colour;
		g.fill();
		if (rib) {
			g.strokeStyle = rib;
			g.lineWidth = Math.max(1, wide * 0.12);
			g.beginPath();
			g.moveTo(0, 0);
			g.lineTo(long * 0.94, 0);
			g.stroke();
		}
		g.restore();
	};
	const line = (points: readonly number[], wide: number, colour: string) => {
		g.strokeStyle = colour;
		g.lineWidth = wide;
		g.lineCap = "round";
		g.beginPath();
		g.moveTo(points[0]!, points[1]!);
		if (points.length === 4) g.lineTo(points[2]!, points[3]!);
		else g.quadraticCurveTo(points[2]!, points[3]!, points[4]!, points[5]!);
		g.stroke();
	};
	/** Draws in the place of `name`, its foot at the bottom and its middle at 0; `over`: in that of its flowers. */
	const into = (
		name: PlantName,
		draw: (wide: number, high: number) => void,
		over = false,
	) => {
		const [left, right, bottom, top] = plantKinds[name].spot;
		const wide = (right - left) * SIZE;
		const high = (top - bottom) * SIZE;
		const x = left * SIZE;
		const y = (1 - top - (over ? 0.5 : 0)) * SIZE;
		g.save();
		g.beginPath();
		g.rect(x + 2, y + 2, wide - 4, high - 4);
		g.clip();
		g.translate(x + wide / 2, y);
		draw(wide, high);
		g.restore();
	};
	drawFern(into, line, leaf, green);
	into("sasa", (_, high) => {
		line([0, high, 0, high * 0.42], 7, "hsl(75 25% 32%)");
		for (let i = 0; i < 9; i++) {
			const y = high * (0.42 + 0.05 * i);
			const side = i % 2 ? 1 : -1;
			const angle =
				i === 0
					? -Math.PI / 2
					: side > 0
						? -0.9 + 0.09 * i
						: Math.PI + 0.9 - 0.09 * i;
			const long = i === 0 ? 400 : 235 - 6 * i;
			leaf(0, y, angle, long, 25, green(88, 34, 40), "hsl(80 30% 58%)");
			leaf(0, y, angle, long * 0.97, 20, green(94, 38, 31), "hsl(84 28% 46%)");
		}
	});
	into("shrub", (_, high) => {
		line([0, high, 0, 60], 7, "hsl(28 24% 24%)");
		for (let b = 0; b < 9; b++) {
			const y = high - 170 - b * 92;
			const side = b % 2 ? 1 : -1;
			const reach = 96 - 5 * b;
			line([0, y, side * reach, y - 42], 3.5, "hsl(28 24% 26%)");
			for (let k = 0; k < 11; k++) {
				const q = 0.15 + (k / 10) * 0.9;
				leaf(
					side * reach * q,
					y - 42 * q,
					r() * 6.283,
					38 + 14 * r(),
					13 + 4 * r(),
					green(96, 38, 29 + 13 * r()),
					"hsl(88 30% 45%)",
				);
			}
		}
		for (let k = 0; k < 14; k++)
			leaf(
				30 * (r() - 0.5),
				60 + 540 * r(),
				r() * 6.283,
				40 + 12 * r(),
				14,
				green(92, 40, 36),
				"hsl(88 30% 48%)",
			);
	});
	drawTall(into, line, r, green);
	drawFlowers(into, line, leaf, r, green);
	drawWater(into, g, line, r, green);
	const map = new CanvasTexture(canvas);
	// (As ./glsl.ts takes it: a colour counts as much as it covers, at a leaf's own edge too.)
	map.premultiplyAlpha = true;
	map.minFilter = LinearMipmapLinearFilter;
	map.anisotropy = 8;
	return map;
}
type Into = (
	name: PlantName,
	draw: (wide: number, high: number) => void,
	over?: boolean,
) => void;
type Line = (points: readonly number[], wide: number, colour: string) => void;
type Leaf = (
	x: number,
	y: number,
	angle: number,
	long: number,
	wide: number,
	colour: string,
	rib?: string,
) => void;
type Green = (h: number, s: number, l: number) => string;

/** A frond: leaflets either side of its stalk, and smaller ones either side of each. */
function drawFern(into: Into, line: Line, leaf: Leaf, green: Green) {
	into("fern", (_, high) => {
		line([0, high, 0, 12], 7, "hsl(70 30% 26%)");
		for (let i = 0; i < 34; i++) {
			const t = i / 33;
			const y = high - 70 - t * (high - 90);
			const reach =
				236 *
				Math.sin(Math.PI * Math.min(1, 0.16 + 0.84 * (1 - t) ** 0.8) * 0.62) *
				(t < 0.08 ? 0.55 : 1) *
				(1 - 0.1 * t);
			for (const side of [-1, 1]) {
				const lift = -0.32 - 0.25 * t;
				const [c, s] = [side * Math.cos(lift) * reach, Math.sin(lift) * reach];
				line([0, y, c, y + s], 2.4, "hsl(78 32% 27%)");
				const many = Math.max(3, Math.round(reach / 12));
				for (let k = 1; k <= many; k++) {
					const q = k / many;
					const long = (17 * (1 - q) ** 0.6 + 4) * (0.55 + 0.45 * (1 - t));
					for (const up of [-1, 1])
						leaf(
							c * q,
							y + s * q,
							(side > 0 ? 0 : Math.PI) + side * (lift + up * 1.05),
							long,
							4.6,
							green(92, 40, 30 + 9 * q),
						);
				}
			}
		}
	});
}

/**
 * A plume of silver grass, its strands `long`: a sheaf from one place on the stalk that parts and nods to one side,
 * each strand of fine threads with hairs along it, and hardly a gap between them.
 */
function drawPlume(
	line: Line,
	r: () => number,
	x: number,
	y: number,
	side: number,
	long: number,
) {
	const many = 13;
	const tint = (light: number, alpha: number) =>
		`hsl(${38 + 9 * r()} ${11 + 8 * r()}% ${light}% / ${alpha})`;
	for (let k = 0; k < many; k++) {
		const angle = -0.24 + 0.86 * ((((k * 5) % many) + 0.8 * r()) / many);
		// (Each a little lighter or darker than those it lies among, or the sheaf would be one flat shape.)
		const shade = 11 * (r() - 0.5);
		const own = long * (0.72 + 0.36 * r());
		const [s, c] = [side * Math.sin(angle), Math.cos(angle)];
		const foot = y - long * 0.28 * r();
		const bent = [x + s * own * 0.42, foot - c * own * 0.62] as const;
		const end = [
			x + s * own * 1.02,
			foot - c * own * 0.82 + own * 0.62 * Math.abs(s),
		] as const;
		line([x, foot, ...bent, ...end], 12, tint(48 + shade, 0.42));
		for (let n = 0; n < 4; n++) {
			const off = () => 9 * (r() - 0.5);
			line(
				[
					x + off() * 0.4,
					foot,
					bent[0] + off(),
					bent[1] + off(),
					end[0] + off() * 1.6,
					end[1] + off() * 1.6,
				],
				2.6,
				tint(64 + shade + 22 * r(), 0.9),
			);
		}
		for (let n = 0; n < 22; n++) {
			const t = 0.12 + (0.88 * n) / 22;
			const u = 1 - t;
			const at = (from: number, over: number, to: number) =>
				u * u * from + 2 * u * t * over + t * t * to;
			const [hx, hy] = [at(x, bent[0], end[0]), at(foot, bent[1], end[1])];
			const out = (n % 2 ? 1 : -1) * (7 + 7 * r());
			line([hx, hy, hx + out, hy + 5 + 9 * r()], 1.5, tint(76 + shade, 0.5));
		}
	}
}

/** Silver grass with its plumes, and reeds with their brown heads. */
function drawTall(into: Into, line: Line, r: () => number, green: Green) {
	into("silver", (wide, high) => {
		for (let k = 0; k < 11; k++) {
			const x = (r() - 0.5) * wide * 0.5;
			const to = (r() - 0.5) * wide * 0.92;
			const top = high * (0.14 + 0.5 * r());
			line(
				[x, high, x, high * 0.5, to, top],
				7 + 4 * r(),
				green(90, 24, 30 + 9 * r()),
			);
			line([x, high, x, high * 0.5, to, top], 2, "hsl(84 14% 50%)");
		}
	});
	into(
		"silver",
		(wide, high) => {
			for (const side of [-1, 1]) {
				const to = side * wide * (-0.16 + 0.05 * r());
				const from = high * (0.25 + 0.06 * r());
				line(
					[side * wide * 0.1, high * 0.8, to, high * 0.5, to, from],
					4,
					"hsl(48 26% 52%)",
				);
				drawPlume(line, r, to, from, side, high * 0.25);
			}
		},
		true,
	);
	into("reed", (wide, high) => {
		for (let k = 0; k < 9; k++) {
			const x = (r() - 0.5) * wide * 0.6;
			const to = x + (r() - 0.5) * wide * 0.36;
			line(
				[x, high, x, high * 0.45, to, high * (0.08 + 0.4 * r())],
				8 + 4 * r(),
				green(92, 24, 29 + 8 * r()),
			);
		}
		for (let k = 0; k < 2; k++) {
			const x = (k - 0.5) * wide * 0.3 + 14 * (r() - 0.5);
			const top = high * (0.1 + 0.12 * r());
			line([x, high, x, top], 4, "hsl(72 24% 38%)");
			line([x, top + 26, x, top + 120], 19, "hsl(26 32% 25%)");
			line([x - 4, top + 30, x - 4, top + 112], 5, "hsl(28 30% 33%)");
		}
	});
}

/** Three wild flowers: daisies, blue bells and buttercups, their stalks first and the flowers over them. */
function drawFlowers(
	into: Into,
	line: Line,
	leaf: Leaf,
	r: () => number,
	green: Green,
) {
	const names = ["white", "violet", "yellow"] as const;
	for (const name of names) {
		const heads: [number, number, number][] = [];
		into(name, (wide, high) => {
			for (let k = 0; k < 7; k++) {
				const x = (r() - 0.5) * wide * 0.3;
				const to = ((k + 0.5) / 7 - 0.5) * wide * 0.78;
				const top = high * (0.1 + 0.42 * r());
				line([x, high, x, high * 0.55, to, top], 3.6, green(88, 26, 34));
				heads.push([to, top, 0.8 + 0.4 * r()]);
				for (let i = 0; i < 4; i++) {
					const t = 0.15 + 0.17 * i + 0.1 * r();
					leaf(
						x + (to - x) * t * t,
						high - (high - top) * t,
						-Math.PI / 2 + (r() < 0.5 ? -1 : 1) * (0.6 + 0.6 * r()),
						46 + 30 * r(),
						7,
						green(94, 30, 32),
					);
				}
			}
			for (let k = 0; k < 12; k++)
				leaf(
					(r() - 0.5) * wide * 0.3,
					high,
					-Math.PI / 2 + (r() - 0.5) * 1.5,
					150 + 170 * r(),
					9,
					green(92, 30, 31),
				);
		});
		into(
			name,
			() => {
				for (const [x, y, size] of heads) {
					if (name === "violet") {
						// A bell seen from the side, five points to its mouth.
						for (let k = 0; k < 9; k++)
							leaf(
								x,
								y - 6 * size,
								(k / 9) * 6.283,
								27 * size,
								9 * size,
								`hsl(${264 + 14 * r()} 26% ${54 + 12 * r()}%)`,
							);
						leaf(x, y - 6 * size, -1.2, 10, 5, "hsl(268 18% 78%)");
						continue;
					}
					const many = name === "white" ? 15 : 7;
					for (let k = 0; k < many; k++)
						leaf(
							x,
							y,
							(k / many) * 6.283 + 0.1 * r(),
							(name === "white" ? 29 : 23) * size,
							(name === "white" ? 5.2 : 10) * size,
							name === "white"
								? `hsl(52 14% ${82 + 8 * r()}%)`
								: `hsl(${49 + 5 * r()} 52% ${56 + 9 * r()}%)`,
						);
					line(
						[x, y, x + 0.1, y],
						(name === "white" ? 17 : 9) * size,
						name === "white" ? "hsl(46 46% 50%)" : "hsl(42 44% 42%)",
					);
				}
			},
			true,
		);
	}
}

/** A water lily's pad seen from over it, and a spray of pine needles. */
function drawWater(
	into: Into,
	g: Pen,
	line: Line,
	r: () => number,
	green: Green,
) {
	into("lily", (wide, high) => {
		const [x, y, out] = [0, high / 2, wide * 0.46];
		g.fillStyle = green(98, 24, 34);
		g.beginPath();
		g.moveTo(x, y);
		g.arc(x, y, out, 1.75, 1.75 + 5.9);
		g.closePath();
		g.fill();
		for (let k = 0; k < 13; k++) {
			const a = 1.9 + (k / 13) * 5.7;
			line(
				[x, y, x + Math.cos(a) * out * 0.95, y + Math.sin(a) * out * 0.95],
				3,
				"hsl(94 22% 42%)",
			);
		}
		g.strokeStyle = "hsl(24 20% 34%)";
		g.lineWidth = 7;
		g.beginPath();
		g.arc(x, y, out - 3, 1.8, 1.75 + 5.85);
		g.stroke();
	});
	into("needles", (wide, high) => {
		line([0, high, 0, high * 0.2], 9, "hsl(26 24% 28%)");
		for (let k = 0; k < 210; k++) {
			const t = r();
			const y = high * (0.95 - 0.78 * t);
			const side = r() < 0.5 ? -1 : 1;
			const a = 0.5 + 0.8 * r();
			const long = wide * (0.24 + 0.2 * r());
			line(
				[0, y, side * Math.sin(a) * long, y - Math.cos(a) * long],
				4,
				green(112, 22, 25 + 13 * r()),
			);
		}
	});
}
