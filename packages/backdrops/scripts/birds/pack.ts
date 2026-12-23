/** bun pack.ts <ID>… : raw/<ID>.glb を glb/<ID>.glb へ圧縮し、約束（大きさ、名前、つながり）を確かめる。合えば、部品が使っている種類だけ assets/ へ写す。 */
import { Logger, NodeIO, type Document } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
	dedup,
	meshopt,
	prune,
	textureCompress,
} from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { deliver, workOf } from "../workshop";

const MOST = 30 * 1024;
/** 飛ぶ鳥は2つの形（飛ぶ・止まる）、歩く鳥は1つの形（広げた翼は動き flap だけが出す）。 */
export const flying = ["kite", "crow", "sparrow", "gull", "blacktail"],
	walking = ["chicken", "pigeon"],
	birds = [...flying, ...walking];
const clipsOf = (id: string) =>
	walking.includes(id)
		? ["walk", "peck", "flap", "perch"]
		: ["fly", "glide", "perch"];
const shapesOf = (id: string) =>
	walking.includes(id) ? [`${id}_perch`] : [`${id}_fly`, `${id}_perch`];
const root = workOf("birds");
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
	.setLogger(new Logger(Logger.Verbosity.WARN))
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({
		"meshopt.encoder": MeshoptEncoder,
		"meshopt.decoder": MeshoptDecoder,
	});

/** 書かなくても同じ意味になる値を目次から省く。使わない側の骨は大きさ0で置く（飛ぶ鳥は `stand`、歩く鳥は広げた翼）。 */
function slim(glb: Uint8Array, hidden: string[]) {
	const b = Buffer.from(glb),
		n = b.readUInt32LE(12),
		json = JSON.parse(b.subarray(20, 20 + n).toString("utf8")),
		rest = b.subarray(20 + n);
	for (const a of json.accessors ?? []) {
		if (!a.normalized) delete a.normalized;
		if (!a.byteOffset) delete a.byteOffset;
	}
	for (const v of json.bufferViews ?? []) {
		if (!v.byteOffset) delete v.byteOffset;
		const m = v.extensions?.EXT_meshopt_compression;
		if (m && !m.byteOffset) delete m.byteOffset;
	}
	for (const node of json.nodes ?? []) {
		for (const k of ["translation", "rotation", "scale"])
			if (node[k]) node[k] = node[k].map((x: number) => +x.toFixed(5));
		if (hidden.includes(node.name)) node.scale = [0, 0, 0];
	}
	for (const a of json.animations ?? [])
		for (const s of a.samplers)
			if (s.interpolation === "LINEAR") delete s.interpolation;
	for (const m of json.meshes ?? [])
		for (const p of m.primitives) if (p.mode === 4) delete p.mode;
	let text = Buffer.from(JSON.stringify(json));
	text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
	const head = Buffer.alloc(20);
	b.copy(head, 0, 0, 20);
	head.writeUInt32LE(20 + text.length + rest.length, 8);
	head.writeUInt32LE(text.length, 12);
	return new Uint8Array(Buffer.concat([head, text, rest]));
}

function check(doc: Document, id: string, bytes: number) {
	const wrong: string[] = [],
		said: string[] = [],
		r = doc.getRoot();
	for (const want of shapesOf(id)) {
		const mesh = r.listMeshes().find((m) => m.getName() === want);
		if (!mesh) {
			wrong.push(`メッシュ ${want} がない`);
			continue;
		}
		const [p, ...more] = mesh.listPrimitives();
		if (more.length) wrong.push(`${want}: 材質が複数`);
		const w = p!.getAttribute("WEIGHTS_0")!;
		for (let i = 0, e = [0, 0, 0, 0]; i < w.getCount(); i++) {
			w.getElement(i, e);
			if (Math.abs(e.reduce((a, x) => a + x, 0) - 1) > 0.02) {
				wrong.push(`${want}: 重みの合計が1でない`);
				break;
			}
		}
		said.push(
			`${want} ${p!.getAttribute("POSITION")!.getCount()}頂点 ${p!.getIndices()!.getCount() / 3}面`,
		);
	}
	if (r.listSkins().length !== 1) wrong.push("骨組みが1つでない");
	const names = r.listAnimations().map((a) => a.getName());
	if (names.join() !== clipsOf(id).join())
		wrong.push(`動きが ${names} （${clipsOf(id)} のはず）`);
	for (const a of r.listAnimations()) {
		let seconds = 0;
		for (const s of a.listSamplers()) {
			const t = s.getInput()!,
				v = s.getOutput()!,
				first = v.getElement(0, []),
				last = v.getElement(v.getCount() - 1, []);
			seconds = Math.max(seconds, t.getElement(t.getCount() - 1, [])[0]!);
			if (
				!first.every((x, i) => Math.abs(x - last[i]!) < 0.004) &&
				!first.every((x, i) => Math.abs(x + last[i]!) < 0.004)
			)
				wrong.push(`${a.getName()}: 最初と最後がつながらない`);
		}
		said.push(`${a.getName()} ${seconds.toFixed(2)}秒`);
	}
	if (bytes > MOST)
		wrong.push(`${(bytes / 1024).toFixed(1)} KB > ${MOST / 1024} KB`);
	return { wrong, said };
}

if (import.meta.main) {
	const ids = process.argv.slice(2).length ? process.argv.slice(2) : birds;
	mkdirSync(join(root, "glb"), { recursive: true });
	let bad = 0;
	for (const id of ids) {
		const doc = await io.read(join(root, "raw", `${id}.glb`));
		for (const s of doc.getRoot().listScenes()) s.setName(id);
		await doc.transform(
			dedup(),
			prune({ keepAttributes: true, keepLeaves: true }),
			textureCompress({
				encoder: sharp,
				targetFormat: "webp",
				quality: 78,
				effort: 100,
			}),
		);
		await doc.transform(
			meshopt({
				encoder: MeshoptEncoder,
				level: "high",
				quantizationVolume: "scene",
				quantizePosition: 12,
				quantizeNormal: 8,
				quantizeTexcoord: 10,
				quantizeWeight: 8,
			}),
			dedup(),
		);
		for (const name of clipsOf(id))
			for (const a of doc.getRoot().listAnimations())
				if (a.getName() === name) {
					const again = a.clone();
					a.dispose();
					again.setName(name);
				}
		if (walking.includes(id))
			for (const a of doc.getRoot().listAnimations())
				if (a.getName() === "walk")
					a.setExtras({
						speed: JSON.parse(
							readFileSync(join(root, "raw", `${id}.json`), "utf8"),
						).speed,
					});
		const out = slim(
			await io.writeBinary(doc),
			walking.includes(id) ? ["wing_l1", "wing_r1"] : ["stand"],
		);
		await Bun.write(join(root, "glb", `${id}.glb`), out);
		const { wrong, said } = check(await io.readBinary(out), id, out.byteLength);
		const json = Buffer.from(out).readUInt32LE(12),
			image = doc.getRoot().listTextures()[0]!.getImage()!.byteLength;
		console.log(
			`${wrong.length ? "✗" : "✓"} ${id} ${(out.byteLength / 1024).toFixed(1)} KB（目次 ${(json / 1024).toFixed(1)}、絵 ${(image / 1024).toFixed(1)}、形と動き ${((out.byteLength - json - image) / 1024).toFixed(1)}） ${said.join("、")}`,
		);
		for (const w of wrong) console.log(`   ✗ ${w}`);
		bad += wrong.length;
		if (!wrong.length) deliver("birds", `${id}.glb`);
	}
	process.exit(bad ? 1 : 0);
}
