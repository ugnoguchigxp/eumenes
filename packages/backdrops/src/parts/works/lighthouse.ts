import type { V } from "../vector";
import { beam, tube, turned, type Stuff, type Works } from "./shape";

/** How high over its foot a lighthouse of size 1 has its lamp, and how high it is in all. */
export const LAMP = 14.35;
export const LIGHTHOUSE = 18.25;

/**
 * A white tower with a gallery round its lamp, on `foot`, its door and windows towards `face` (radians from x
 * to z); weathered, or `kept` white.
 */
export function lighthouse(
	works: Works,
	[x, y, z]: V,
	face: number,
	size = 1,
	kept = false,
) {
	const foot: V = [x, y, z];
	const sized = (outline: readonly (readonly [number, number])[]) =>
		outline.map(([r, h]) => [r * size, h * size] as const);
	turned(
		works,
		foot,
		sized([
			[3.1, -2],
			[3.1, 0.5],
			[2.75, 0.7],
			[2.3, 6],
			[1.95, 12.4],
			[2, 12.6],
			[2.75, 12.9],
			[2.75, 13.2],
			[1.5, 13.22],
		]),
		{ stuff: "whitewash", seed: kept ? 1 : 0, sides: 32 },
	);
	turned(
		works,
		foot,
		sized([
			[1.42, 13.2],
			[1.42, 15.5],
		]),
		{ stuff: "lamp", sides: 12 },
	);
	turned(
		works,
		foot,
		sized([
			[1.75, 15.45],
			[1.6, 15.7],
			[0.9, 16.5],
			[0.16, 16.95],
			[0.12, 18.2],
			[0.01, LIGHTHOUSE],
		]),
		{ stuff: "roof", sides: 24 },
	);
	for (let k = 0; k < 14; k++) {
		const at = (n: number, h: number): V => {
			const a = (n / 14) * Math.PI * 2;
			return [
				x + Math.cos(a) * (2.62 * size),
				y + h * size,
				z + Math.sin(a) * (2.62 * size),
			];
		};
		tube(
			works,
			[
				[at(k, 13.1), 0.035 * size],
				[at(k, 14.2), 0.035 * size],
			],
			{ stuff: "iron", sides: 5 },
		);
		for (const h of [13.7, 14.2])
			tube(
				works,
				[
					[at(k, h), 0.028 * size],
					[at(k + 1, h), 0.028 * size],
				],
				{ stuff: "iron", sides: 5 },
			);
	}
	// Its door and its windows, one above the other.
	for (const [h, r, tall, wide] of [
		[1.4, 2.68, 2, 0.95],
		[5.2, 2.37, 0.9, 0.55],
		[9, 2.16, 0.9, 0.55],
	] as const) {
		const c: V = [
			x + Math.cos(face) * (r * size),
			y + h * size,
			z + Math.sin(face) * (r * size),
		];
		const side: V = [
			-Math.sin(face) * wide * 0.5 * size,
			0,
			Math.cos(face) * wide * 0.5 * size,
		];
		beam(
			works,
			[c[0] - side[0], c[1], c[2] - side[2]],
			[c[0] + side[0], c[1], c[2] + side[2]],
			[tall * size, 0.12 * size],
			{ stuff: "plank", shade: 0.7 },
		);
	}
}

/** The small light at a breakwater's end, `high` metres to its top. Answers how high its lamp is. */
export function pierLight(
	works: Works,
	foot: V,
	high: number,
	stuff: Stuff,
): number {
	const paint = { stuff, seed: 1 };
	const lamp = high - 1.35;
	turned(
		works,
		foot,
		[
			[1.5, -0.6],
			[1.5, 0.45],
			[1.45, 0.55],
			[0.8, 0.6],
			[0.62, lamp - 0.55],
			[1.05, lamp - 0.3],
			[1.05, lamp - 0.12],
			[0.42, lamp - 0.1],
		],
		{ ...paint, sides: 20 },
	);
	turned(
		works,
		foot,
		[
			[0.4, lamp - 0.12],
			[0.4, lamp + 0.62],
		],
		{ stuff: "lamp", sides: 10 },
	);
	turned(
		works,
		foot,
		[
			[0.58, lamp + 0.6],
			[0.5, lamp + 0.78],
			[0.1, lamp + 1.02],
			[0.04, high],
		],
		{ ...paint, sides: 14 },
	);
	for (let k = 0; k < 8; k++) {
		const at = (n: number, h: number): V => {
			const a = (n / 8) * Math.PI * 2;
			return [
				foot[0] + Math.cos(a) * 0.98,
				foot[1] + h,
				foot[2] + Math.sin(a) * 0.98,
			];
		};
		tube(
			works,
			[
				[at(k, lamp - 0.2), 0.03],
				[at(k, lamp + 0.55), 0.03],
			],
			{ stuff: "iron", sides: 4 },
		);
		tube(
			works,
			[
				[at(k, lamp + 0.55), 0.03],
				[at(k + 1, lamp + 0.55), 0.03],
			],
			{ stuff: "iron", sides: 4 },
		);
	}
	return lamp;
}
