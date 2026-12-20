/** A point or a direction, in metres. */
export type V = [number, number, number];

/**
 * Builds the roadside's shapes into one mesh's arrays: boxes, poles, discs, plates, bands along
 * the road and shapes swept along it. Each vertex carries a colour and a finish (see Finish in
 * roadside.ts) for fixtureFragment.
 */
export function builder() {
	const position: number[] = [];
	const normal: number[] = [];
	const colour: number[] = [];
	const kind: number[] = [];
	const index: number[] = [];
	const vertex = (p: V, n: V, c: V, k: number) => {
		position.push(...p);
		normal.push(...n);
		colour.push(...c);
		kind.push(k);
		return position.length / 3 - 1;
	};
	const quad = (a: V, b: V, c: V, d: V, n: V, col: V, k: number) => {
		const i = vertex(a, n, col, k);
		vertex(b, n, col, k);
		vertex(c, n, col, k);
		vertex(d, n, col, k);
		index.push(i, i + 1, i + 2, i, i + 2, i + 3);
	};
	return {
		quad,
		/** A box standing on `foot`, its length along `along` (level), its width across, its height up. */
		box(
			foot: V,
			along: V,
			length: number,
			width: number,
			height: number,
			col: V,
			k: number,
		) {
			const across: V = [-along[2], 0, along[0]];
			const corner = (a: number, w: number, h: number): V => [
				foot[0] + along[0] * a * length * 0.5 + across[0] * w * width * 0.5,
				foot[1] + h * height,
				foot[2] + along[2] * a * length * 0.5 + across[2] * w * width * 0.5,
			];
			const faces: [V, V, V, V, V][] = [
				[
					corner(1, -1, 0),
					corner(1, 1, 0),
					corner(1, 1, 1),
					corner(1, -1, 1),
					along,
				],
				[
					corner(-1, 1, 0),
					corner(-1, -1, 0),
					corner(-1, -1, 1),
					corner(-1, 1, 1),
					[-along[0], 0, -along[2]],
				],
				[
					corner(-1, 1, 0),
					corner(1, 1, 0),
					corner(1, 1, 1),
					corner(-1, 1, 1),
					across,
				],
				[
					corner(1, -1, 0),
					corner(-1, -1, 0),
					corner(-1, -1, 1),
					corner(1, -1, 1),
					[-across[0], 0, -across[2]],
				],
				[
					corner(-1, -1, 1),
					corner(-1, 1, 1),
					corner(1, 1, 1),
					corner(1, -1, 1),
					[0, 1, 0],
				],
			];
			for (const [a, b, c, d, n] of faces) quad(a, b, c, d, n, col, k);
		},
		/** A round pole standing on `foot`, closed on top with a slightly rounded cap if `capped`. */
		pole(
			foot: V,
			radius: number,
			height: number,
			col: V,
			k: number,
			sides = 6,
			capped = false,
		) {
			if (capped) {
				const top = vertex(
					[foot[0], foot[1] + height + radius * 0.35, foot[2]],
					[0, 1, 0],
					col,
					k,
				);
				for (let i = 0; i <= sides; i++) {
					const a = (i / sides) * Math.PI * 2;
					vertex(
						[
							foot[0] + Math.cos(a) * radius,
							foot[1] + height,
							foot[2] + Math.sin(a) * radius,
						],
						[Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6],
						col,
						k,
					);
					if (i > 0) index.push(top, top + i + 1, top + i);
				}
			}
			for (let i = 0; i < sides; i++) {
				const a0 = (i / sides) * Math.PI * 2;
				const a1 = ((i + 1) / sides) * Math.PI * 2;
				const mid = (a0 + a1) / 2;
				const at = (a: number, h: number): V => [
					foot[0] + Math.cos(a) * radius,
					foot[1] + h,
					foot[2] + Math.sin(a) * radius,
				];
				quad(
					at(a0, 0),
					at(a1, 0),
					at(a1, height),
					at(a0, height),
					[Math.cos(mid), 0, Math.sin(mid)],
					col,
					k,
				);
			}
		},
		/** A flat disc at `centre` facing `facing` (level). */
		disc(centre: V, facing: V, radius: number, col: V, k: number, sides = 14) {
			const right: V = [-facing[2], 0, facing[0]];
			const c = vertex(centre, facing, col, k);
			for (let i = 0; i <= sides; i++) {
				const a = (i / sides) * Math.PI * 2;
				vertex(
					[
						centre[0] + right[0] * Math.cos(a) * radius,
						centre[1] + Math.sin(a) * radius,
						centre[2] + right[2] * Math.cos(a) * radius,
					],
					facing,
					col,
					k,
				);
				if (i > 0) index.push(c, c + i, c + i + 1);
			}
		},
		/** A level plate turned 45° (a warning sign), facing `facing`. */
		diamond(centre: V, facing: V, half: number, col: V, k: number) {
			const right: V = [-facing[2], 0, facing[0]];
			const at = (r: number, u: number): V => [
				centre[0] + right[0] * r + facing[0] * 0.01,
				centre[1] + u,
				centre[2] + right[2] * r + facing[2] * 0.01,
			];
			quad(
				at(0, -half),
				at(half, 0),
				at(0, half),
				at(-half, 0),
				facing,
				col,
				k,
			);
		},
		/** A band along a row of points from `bottom` to `top` above each: rails, a deck's side, a parapet. */
		band(
			points: V[],
			bottom: number,
			top: number,
			facing: V[],
			col: V,
			k: number,
		) {
			for (let i = 0; i + 1 < points.length; i++) {
				const a = points[i]!;
				const b = points[i + 1]!;
				quad(
					[a[0], a[1] + bottom, a[2]],
					[b[0], b[1] + bottom, b[2]],
					[b[0], b[1] + top, b[2]],
					[a[0], a[1] + top, a[2]],
					facing[i]!,
					col,
					k,
				);
			}
		},
		/**
		 * A shape swept along a row of points: each `profile` point lies `out` towards `toward[i]` and
		 * `up` above the row's point, and the faces are shaded smooth across the shape.
		 */
		sweep(
			points: V[],
			toward: V[],
			profile: [number, number][],
			col: V,
			k: number,
		) {
			const first = position.length / 3;
			const count = profile.length;
			for (let i = 0; i < points.length; i++) {
				const at = points[i]!;
				const t = toward[i]!;
				for (let j = 0; j < count; j++) {
					const [out, up] = profile[j]!;
					// The shape's own slope here, from its neighbours: its face is square to it.
					const [o0, u0] = profile[Math.max(0, j - 1)]!;
					const [o1, u1] = profile[Math.min(count - 1, j + 1)]!;
					const l = Math.hypot(o1 - o0, u1 - u0) || 1;
					const nOut = (u1 - u0) / l;
					const nUp = -(o1 - o0) / l;
					vertex(
						[at[0] + t[0] * out, at[1] + up, at[2] + t[2] * out],
						[t[0] * nOut, nUp, t[2] * nOut],
						col,
						k,
					);
				}
			}
			for (let i = 0; i + 1 < points.length; i++)
				for (let j = 0; j + 1 < count; j++) {
					const a = first + i * count + j;
					const b = a + count;
					index.push(a, b, a + 1, a + 1, b, b + 1);
				}
		},
		/** A level strip between two rows of points: a parapet's top, a deck's underside. */
		ribbon(left: V[], right: V[], up: V, col: V, k: number) {
			for (let i = 0; i + 1 < left.length; i++)
				quad(left[i]!, right[i]!, right[i + 1]!, left[i + 1]!, up, col, k);
		},
		finish() {
			return {
				position: new Float32Array(position),
				normal: new Float32Array(normal),
				colour: new Float32Array(colour),
				kind: new Float32Array(kind),
				index: new Uint32Array(index),
			};
		},
	};
}
