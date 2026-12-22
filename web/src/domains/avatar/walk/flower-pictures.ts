import { flowers } from "./flowers";
import {
	type Ctx,
	drawBlade,
	drawBroadLeaf,
	pack,
	type Painter,
	TILE,
} from "./grass-strokes";

/**
 * The pictures of the flowers in the season's beds (./flowers.ts), one tile each, in the same terms
 * as the grass's (./grass-atlas.ts): petals are marked in B, their eye by G; stems and leaves are
 * not, and stay when the flowers are not out. A clump may be taller than wide or the other way, so
 * what is round is drawn squashed (`flat`: how much higher than wide a round thing is on the tile).
 */
type Random = () => number;
const PETAL = 0.91;
const HUE = 0.5;
const EYE = 0.96;
const GREEN = 0.44;
const TURN = Math.PI * 2;

/** A stem from the ground up to (x, y); its flower goes on top. */
function drawStem(
	ctx: Ctx,
	foot: number,
	x: number,
	y: number,
	wide: number,
	light = 0.62,
) {
	ctx.strokeStyle = pack(light, GREEN, 0, 1);
	ctx.lineWidth = wide;
	ctx.lineCap = "round";
	ctx.beginPath();
	ctx.moveTo(foot, TILE + 4);
	ctx.quadraticCurveTo(foot + (x - foot) * 0.25, (TILE + y) / 2, x, y);
	ctx.stroke();
}

type Bloom = {
	x: number;
	y: number;
	/** Its radius, how much of it one sees turned aside (1: face on), and which way that is. */
	r: number;
	open: number;
	tip: number;
	petals: number;
	/** A petal's breadth, and the eye's radius, for a flower of radius 1. */
	broad: number;
	eye: number;
};

/** A flower of `petals` round an eye. */
function drawBloom(ctx: Ctx, random: Random, flat: number, b: Bloom) {
	ctx.save();
	ctx.translate(b.x, b.y);
	ctx.scale(1, flat);
	ctx.rotate(b.tip);
	ctx.scale(1, b.open);
	const start = random() * TURN;
	for (let i = 0; i < b.petals; i++) {
		const a = start + (i / b.petals) * TURN;
		// Each petal a little its own light, and those below in the shade of the rest.
		ctx.fillStyle = pack(
			0.8 - 0.1 * Math.sin(a + b.tip) + 0.14 * (random() - 0.5),
			HUE,
			PETAL,
			1,
		);
		ctx.beginPath();
		ctx.ellipse(
			Math.cos(a) * b.r * 0.56,
			Math.sin(a) * b.r * 0.56,
			b.r * 0.46,
			b.r * b.broad,
			a,
			0,
			TURN,
		);
		ctx.fill();
		// A crease from the eye outwards.
		ctx.strokeStyle = pack(0.5, HUE, PETAL, 0.5);
		ctx.lineWidth = 0.7;
		ctx.beginPath();
		ctx.moveTo(Math.cos(a) * b.r * 0.25, Math.sin(a) * b.r * 0.25);
		ctx.lineTo(Math.cos(a) * b.r * 0.75, Math.sin(a) * b.r * 0.75);
		ctx.stroke();
	}
	ctx.fillStyle = pack(0.78, EYE, PETAL, 1);
	ctx.beginPath();
	ctx.arc(0, 0, b.r * b.eye, 0, TURN);
	ctx.fill();
	ctx.restore();
}

