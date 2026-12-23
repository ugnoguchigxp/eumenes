/**
 * What stands where writing would, on the train's stations and the towns' boards: dots as of
 * braille, two cells of it to a mark, each dot there or not by chance, but no
 * column empty: a board must not look bare. Nobody is to read them.
 */

/** Where the dots stand and their radius, in shares of the mark's size about its middle. */
const COLUMNS = [-0.36, -0.15, 0.15, 0.36] as const;
const ROW = 0.24;
const RADIUS = 0.082;
/** The ways a column of three dots can be, but for the empty one; and the dots it has on average. */
const WAYS = 7;
const FILLED = 12 / WAYS;

/** The mark that `roll` (0 to 1) comes to, about (cx, cy). */
export function drawMark(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	size: number,
	roll: number,
	colour: string,
) {
	ctx.fillStyle = colour;
	ctx.beginPath();
	for (const [i, column] of COLUMNS.entries()) {
		const dots = 1 + (Math.floor(roll * WAYS ** (i + 1)) % WAYS);
		for (let row = 0; row < 3; row++) {
			if (!((dots >> row) & 1)) continue;
			const x = cx + column * size;
			const y = cy + (row - 1) * ROW * size;
			ctx.moveTo(x + RADIUS * size, y);
			ctx.arc(x, y, RADIUS * size, 0, Math.PI * 2);
		}
	}
	ctx.fill();
}

/** The same for shaders: how much of the mark is at p, which goes from 0 to 1 in it; px is a pixel there. */
export const markGlsl = /* glsl */ `
float markAt(vec2 p, float roll, float px) {
	p -= 0.5;
	// (Its left half is its right half's likeness, but for which dots are there.)
	bool inner = abs(p.x) < ${(COLUMNS[2] + COLUMNS[3]) / 2};
	float row = clamp(floor(p.y / ${ROW} + 0.5), -1.0, 1.0);
	vec2 off = vec2(abs(p.x) - (inner ? ${COLUMNS[2]} : ${COLUMNS[3]}), p.y - row * ${ROW});
	float column = p.x < 0.0 ? (inner ? 1.0 : 0.0) : (inner ? 2.0 : 3.0);
	int dots = 1 + int(mod(floor(roll * pow(${WAYS}.0, column + 1.0)), ${WAYS}.0));
	float there = float((dots >> int(row + 1.5)) & 1);
	float dot_ = there * (1.0 - smoothstep(${RADIUS} - 0.5 * px, ${RADIUS} + 0.5 * px, length(off)));
	// Too small to be told apart, they leave only their weight.
	float within = step(abs(p.x), 0.45) * step(abs(p.y), ${ROW * 1.5});
	return mix(dot_, ${(4 * FILLED * Math.PI * RADIUS ** 2) / (0.9 * ROW * 3)} * within, smoothstep(0.1, 0.18, px));
}
`;
