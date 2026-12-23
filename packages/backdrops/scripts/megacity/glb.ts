/**
 * Packs one of the megacity's props: corners that came out alike are joined, a plainer shape for the
 * middle distance is drawn from the near one's own corners, and all of it goes into one GLB as meshopt
 * packs it. ../../src/parts/megacity/load.ts reads it again.
 */
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

/** As ./kit.py puts it down: metres, colours linear and in bytes, `look` in bytes. */
export type Plain = {
	position: number[];
	normal: number[];
	color: number[];
	look: number[];
	index: number[];
};
export type Built = {
	near: Plain;
	far: Plain;
	/** What stands in the near one over and over: x, y, z, turn, lean, size, how open and how lit it is there. */
	pieces: { shape: Plain; places: number[][] }[];
};
/** Metres to a step of a corner's place. */
const STEP = 0.0006;

/** One shape's corners in the order that packs best, 14 numbers each: steps, normal, colour, look. */
type Shape = { rows: number[][]; index: Uint32Array };

/** Joins the corners that are alike. */
function welded(from: Plain, low: number[]): Shape {
	const seen = new Map<string, number>();
	const rows: number[][] = [];
	const at = Array.from({ length: from.position.length / 3 }, (_, i) => {
		const place = low.map((v, k) =>
			Math.round((from.position[3 * i + k]! - v) / STEP),
		);
		const normal = [0, 1, 2].map((k) => from.normal[3 * i + k]!);
		const rest = [
			...from.color.slice(4 * i, 4 * i + 4),
			...from.look.slice(4 * i, 4 * i + 4),
		];
		const key = `${place}|${normal.map((v) => Math.round(v * 60))}|${rest}`;
		let found = seen.get(key);
		if (found === undefined) {
			found = rows.length;
			seen.set(key, found);
			rows.push([...place, ...normal, ...rest]);
		}
		return found;
	});
	const index: number[] = [];
	const same = (a: number, b: number) =>
		[0, 1, 2].every((k) => rows[a]![k] === rows[b]![k]);
	for (let i = 0; i < from.index.length; i += 3) {
		const [a, b, c] = [0, 1, 2].map((k) => at[from.index[i + k]!]!) as [
			number,
			number,
			number,
		];
		if (!same(a, b) && !same(b, c) && !same(c, a)) index.push(a, b, c);
	}
	const ordered = Uint32Array.from(index);
	const [remap, count] = MeshoptEncoder.reorderMesh(ordered, true, true);
	const sorted = Array.from({ length: count }, () => [] as number[]);
	for (const [i, row] of rows.entries())
		if (remap[i] !== 0xffffffff) sorted[remap[i]!] = row;
	return { rows: sorted, index: ordered };
}

/** The same corners, fewer triangles: for where nobody makes out a bolt. */
function plainer({ rows, index }: Shape, share: number) {
	const position = Float32Array.from(
		rows.flatMap((row) => row.slice(0, 3).map((v) => v * STEP)),
	);
	const looks = Float32Array.from(
		rows.flatMap((row) => [
			...row.slice(3, 6),
			...row.slice(6, 9).map((v) => v / 255),
			(row[10]! & 15) / 15,
		]),
	);
	return MeshoptSimplifier.simplifyWithAttributes(
		index,
		position,
		3,
		looks,
		7,
		[0.08, 0.08, 0.08, 0.4, 0.4, 0.4, 0.4],
		null,
		Math.floor((index.length * share) / 3) * 3,
		0.35,
		["Prune", "Permissive"],
	)[0];
}

/**
 * One GLB. All its shapes share one list of corners and one of triangles, of which each mesh takes its
 * part: near, mid and far. What stands in a prop over and over is no mesh of its own, which would take
 * more room than its triangles: `extras.pieces` says which triangles it has and where it stands.
 */