const paintRape: Painter = (ctx, random) => {
	const flat = flowers.rape.wide / flowers.rape.tall;
	for (let i = 0; i < 30; i++) {
		const x = 48 + random() * 160;
		const lean = (x - TILE / 2) * 0.35;
		const low = random() * 12;
		drawBlade(
			ctx,
			x,
			30 + random() * 50,
			5,
			lean,
			lean * 0.5,
			GREEN,
			0.55,
			0,
			TILE + 6 - low,
		);
	}
	for (let i = 0; i < 6; i++) {
		const foot = 98 + i * 12;
		drawBroadLeaf(
			ctx,
			foot,
			TILE - 6,
			-1 + i * 0.4 + (random() - 0.5) * 0.2,
			66 + random() * 40,
			26 + random() * 12,
			GREEN,
			0.6 + random() * 0.18,
			i % 2 === 0,
		);
	}
	for (let i = 0; i < 9; i++) {
		const foot = 86 + i * 10 + (random() - 0.5) * 8;
		const x = 34 + i * 23.5 + (random() - 0.5) * 12;
		const y = 34 + random() * 62;
		drawStem(ctx, foot, x, y, 3, 0.58 + random() * 0.14);
		// Small leaves clasp the stem.
		for (const t of [0.4, 0.62]) {
			const side = random() < 0.5 ? -1 : 1;
			drawBroadLeaf(
				ctx,
				foot + (x - foot) * t * t,
				TILE + (y - TILE) * t,
				side * (0.7 + random() * 0.4),
				24 + random() * 12,
				9,
				GREEN,
				0.7,
				false,
			);
		}
		// Its flowers: a loose head of small ones, the lowest standing furthest off, buds on top.
		const small = 30;
		for (let k = 0; k < small; k++) {
			const t = k / small;
			const out = (1 - t * 0.85) * 17 * (0.35 + 0.65 * random());
			const way = random() * TURN;
			const cx = x + Math.cos(way) * out;
			const cy = y + (24 - 40 * t) * flat + Math.sin(way) * 4;
			const r = 5.4 * (1 - 0.55 * t);
			const lit = 0.6 + 0.3 * t + 0.16 * (random() - 0.5);
			ctx.fillStyle = pack(lit, t > 0.88 ? EYE : HUE, PETAL, 1);
			for (const q of [0, 1, 2, 3]) {
				const a = way + (q / 4) * TURN;
				ctx.beginPath();
				ctx.ellipse(
					cx + Math.cos(a) * r * 0.5,
					cy + Math.sin(a) * r * 0.5 * flat,
					r * 0.56,
					r * 0.5,
					a,
					0,
					TURN,
				);
				ctx.fill();
			}
		}
	}
};

const paintNemophila: Painter = (ctx, random) => {
	const flat = flowers.nemophila.wide / flowers.nemophila.tall;
	// A low cushion of small lobed leaves.
	for (let i = 0; i < 70; i++) {
		const x = 14 + random() * (TILE - 28);
		const dome = 1 - ((x - TILE / 2) / (TILE / 2)) ** 2;
		const y = TILE - random() * 150 * (0.35 + 0.65 * dome);
		drawBroadLeaf(
			ctx,
			x,
			y + 24,
			(random() - 0.5) * 1.8,
			30 + random() * 24,
			12 + random() * 6,
			0.36 + random() * 0.14,
			0.5 + random() * 0.3,
			true,
		);
	}
	for (let i = 0; i < 17; i++) {
		const x = 20 + ((i * 0.618) % 1) * (TILE - 40);
		const dome = 1 - ((x - TILE / 2) / (TILE / 2)) ** 2;
		const y = TILE - 62 - (0.3 + 0.7 * random()) * 140 * (0.3 + 0.7 * dome);
		drawStem(ctx, x + (random() - 0.5) * 20, x, y, 1.8);
		drawBloom(ctx, random, flat, {
			x,
			y,
			r: 11.5 + random() * 3,
			open: 0.5 + random() * 0.3,
			tip: (random() - 0.5) * 0.5,
			petals: 5,
			broad: 0.36,
			eye: 0.34,
		});
	}
};

