/** How the pictures of grass and flowers (./grass-atlas.ts, ./flower-pictures.ts) are drawn: blades and leaves. */

/** The pictures are laid out in units of 1/256 of a tile, and drawn this many times as fine. */
export const TILE = 256;
export const GRASS_FINE = 2;

const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
/** A picture's values as a colour: brightness, dryness and accent, see ./grass-atlas.ts. */
export const pack = (r: number, g: number, b: number, a = 1) =>
	`rgba(${clampByte(r * 255)},${clampByte(g * 255)},${clampByte(b * 255)},${a})`;

export type Ctx = CanvasRenderingContext2D;
/** Paints one tile. The second row of random numbers is for what was added later, so that the first stays as it was. */
export type Painter = (
	ctx: Ctx,
	random: () => number,
	more: () => number,
) => void;

/** Draws a curved, tapering grass blade, drawn in to a sheath at its foot (x0, yBase). */
export function drawBlade(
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
		const w = wBase * (1 - 0.86 * t ** 1.35) * Math.min(1, 0.3 + 2.1 * t);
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
	// A blade is folded along its middle: the half turned down is darker.
	const away = bend + lean > 0 ? right : left;
	ctx.fillStyle = pack(aoBase * 0.62, hueG, accentB, 0.4);
	ctx.beginPath();
	ctx.moveTo(x0, yBase);
	for (let i = 1; i <= steps; i++) ctx.lineTo(away[i]![0], away[i]![1]);
	for (let i = steps; i > 0; i--)
		ctx.lineTo((left[i]![0] + right[i]![0]) / 2, left[i]![1]);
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
export function drawBroadLeaf(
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
	// Each leaf stands off from those below it, and is folded along a pale midrib.
	ctx.strokeStyle = pack(ao * 0.42, hueG, 0, 0.7);
	ctx.lineWidth = 1.3;
	ctx.stroke();
	ctx.fillStyle = pack(ao * 0.5, hueG, 0, 0.45);
	ctx.beginPath();
	ctx.moveTo(0, 4);
	for (let i = 1; i <= segs; i++) {
		const t = i / segs;
		const env = Math.sin(Math.PI * t ** 0.78);
		ctx.lineTo(Math.sign(angle || 1) * wide * 0.44 * env, -len * t);
	}
	ctx.lineTo(0, -len - 4);
	ctx.closePath();
	ctx.globalCompositeOperation = "source-atop";
	ctx.fill();
	ctx.strokeStyle = pack(Math.min(0.98, ao * 1.3), hueG, 0, 0.7);
	ctx.lineWidth = 1.4;
	ctx.beginPath();
	ctx.moveTo(0, 0);
	ctx.lineTo(0, -len * 0.92);
	ctx.stroke();
	ctx.restore();
}
