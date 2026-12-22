import {
	CanvasTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	NoColorSpace,
	RepeatWrapping,
} from "three";
import { createRandom } from "../backdrop-gl";

/**
 * The ground among the grass's blades: a mat of blades lying every way, drawn once at startup as a
 * picture that fits on to itself on every side (see grassFloor in ./meadow-glsl.ts, which lays it).
 * - R: how bright it is, the lowest blades the darkest
 * - G: each blade's turn to be dead, from 0 (the first of the season) to 1
 * - B: bare earth showing between the blades
 *
 * Its small copies tend to one even tone, so the pattern goes by itself where it would be too fine
 * to see.
 */
const SIDE = 512;
const BLADES = 3600;

export function createGrassFloor(): CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = SIDE;
	canvas.height = SIDE;
	const ctx = canvas.getContext("2d")!;
	const random = createRandom(5303);
	const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)));
	ctx.fillStyle = `rgb(${byte(0.3)},${byte(0.5)},255)`;
	ctx.fillRect(0, 0, SIDE, SIDE);
	for (let i = 0; i < BLADES; i++) {
		const up = i / BLADES;
		const x = random() * SIDE;
		const y = random() * SIDE;
		const way = random() * Math.PI * 2;
		const long = 34 + 84 * random() ** 1.5;
		const wide = 1.5 + 2.4 * random();
		const bend = (random() - 0.5) * 0.5 * long;
		const [dx, dy] = [Math.cos(way), Math.sin(way)];
		const bright = 0.34 + 0.42 * up ** 1.5 + 0.22 * (random() - 0.5);
		ctx.fillStyle = `rgb(${byte(bright)},${byte(random())},0)`;
		ctx.beginPath();
		// What crosses an edge comes in again on the other side.
		const reach = long / 2 + Math.abs(bend) + 4;
		for (const ox of [-SIDE, 0, SIDE])
			for (const oy of [-SIDE, 0, SIDE]) {
				const cx = x + ox;
				const cy = y + oy;
				if (cx < -reach || cx > SIDE + reach) continue;
				if (cy < -reach || cy > SIDE + reach) continue;
				const [ax, ay] = [cx - (dx * long) / 2, cy - (dy * long) / 2];
				ctx.moveTo(ax, ay);
				ctx.quadraticCurveTo(
					cx - dy * (bend + wide),
					cy + dx * (bend + wide),
					cx + (dx * long) / 2,
					cy + (dy * long) / 2,
				);
				ctx.quadraticCurveTo(
					cx - dy * (bend - wide),
					cy + dx * (bend - wide),
					ax,
					ay,
				);
			}
		ctx.fill();
	}
	const texture = new CanvasTexture(canvas);
	texture.colorSpace = NoColorSpace;
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.anisotropy = 4;
	return texture;
}
