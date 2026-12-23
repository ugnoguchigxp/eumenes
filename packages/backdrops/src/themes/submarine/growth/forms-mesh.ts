import { BufferGeometry, Float32BufferAttribute } from "three";

/**
 * The triangles of one unit shape as it is being made: rings and bands, in whatever units suit it,
 * then fitted to the unit box and given normals that stay smooth over a rounded body and sharp at
 * an edge.
 */

export type V3 = readonly [number, number, number];
/**
 * What a corner's colour is multiplied by, less one (`aShade`): 0 as the part's own, -0.4 six
 * tenths as bright, 0.3 paler. Three numbers where the hue turns too.
 */
export type Shade = number | V3;

/** Faces that turn further from one another than so many radians keep an edge between them. */
const CREASE = 0.9;

export class Mesh {
	private readonly points: number[] = [];
	private readonly shades: number[] = [];
	private readonly faces: number[] = [];

	point(x: number, y: number, z: number, shade: Shade = 0) {
		this.points.push(x, y, z);
		if (typeof shade === "number") this.shades.push(shade, shade, shade);
		else this.shades.push(...shade);
		return this.points.length / 3 - 1;
	}

	face(a: number, b: number, c: number) {
		this.faces.push(a, b, c);
	}

	/** `count` points round the upright axis through `centre`; `at` gives each one's radius and lift. */
	ring(
		centre: V3,
		count: number,
		at: (k: number, angle: number) => readonly [radius: number, lift: number],
		turn = 0,
		shade: Shade | ((k: number, angle: number) => Shade) = 0,
	) {
		return Array.from({ length: count }, (_, k) => {
			const angle = turn + (k / count) * Math.PI * 2;
			const [r, lift] = at(k, angle);
			return this.point(
				centre[0] + Math.cos(angle) * r,
				centre[1] + lift,
				centre[2] + Math.sin(angle) * r,
				typeof shade === "function" ? shade(k, angle) : shade,
			);
		});
	}

	/** The wall between two closed loops of as many points. */
	band(low: readonly number[], high: readonly number[]) {
		for (let k = 0; k < low.length; k++) {
			const n = (k + 1) % low.length;
			this.face(low[k]!, high[k]!, low[n]!);
			this.face(low[n]!, high[k]!, high[n]!);
		}
	}

	/** Closes a loop to one point. */
	fan(loop: readonly number[], apex: number) {
		for (let k = 0; k < loop.length; k++)
			this.face(loop[k]!, apex, loop[(k + 1) % loop.length]!);
	}

	/**
	 * The geometry, stretched to fill -0.5 to 0.5 across and 0 to 1 high (the part's size then gives
	 * its true proportions), its normals reckoned on the stretched shape. `fit: false` keeps the
	 * points as made.
	 */
	geometry({ fit = true, crease = CREASE } = {}) {
		const natural = this.points;
		const points = fit ? fitted(natural) : natural;
		const faceCount = this.faces.length / 3;
		const flat: V3[] = [];
		const lit: V3[] = [];
		const touching: number[][] = Array.from(
			{ length: points.length / 3 },
			() => [],
		);
		const corners = (f: number) => this.faces.slice(f * 3, f * 3 + 3);
		for (let f = 0; f < faceCount; f++) {
			const [a, b, c] = corners(f) as [number, number, number];
			// Which edges are sharp is judged on the shape as made; the light on it as stretched.
			flat.push(unit(faceNormal(natural, a, b, c)));
			lit.push(faceNormal(points, a, b, c));
			for (const v of [a, b, c]) touching[v]!.push(f);
		}
		const position: number[] = [];
		const normal: number[] = [];
		const shade: number[] = [];
		const index: number[] = [];
		const made = new Map<string, number>();
		for (let f = 0; f < faceCount; f++)
			for (const v of corners(f)) {
				const own = flat[f]!;
				const near = touching[v]!.filter((g) => {
					const n = flat[g]!;
					return (
						g === f ||
						own[0] * n[0] + own[1] * n[1] + own[2] * n[2] > Math.cos(crease)
					);
				});
				const key = `${v}:${near.join()}`;
				let at = made.get(key);
				if (at === undefined) {
					at = position.length / 3;
					made.set(key, at);
					const sum: [number, number, number] = [0, 0, 0];
					for (const g of near)
						for (let k = 0; k < 3; k++) sum[k]! += lit[g]![k]!;
					position.push(points[v * 3]!, points[v * 3 + 1]!, points[v * 3 + 2]!);
					normal.push(...unit(sum));
					for (let k = 0; k < 3; k++)
						shade.push(Math.max(-1, Math.min(1, this.shades[v * 3 + k]!)));
				}
				index.push(at);
			}
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
		geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
		geometry.setAttribute("aShade", new Float32BufferAttribute(shade, 3));
		geometry.setIndex(index);
		return geometry;
	}
}

/** The points stretched to the unit box, the foot staying on the upright axis. */
function fitted(points: readonly number[]) {
	let low = Infinity;
	let high = -Infinity;
	let wide = 0;
	let deep = 0;
	for (let k = 0; k < points.length; k += 3) {
		wide = Math.max(wide, Math.abs(points[k]!));
		low = Math.min(low, points[k + 1]!);
		high = Math.max(high, points[k + 1]!);
		deep = Math.max(deep, Math.abs(points[k + 2]!));
	}
	return points.map((value, k) =>
		k % 3 === 0
			? (value * 0.5) / wide
			: k % 3 === 1
				? (value - low) / (high - low)
				: (value * 0.5) / deep,
	);
}

function cross(a: V3, b: V3): V3 {
	return [
		a[1] * b[2] - a[2] * b[1],
		a[2] * b[0] - a[0] * b[2],
		a[0] * b[1] - a[1] * b[0],
	];
}

function unit(v: V3): V3 {
	const long = Math.hypot(v[0], v[1], v[2]);
	return long > 1e-12 ? [v[0] / long, v[1] / long, v[2] / long] : [0, 1, 0];
}

/** A face's normal, as long as twice its area. */
function faceNormal(p: readonly number[], a: number, b: number, c: number): V3 {
	const edge = (to: number): V3 => [
		p[to * 3]! - p[a * 3]!,
		p[to * 3 + 1]! - p[a * 3 + 1]!,
		p[to * 3 + 2]! - p[a * 3 + 2]!,
	];
	return cross(edge(b), edge(c));
}