const paintHydrangea: Painter = (ctx, random) => {
	const flat = flowers.hydrangea.wide / flowers.hydrangea.tall;
	for (let i = 0; i < 9; i++)
		drawStem(ctx, 104 + i * 6, 40 + i * 22, 120 + random() * 40, 3, 0.4);
	// A round bush of big toothed leaves, dark within, lighter outside.
	for (let i = 0; i < 26; i++)
		drawBroadLeaf(
			ctx,
			TILE / 2 + (random() - 0.5) * 130,
			TILE - 8 - random() * 74,
			(random() - 0.5) * 2.6,
			38 + random() * 14,
			24 + random() * 8,
			0.4,
			0.32 + random() * 0.16,
			true,
		);
	const leaves = 74;
	for (let i = 0; i < leaves; i++) {
		const t = i / leaves;
		const a = Math.PI * (1.02 - 1.04 * ((i * 0.618) % 1));
		const out = 0.35 + 0.6 * t;
		const x = TILE / 2 + Math.cos(a) * 76 * out;
		const y = TILE - 34 - Math.sin(a) * 158 * out;
		drawBroadLeaf(
			ctx,
			x,
			y,
			Math.cos(a) * 1.5 + (random() - 0.5) * 0.9,
			40 + random() * 16,
			25 + random() * 8,
			0.36 + random() * 0.12,
			0.36 + 0.36 * t + random() * 0.12,
			true,
		);
	}
	// Its round heads, each of many small four-petalled flowers.
	for (const [i, [px, py]] of (
		[
			[0.5, 0.2],
			[0.3, 0.27],
			[0.7, 0.25],
			[0.15, 0.45],
			[0.85, 0.43],
			[0.5, 0.45],
			[0.3, 0.62],
			[0.72, 0.64],
		] as const
	).entries()) {
		const x = px * TILE + (random() - 0.5) * 10;
		const y = py * TILE + (random() - 0.5) * 10;
		const r = 20 + random() * 6 - (i > 5 ? 4 : 0);
		ctx.fillStyle = pack(0.26, HUE, PETAL, 1);
		ctx.beginPath();
		ctx.ellipse(x, y, r * 0.9, r * 0.78 * flat, 0, 0, TURN);
		ctx.fill();
		const many = 46;
		for (let k = 0; k < many; k++) {
			const far = Math.sqrt((k + 0.5) / many);
			const a = k * 2.4;
			const fx = Math.cos(a) * far;
			const fy = Math.sin(a) * far * 0.86;
			// The light falls from above: a ball, not a disc.
			const lit = 0.62 - 0.36 * fy - 0.1 * far + 0.14 * (random() - 0.5);
			const q = 4.4 + random() * 1.2;
			ctx.fillStyle = pack(lit, HUE, PETAL, 1);
			for (const s of [0, 1, 2, 3]) {
				const b = a + (s / 4) * TURN;
				ctx.beginPath();
				ctx.arc(
					x + fx * r + Math.cos(b) * q * 0.55,
					y + (fy * r + Math.sin(b) * q * 0.55) * flat,
					q * 0.52,
					0,
					TURN,
				);
				ctx.fill();
			}
			ctx.fillStyle = pack(lit * 0.72, HUE, PETAL, 0.9);
			ctx.beginPath();
			ctx.arc(x + fx * r, y + fy * r * flat, 1, 0, TURN);
			ctx.fill();
		}
	}
};

const paintSunflower: Painter = (ctx, random) => {
	const flat = flowers.sunflower.wide / flowers.sunflower.tall;
	for (const [i, [x, y, r]] of (
		[
			[70, 66, 33],
			[190, 48, 36],
			[128, 104, 29],
		] as const
	).entries()) {
		const foot = 100 + i * 28;
		drawStem(ctx, foot, x, y, 5.5, 0.6);
		for (let k = 0; k < 6; k++) {
			const t = 0.22 + k * 0.11;
			const side = (k + i) % 2 ? 1 : -1;
			drawBroadLeaf(
				ctx,
				foot + (x - foot) * t * t,
				TILE + (y - TILE) * t,
				side * (1.15 + random() * 0.55),
				(50 - k * 4) * (0.85 + random() * 0.3),
				25 - k * 1.5,
				0.4 + random() * 0.08,
				0.52 + 0.05 * k + random() * 0.1,
				false,
			);
		}
		const tip = (random() - 0.5) * 0.4;
		for (const [ring, petals] of [
			[1, 19],
			[0.86, 15],
		] as const)
			drawBloom(ctx, random, flat, {
				x,
				y,
				r: r * ring,
				open: 0.92,
				tip,
				petals,
				broad: 0.13,
				eye: 0.46,
			});
		// The disc: darker in the middle, seeds in rings.
		for (let k = 0; k < 60; k++) {
			const far = Math.sqrt(k / 60) * r * 0.44;
			ctx.fillStyle = pack(0.5 + 0.5 * (k / 60), EYE, PETAL, 1);
			ctx.beginPath();
			ctx.arc(
				x + Math.cos(k * 2.4) * far,
				y + Math.sin(k * 2.4) * far * flat * 0.92,
				1.2,
				0,
				TURN,
			);
			ctx.fill();
		}
	}
};

