/** Marks that look like writing and cannot be read: the train's station signs and the megacity's boards. */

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

export function drawIdeograph(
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

/** Smooth curved abstract kana silhouettes for vertical pillar plates (non-readable). */
export function drawKanaMark(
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
