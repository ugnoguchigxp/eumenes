/** bun pack.ts <ID>… : raw/<ID>.glb を glb/<ID>.glb へ圧縮し、目録の上限と照らす。合えば部品の assets/ へ写す。
 *  頂点数は書き出したファイルの数。動きは最初と最後の姿勢が同じか、骨の重みが合計1かも見る。 */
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
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { deliver, workOf } from "../workshop";

type Budget = {
	ja: string;
	near: number;
	far?: number;
	kb: number;
	colour?: number;
	normal?: number;
	clips?: string[];
};
const root = workOf("creatures");
const budgets: Record<string, Budget> = {};
for (const f of readdirSync(import.meta.dir))
	if (/^budget.*\.json$/.test(f))
		Object.assign(
			budgets,
			JSON.parse(readFileSync(join(import.meta.dir, f), "utf8")),
		);
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
	.setLogger(new Logger(Logger.Verbosity.WARN))
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({
		"meshopt.encoder": MeshoptEncoder,
		"meshopt.decoder": MeshoptDecoder,
	});

function check(doc: Document, b: Budget, bytes: number) {
	const wrong: string[] = [],
		meshes: string[] = [];
	for (const m of doc.getRoot().listMeshes()) {
		const far = m.getName().endsWith("_far"),
			most = far ? (b.far ?? 0) : b.near;
		let verts = 0,
			tris = 0;
		for (const p of m.listPrimitives()) {
			const position = p.getAttribute("POSITION")!;
			verts += position.getCount();
			tris += p.getIndices()!.getCount() / 3;
			if (position.getArray()!.some((v) => !Number.isFinite(v)))
				wrong.push(`${m.getName()}: 座標に数でない値`);
			const w = p.getAttribute("WEIGHTS_0");
			for (let i = 0, e = [0, 0, 0, 0]; w && i < w.getCount(); i++) {
				w.getElement(i, e);
				if (Math.abs(e[0]! + e[1]! + e[2]! + e[3]! - 1) > 0.02) {
					wrong.push(
						`${m.getName()}: 骨の重みの合計が ${(e[0]! + e[1]! + e[2]! + e[3]!).toFixed(2)}`,
					);
					break;
				}
			}
		}
		for (const p of m.listPrimitives()) {
			if (p.getAttribute("TANGENT"))
				wrong.push(`${m.getName()}: TANGENT がある`);
			if (p.listTargets().length)
				wrong.push(`${m.getName()}: シェイプキーがある`);
			if (p.getAttribute("COLOR_0") && doc.getRoot().listTextures().length)
				wrong.push(`${m.getName()}: 絵があるのに COLOR_0 もある`);
			const w = p.getAttribute("WEIGHTS_0");
			if (w && far)
				for (let i = 0, e = [0, 0, 0, 0]; i < w.getCount(); i++) {
					w.getElement(i, e);
					if (e.filter((x) => x > 0.004).length > 2) {
						wrong.push(`${m.getName()}: 1頂点に骨が3本以上`);
						break;
					}
				}
		}
		if (m.listPrimitives().length > 1)
			wrong.push(`${m.getName()}: 材質が ${m.listPrimitives().length} つ`);
		if (verts > most) wrong.push(`${m.getName()}: 頂点 ${verts} > ${most}`);
		if (tris > verts * 1.95)
			wrong.push(`${m.getName()}: 三角形 ${tris} が多い`);
		meshes.push(`${m.getName()} ${verts}頂点 ${tris}面`);
	}
	const clips = doc
		.getRoot()
		.listAnimations()
		.map((a) => {
			let seconds = 0,
				keys = 0;
			for (const s of a.listSamplers()) {
				const t = s.getInput()!,
					v = s.getOutput()!,
					first = v.getElement(0, []),
					last = v.getElement(v.getCount() - 1, []);
				seconds = Math.max(seconds, t.getElement(t.getCount() - 1, [])[0]!);
				keys = Math.max(keys, t.getCount());
				const same =
					first.every((x, i) => Math.abs(x - last[i]!) < 0.004) ||
					first.every((x, i) => Math.abs(x + last[i]!) < 0.004);
				if (!same) {
					wrong.push(`動き ${a.getName()}: 最初と最後がつながらない`);
					break;
				}
			}
			return `${a.getName()} ${seconds.toFixed(1)}秒/${keys - 1}コマ`;
		});
	if (bytes > b.kb * 1024 * 1.2)
		wrong.push(`${(bytes / 1024).toFixed(0)} KB > ${b.kb} KB の1.2倍`);
	const joints = doc.getRoot().listSkins()[0]?.listJoints().length ?? 0;
	if (doc.getRoot().listSkins().length > 1) wrong.push("骨組みが2つある");
	const skin = doc.getRoot().listSkins()[0];
	if (skin) {
		const names = skin.listJoints().map((j) => j.getName()),
			turned = skin
				.listJoints()
				.filter(
					(j) =>
						j.getName() !== "root" && Math.abs(j.getRotation()[3]) < 0.9999,
				);
		if (!names.includes("root")) wrong.push("骨 root が無い");
		for (const n of names)
			if (!/^\w+$/.test(n)) wrong.push(`骨の名前 ${n} に使えない文字`);
		if (turned.length)
			wrong.push(`向きを持つ骨：${turned.map((j) => j.getName()).join("、")}`);
		for (const a of doc.getRoot().listAnimations()) {
			if (a.listChannels().some((c) => c.getTargetNode()?.getName() === "root"))
				wrong.push(`動き ${a.getName()} が root を動かす`);
			if (a.listSamplers().some((s) => s.getInput()!.getCount() > 17))
				wrong.push(`動き ${a.getName()} のキーが17個を超える`);
		}
		if (!doc.getRoot().listAnimations().length)
			wrong.push("骨があるのに動きが無い");
	}
	for (const m of doc.getRoot().listMeshes())
		if (!/_(near|far)$/.test(m.getName()))
			wrong.push(`メッシュの名前 ${m.getName()}`);
	if (
		b.far &&
		!doc
			.getRoot()
			.listMeshes()
			.some((m) => m.getName().endsWith("_far"))
	)
		wrong.push("遠い形が無い");
	if (joints > 64) wrong.push(`骨 ${joints} > 64`);
	for (const a of doc.getRoot().listAnimations())
		if (!["swim", "idle", "walk"].includes(a.getName()))
			wrong.push(`動きの名前 ${a.getName()} は使えない（swim、idle、walk）`);
	return { wrong, meshes, clips, joints };
}