export function packed(name: string, built: Built, share: number) {
	const all = [built.near, built.far, ...built.pieces.map((p) => p.shape)];
	const low = [0, 1, 2].map((k) =>
		all.reduce(
			(least, { position }) =>
				position.reduce((l, v, i) => (i % 3 === k ? Math.min(l, v) : l), least),
			Infinity,
		),
	);
	const [near, far, ...pieces] = all.map((shape) => welded(shape, low)) as [
		Shape,
		Shape,
		...Shape[],
	];
	const rows: number[][] = [];
	const index: number[] = [];
	/** Puts triangles into the list; where they are in it. */
	const part = (list: Uint32Array, base: number) => {
		for (const at of list) index.push(base + at);
		return [index.length - list.length, list.length] as const;
	};
	const parts = [{ name: "near", range: part(near.index, 0) }];
	rows.push(...near.rows);
	const bases = pieces.map((piece) => {
		rows.push(...piece.rows);
		return rows.length - piece.rows.length;
	});
	/** Of each piece its triangles near by and some way off, and the number of its places. */
	const standing = pieces.map((piece, i) => [
		...part(piece.index, bases[i]!),
		...part(plainer(piece, share * 1.2), bases[i]!),
		built.pieces[i]!.places.length,
	]);
	parts.push({ name: "far", range: part(far.index, rows.length) });
	rows.push(...far.rows);
	parts.push({ name: "mid", range: part(plainer(near, share), 0) });
	const count = rows.length;
	if (count > 65535) throw new Error(`${name}: ${count} corners`);

	const chunks: Uint8Array[] = [];
	const views: object[] = [];
	let length = 0;
	let whole = 0;
	const view = (
		data: Uint8Array,
		many: number,
		stride: number,
		mode: "ATTRIBUTES" | "TRIANGLES",
		/** How the corners' numbers were made ready, or `false` for a mere list. */
		filter?: "OCTAHEDRAL" | false,
	) => {
		const bytes =
			mode === "ATTRIBUTES"
				? MeshoptEncoder.encodeVertexBufferLevel(data, many, stride, 3, 1)
				: MeshoptEncoder.encodeGltfBuffer(data, many, stride, mode, 1);
		const raw = many * stride;
		views.push({
			buffer: 1,
			byteOffset: whole,
			byteLength: raw,
			...(mode === "ATTRIBUTES" && filter !== false && { byteStride: stride }),
			extensions: {
				KHR_meshopt_compression: {
					buffer: 0,
					byteOffset: length,
					byteLength: bytes.length,
					byteStride: stride,
					count: many,
					mode,
					...(filter && { filter }),
				},
			},
		});
		whole += Math.ceil(raw / 4) * 4;
		const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
		padded.set(bytes);
		chunks.push(padded);
		length += padded.length;
		return views.length - 1;
	};
	const bytesOf = ({ buffer, byteOffset, byteLength }: ArrayBufferView) =>
		new Uint8Array(buffer as ArrayBuffer, byteOffset, byteLength);
	const four = (from: number, size: number) =>
		rows.flatMap((row) => [
			...row.slice(from, from + size),
			...Array<number>(4 - size).fill(0),
		]);
	const corner = { count, type: "VEC4", componentType: 5121, normalized: true };
	const accessors: object[] = [
		{
			bufferView: view(
				bytesOf(Uint16Array.from(four(0, 3))),
				count,
				8,
				"ATTRIBUTES",
			),
			componentType: 5123,
			count,
			type: "VEC3",
			min: [0, 0, 0],
			max: [0, 1, 2].map((k) =>
				rows.reduce((most, row) => Math.max(most, row[k]!), 0),
			),
		},
		{
			bufferView: view(
				MeshoptEncoder.encodeFilterOct(
					Float32Array.from(four(3, 3)),
					count,
					4,
					7,
				),
				count,
				4,
				"ATTRIBUTES",
				"OCTAHEDRAL",
			),
			componentType: 5120,
			normalized: true,
			count,
			type: "VEC3",
		},
		...[6, 10].map((from) => ({
			bufferView: view(Uint8Array.from(four(from, 4)), count, 4, "ATTRIBUTES"),
			...corner,
		})),
	];
	const attributes = { POSITION: 0, NORMAL: 1, COLOR_0: 2, _LOOK: 3 };
	const corners = view(
		bytesOf(Uint16Array.from(index)),
		index.length,
		2,
		"TRIANGLES",
	);
	const list = (from: number, count: number) =>
		accessors.push({
			bufferView: corners,
			byteOffset: from * 2,
			componentType: 5123,
			count,
			type: "SCALAR",
		}) - 1;
	const meshes = parts.map(({ range }) => ({
		primitives: [{ attributes, indices: list(...range) }],
	}));
	// Where the pieces stand, in thousandths, eight numbers to a place, all of them in one list.
	const places = built.pieces.flatMap((piece) => piece.places);
	const extras = places.length && {
		pieces: {
			corners: list(0, index.length),
			places:
				accessors.push({
					bufferView: view(
						bytesOf(
							Int16Array.from(places.flat().map((v) => Math.round(v * 1000))),
						),
						places.length,
						16,
						"ATTRIBUTES",
						false,
					),
					componentType: 5122,
					count: places.length * 8,
					type: "SCALAR",
				}) - 1,
			parts: standing,
		},
	};
	const text = JSON.stringify({
		asset: { version: "2.0" },
		extensionsUsed: ["KHR_meshopt_compression", "KHR_mesh_quantization"],
		extensionsRequired: ["KHR_meshopt_compression", "KHR_mesh_quantization"],
		scene: 0,
		scenes: [{ nodes: meshes.map((_, i) => i) }],
		nodes: parts.map((part, mesh) => ({
			name: `${name}_${part.name}`,
			mesh,
			translation: low.map((v) => +v.toFixed(5)),
			scale: [STEP, STEP, STEP],
		})),
		meshes,
		accessors,
		bufferViews: views,
		buffers: [
			{ byteLength: length },
			{
				byteLength: whole,
				extensions: { KHR_meshopt_compression: { fallback: true } },
			},
		],
		...(extras && { extras }),
	});
	const json = new TextEncoder().encode(
		text.padEnd(Math.ceil(text.length / 4) * 4),
	);
	const out = new Uint8Array(28 + json.length + length);
	const head = new DataView(out.buffer);
	for (const [at, value] of [
		[0, 0x46546c67],
		[4, 2],
		[8, out.length],
		[12, json.length],
		[16, 0x4e4f534a],
		[20 + json.length, length],
		[24 + json.length, 0x004e4942],
	] as const)
		head.setUint32(at, value, true);
	out.set(json, 20);
	let to = 28 + json.length;
	for (const chunk of chunks) {
		out.set(chunk, to);
		to += chunk.length;
	}
	return out;
}
export const ready = () =>
	Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
