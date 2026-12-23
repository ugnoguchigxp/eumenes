/** bun sizes.ts <file.glb>… : what a GLB's bytes go to (pictures by name, each mesh's attributes). */
import { readFileSync } from "node:fs";
for (const path of process.argv.slice(2)) {
	const b = readFileSync(path);
	const n = b.readUInt32LE(12);
	const j = JSON.parse(b.subarray(20, 20 + n).toString("utf8"));
	const view = (i: number) => {
		const v = j.bufferViews[i];
		return v.extensions?.EXT_meshopt_compression?.byteLength ?? v.byteLength;
	};
	console.log(path.split("/").pop(), b.length, "bytes; json", n);
	let pictures = 0;
	for (const im of j.images ?? []) {
		const s = view(im.bufferView);
		pictures += s;
		console.log("  picture", im.name, im.mimeType, s);
	}
	const seen = new Set<number>();
	let geometry = 0;
	for (const m of j.meshes) {
		const p = m.primitives[0];
		let own = 0;
		const parts: string[] = [];
		for (const [k, a] of [
			...Object.entries(p.attributes),
			["index", p.indices],
		] as [string, number][]) {
			const bv = j.accessors[a].bufferView;
			if (seen.has(bv)) continue;
			seen.add(bv);
			const s = view(bv);
			own += s;
			parts.push(`${k} ${s}`);
		}
		geometry += own;
		console.log(
			"  mesh",
			m.name,
			j.accessors[p.attributes.POSITION].count,
			"vertices",
			j.accessors[p.indices].count / 3,
			"triangles",
			own,
			"bytes:",
			parts.join(", "),
		);
	}
	console.log("  pictures", pictures, "geometry", geometry);
}
