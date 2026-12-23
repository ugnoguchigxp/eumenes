export const tau = 2 * Math.PI;
const { sin, cos } = Math;
export const pos = (r, y, a) => [r * sin(a), y, r * cos(a)];
export const q = (y) => [0, sin(y * 0.5), 0, cos(y * 0.5)];
export const dark = [2, 3, 7, 255],
	body = [7, 11, 21, 255],
	slate = [21, 29, 48, 255],
	ivory = [215, 182, 150, 255],
	cream = [246, 213, 178, 255],
	copper = [201, 88, 17, 255],
	honey = [255, 171, 36, 255],
	aqua = [27, 223, 255, 255],
	ice = [177, 255, 255, 255],
	blue = [1, 68, 195, 255],
	jade = [2, 110, 126, 255],
	indigo = [35, 41, 196, 255],
	gold = [255, 108, 8, 255];
export const opacity = (rgb, a) => [...rgb.slice(0, 3), a];
export const mat = 0,
	led = 1,
	fog = 2;
export const per = (n, fn) =>
	Array.from({ length: n }, (_, i) => fn((i * tau) / n, i));
export function strip(
	arr,
	material,
	n,
	rows,
	from = 0,
	span = tau,
	caps = false,
) {
	const points = [],
		indices = [],
		colors = [];
	const len = rows.length;
	for (let i = 0; i <= n; i++) {
		const a = from + (span * i) / n;
		rows.forEach(([r, y, c], j) => {
			const k = points.length;
			points.push(pos(r, y, a));
			colors.push(typeof c === "function" ? c(i / n) : c);
			if (i && j) indices.push(k - len - 1, k - 1, k, k - len - 1, k, k - len);
		});
	}
	if (caps)
		for (let i = 1; i < len - 1; i++)
			indices.push(0, i, i + 1, n * len, n * len + i + 1, n * len + i);
	arr.push({ material, points, indices, colors });
}
export function rim(
	arr,
	material,
	r1,
	r2,
	y,
	c,
	from = 0,
	span = tau,
	n = Math.max(1, Math.ceil(span * 11)),
) {
	strip(
		arr,
		material,
		n,
		[
			[r2, y, c],
			[r1, y, c],
		],
		from,
		span,
	);
}
export function panel(arr, material, r, y, h, from, span, c, n = 4) {
	strip(
		arr,
		material,
		n,
		[
			[r, y, c],
			[r, y + h, c],
		],
		from,
		span,
	);
}