const paintSpiderLily: Painter = (ctx, random) => {
	const flat = flowers.spiderLily.wide / flowers.spiderLily.tall;
	// Bare stems out of some low grass.
	for (let i = 0; i < 14; i++) {
		const x = 60 + i * 10 + (random() - 0.5) * 8;
		const lean = (x - TILE / 2) * 0.4;
		drawBlade(ctx, x, 34 + random() * 44, 4, lean, lean * 0.4, GREEN, 0.6);
	}
	for (const [i, high] of [178, 206, 164, 196, 172].entries()) {
		const x = 44 + i * 42 + (random() - 0.5) * 12;
		const y = TILE - high;
		drawStem(ctx, 92 + i * 18, x, y, 3.4, 0.66);
		// Narrow petals curled right back, and long threads that rise round them like a crown.
		ctx.lineCap = "round";
		for (let k = 0; k < 26; k++) {
			const a = -Math.PI / 2 + ((k + 0.5) / 26 - 0.5) * 4.2;
			const r = 19 + random() * 6;
			const cx = x + Math.cos(a) * r;
			const cy = y + Math.sin(a) * r * 0.8 * flat;
			const curl = Math.cos(a) > 0 ? 1 : -1;
			ctx.strokeStyle = pack(0.56 + 0.34 * random(), HUE, PETAL, 1);
			ctx.lineWidth = 3;
			ctx.beginPath();
			ctx.moveTo(x, y);
			ctx.quadraticCurveTo(cx, cy, cx + curl * 5, cy + 9 * flat);
			ctx.stroke();
		}
		for (let k = 0; k < 20; k++) {
			const a = -Math.PI / 2 + ((k + 0.5) / 20 - 0.5) * 3.5;
			const r = 33 + random() * 7;
			const tx = x + Math.cos(a) * r;
			const ty = y + (Math.sin(a) * r * 0.75 - 9) * flat;
			ctx.strokeStyle = pack(0.9, 0.9, PETAL, 0.9);
			ctx.lineWidth = 1.1;
			ctx.beginPath();
			ctx.moveTo(x, y);
			ctx.quadraticCurveTo(x + Math.cos(a) * r * 0.9, y + 2, tx, ty);
			ctx.stroke();
		}
	}
};

const paintCosmos: Painter = (ctx, random) => {
	const flat = flowers.cosmos.wide / flowers.cosmos.tall;
	// Leaves as fine as threads, in a cloud round the stems.
	ctx.lineCap = "round";
	for (let i = 0; i < 260; i++) {
		const high = random();
		const x = TILE / 2 + (random() - 0.5) * (120 + 90 * high);
		const y = TILE - high * 168;
		const a = -Math.PI / 2 + (random() - 0.5) * 2.4;
		const long = 14 + random() * 20;
		ctx.strokeStyle = pack(
			0.42 + 0.4 * high * random() + 0.16,
			0.36 + random() * 0.14,
			0,
			1,
		);
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.moveTo(x, y);
		ctx.lineTo(x + Math.cos(a) * long, y + Math.sin(a) * long);
		ctx.stroke();
	}
	for (let i = 0; i < 11; i++) {
		const x = 24 + i * 20.5 + (random() - 0.5) * 12;
		const y = 26 + ((i * 0.618) % 1) * 92;
		drawStem(ctx, 92 + i * 7, x, y, 2.2, 0.64);
		drawBloom(ctx, random, flat, {
			x,
			y,
			r: 15 + random() * 4,
			open: 0.55 + random() * 0.42,
			tip: (random() - 0.5) * 1.3,
			petals: 8,
			broad: 0.21,
			eye: 0.22,
		});
	}
};

const paintNarcissus: Painter = (ctx, random) => {
	const flat = flowers.narcissus.wide / flowers.narcissus.tall;
	const blades = 22;
	for (let i = 0; i < blades; i++) {
		const u = (i + random() * 0.7) / blades;
		const x = 74 + u * 108;
		const lean = (u - 0.5) * 84;
		drawBlade(
			ctx,
			x,
			118 + random() * 82,
			7 + random() * 3,
			lean,
			lean * (0.3 + 0.5 * random()),
			0.42 + random() * 0.08,
			0.56 + random() * 0.26,
		);
	}
	for (const [i, high] of [196, 214, 178, 206, 186].entries()) {
		const x = 40 + i * 43 + (random() - 0.5) * 14;
		const y = TILE - high;
		drawStem(ctx, 96 + i * 16, x, y, 3, 0.68);
		drawBloom(ctx, random, flat, {
			x,
			y,
			r: 19 + random() * 3,
			open: 0.66 + random() * 0.3,
			tip: (random() - 0.5) * 1.2,
			petals: 6,
			broad: 0.25,
			eye: 0.3,
		});
	}
};

/** In the order of `flowers`. */
export const flowerPainters: readonly Painter[] = [
	paintRape,
	paintNemophila,
	paintHydrangea,
	paintSunflower,
	paintSpiderLily,
	paintCosmos,
	paintNarcissus,
];