/** GLB の目次から、書かなくても同じ意味になる値を省き、位置の端数を丸める。 */
function slim(glb: Uint8Array) {
	const b = Buffer.from(glb),
		n = b.readUInt32LE(12),
		json = JSON.parse(b.subarray(20, 20 + n).toString("utf8")),
		rest = b.subarray(20 + n);
	const round = (v: number[]) => v.map((x) => +x.toFixed(4));
	for (const a of json.accessors ?? []) {
		if (!a.normalized) delete a.normalized;
		if (!a.byteOffset) delete a.byteOffset;
	}
	for (const v of json.bufferViews ?? []) {
		if (!v.byteOffset) delete v.byteOffset;
		const m = v.extensions?.EXT_meshopt_compression;
		if (m && !m.byteOffset) delete m.byteOffset;
		delete v.target;
	}
	// 詰まって並んでいる（隙間のない）物の刻みは、書かなくても同じ。
	const size: Record<number, number> = {
			5120: 1,
			5121: 1,
			5122: 2,
			5123: 2,
			5125: 4,
			5126: 4,
		},
		wide: Record<string, number> = {
			SCALAR: 1,
			VEC2: 2,
			VEC3: 3,
			VEC4: 4,
			MAT4: 16,
		};
	for (const a of json.accessors ?? []) {
		const v = json.bufferViews[a.bufferView];
		if (v?.byteStride === size[a.componentType]! * wide[a.type]!)
			delete v.byteStride;
	}
	for (const s of json.samplers ?? [])
		for (const k of ["wrapS", "wrapT"]) if (s[k] === 10497) delete s[k];
	for (const node of json.nodes ?? [])
		for (const k of ["translation", "rotation", "scale"])
			if (node[k]) node[k] = round(node[k]);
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

let failed = 0;
const ids = process.argv.slice(2).length
	? process.argv.slice(2)
	: Object.keys(budgets).filter((id) =>
			existsSync(join(root, "raw", `${id}.glb`)),
		);
mkdirSync(join(root, "glb"), { recursive: true });
let total = 0;
for (const id of ids) {
	const b = budgets[id];
	if (!b) throw Error(`${id} が budget*.json にない`);
	const doc = await io.read(join(root, "raw", `${id}.glb`));
	for (const s of doc.getRoot().listScenes()) s.setName(id);
	const quality = (q: number, slots: RegExp) =>
		textureCompress({
			encoder: sharp,
			targetFormat: "webp",
			quality: q,
			effort: 100,
			slots,
		});
	await doc.transform(
		dedup(),
		prune({ keepAttributes: true, keepLeaves: true }),
		quality(b.colour ?? 70, /baseColor|emissive/),
		quality(b.normal ?? 70, /normal/),
	);
	const spilled = new Set<string>();
	for (const m of doc.getRoot().listMeshes())
		for (const p of m.listPrimitives()) {
			const uv = p.getAttribute("TEXCOORD_0");
			if (!uv) continue;
			const a = uv.getArray()!.slice();
			let worst = 0;
			for (let i = 0; i < a.length; i++) {
				worst = Math.max(worst, -a[i]!, a[i]! - 1);
				a[i] = Math.min(1, Math.max(0, a[i]!));
			}
			if (worst > 0.01)
				spilled.add(
					`${m.getName()}: 絵の座標が 0〜1 を ${worst.toFixed(3)} はみ出す`,
				);
			if (worst > 0) uv.setArray(a);
		}
	// 絵の1画素の4分の1まで分かればよい。体は長さの約8,000分の1（小さい物は約4,000分の1）。
	const widest = Math.max(
		256,
		...doc
			.getRoot()
			.listTextures()
			.map((t) => Math.max(...(t.getSize() ?? [0]))),
	);
	await doc.transform(
		meshopt({
			encoder: MeshoptEncoder,
			level: "high",
			quantizationVolume: "scene",
			quantizePosition: b.near > 1500 ? 13 : 12,
			quantizeNormal: 8,
			quantizeTexcoord: Math.ceil(Math.log2(widest)) + 2,
			quantizeWeight: 8,
		}),
		dedup(),
		prune({ keepAttributes: true, keepLeaves: true }),
	);
	// 基本の動き（swim など）を先頭に。Blender は名前順に書くので、budget の clips の順に並べ直す。
	for (const clip of b.clips ?? [])
		for (const a of doc.getRoot().listAnimations())
			if (a.getName() === clip) {
				const again = a.clone();
				a.dispose();
				again.setName(clip);
			}
	const out = slim(await io.writeBinary(doc));
	await Bun.write(join(root, "glb", `${id}.glb`), out);
	const r = check(await io.readBinary(out), b, out.byteLength);
	r.wrong.push(...spilled);
	const pictures = doc
		.getRoot()
		.listTextures()
		.map(
			(t) =>
				`${t.getName().replace(`${id}-`, "")} ${t.getSize()?.join("×")} ${((t.getImage()?.byteLength ?? 0) / 1024).toFixed(1)}`,
		)
		.join("、");
	total += out.byteLength;
	console.log(
		`${r.wrong.length ? "✗" : "✓"} ${id}（${b.ja}） ${(out.byteLength / 1024).toFixed(1)} KB / 目安 ${b.kb}  ${r.meshes.join("、")}  骨${r.joints}  ${r.clips.join("、")}  絵[${pictures}]`,
	);
	for (const w of r.wrong) console.log(`   ✗ ${w}`);
	if (r.wrong.length) failed++;
	else if (!deliver("creatures", `${id}.glb`))
		console.log("   部品に無い名前なので、作業フォルダにだけ置いた");
}
console.log(
	`${ids.length}点 ${(total / 1024).toFixed(0)} KB、合わないもの ${failed}点`,
);
process.exit(failed ? 1 : 0);
