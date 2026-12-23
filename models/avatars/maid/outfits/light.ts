// 服の点を、見た目が変わらない範囲で間引く。bun light.ts IN.glb OUT.glb MAID.glb（どれも圧縮前）
// 残す点は元の点そのものなので、骨の割合・色・着席の形はそのまま。平らで色も変わらない所ほど粗くなる。
import {
	NodeIO,
	type Document,
	type vec3,
	type vec4,
} from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { compactPrimitive } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import { Matrix4, Quaternion, Vector3 } from "three";

const [input, output, maid] = process.argv.slice(2);
if (!input || !output || !maid)
	throw Error("bun light.ts IN.glb OUT.glb MAID.glb");
/** 元の面からのずれの上限（mm）。法線・色・着席と動きの形の差も、次の重みで mm に直して合わせる。 */
const LOOSE = 0.5;
const NORMAL = 1;
const COLOUR = 1.2;
const SEATED = 0.3;
const POSED = 0.15;
/** 形を見比べる動きと、その中の時点（0〜1）。肘と膝が深く曲がる所。静止だけで見ると肘に角が立つ。 */
const POSES = [
	["emotion_curiosity", 0.5],
	["emotion_enjoyment", 0.5],
	["motion_run", 0.25],
	["motion_run", 0.75],
] as const;
/** 細い線の柄を点の色で描いている布は、色の差をより細かく見る。弱めると線がにじむ。 */
const PATTERN = 3;
const patterned = /tartan|Scarf/;
/** 裏地に覆われて見えない、スカートの裏側。 */
const covered = (name: string, [x, , z]: number[], [nx, , nz]: number[]) =>
	/tartan/.test(name) && x! * nx! + (z! - 17) * nz! < 0;

await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const body = await io.read(maid);
const skin = doc.getRoot().listSkins()[0]!;

/** ある動きのある時点で、骨ごとに、静止時の点をどこへ動かすか。服が持つ列は、画面と同じく服の側を採る。 */
function bones(name: string, share: number) {
	const said = new Map<string, number[]>();
	for (const from of [body, doc]) {
		const clip = clipOf(from, name);
		for (const channel of clip?.listChannels() ?? []) {
			const times = channel.getSampler()!.getInput()!;
			const last = times.getCount() - 1;
			const at = share * times.getScalar(last);
			let key = 0;
			while (key < last && times.getScalar(key) < at) key++;
			said.set(
				`${channel.getTargetNode()?.getName()} ${channel.getTargetPath()}`,
				channel.getSampler()!.getOutput()!.getElement(key, []),
			);
		}
	}
	if (!said.size) throw Error(`${name}: 動きが無い`);
	const joints = skin.listJoints();
	const places = new Map<unknown, Matrix4>();
	const place = (joint: (typeof joints)[number]): Matrix4 => {
		let made = places.get(joint);
		if (made) return made;
		const [move, turn] = ["translation", "rotation"].map((path) =>
			said.get(`${joint.getName()} ${path}`),
		);
		made = new Matrix4().compose(
			new Vector3(...((move as vec3) ?? joint.getTranslation())),
			new Quaternion(...((turn as vec4) ?? joint.getRotation())),
			new Vector3(...joint.getScale()),
		);
		const above = joints.find((other) => other.listChildren().includes(joint));
		if (above) made.premultiply(place(above));
		places.set(joint, made);
		return made;
	};
	const rest = skin.getInverseBindMatrices()!;
	return joints.map((joint, i) =>
		place(joint)
			.clone()
			.multiply(new Matrix4().fromArray(rest.getElement(i, []))),
	);
}
const clipOf = (from: Document, name: string) =>
	from
		.getRoot()
		.listAnimations()
		.find((clip) => clip.getName() === name);
const poses = POSES.map(([name, share]) => bones(name, share));
const WIDTH = 9 + 3 * poses.length;
let before = 0;
let after = 0;
for (const mesh of doc.getRoot().listMeshes())
	for (const part of mesh.listPrimitives()) {
		const name = mesh.getName();
		const read = (name: string) => {
			const found = part.getAttribute(name);
			if (!found) throw Error(`${name}: ${name} が無い`);
			return found;
		};
		const [place, normal, colour, joints, shares] = [
			"POSITION",
			"NORMAL",
			"COLOR_0",
			"JOINTS_0",
			"WEIGHTS_0",
		].map(read);
		const seat = part.listTargets()[0]?.getAttribute("POSITION");
		const count = place!.getCount();
		const places = new Float32Array(count * 3);
		const looks = new Float32Array(count * WIDTH);
		for (let i = 0; i < count; i++) {
			const at = place!.getElement(i, []).map((v) => v * 1000);
			places.set(at, i * 3);
			const out = normal!.getElement(i, []);
			looks.set(out, i * WIDTH);
			const tone = covered(name, at, out)
				? 0
				: patterned.test(name)
					? PATTERN
					: COLOUR;
			looks.set(
				colour!
					.getElement(i, [])
					.slice(0, 3)
					.map((v) => v * tone),
				i * WIDTH + 3,
			);
			if (seat)
				looks.set(
					seat.getElement(i, []).map((v) => v * 1000),
					i * WIDTH + 6,
				);
			const still = new Vector3(...(place!.getElement(i, []) as vec3));
			const bone = joints!.getElement(i, []);
			const share = shares!.getElement(i, []);
			poses.forEach((pose, k) => {
				const moved = new Vector3();
				share.forEach((part, j) => {
					if (part)
						moved.addScaledVector(
							still.clone().applyMatrix4(pose[bone[j]!]!),
							part,
						);
				});
				looks.set(
					moved.sub(still).multiplyScalar(1000).toArray(),
					i * WIDTH + 9 + 3 * k,
				);
			});
		}
		const faces = part.getIndices();
		if (!faces) throw Error(`${name}: 面が無い`);
		const [kept] = MeshoptSimplifier.simplifyWithAttributes(
			Uint32Array.from(faces.getArray()!),
			places,
			3,
			looks,
			WIDTH,
			[NORMAL, NORMAL, NORMAL, 1, 1, 1, SEATED, SEATED, SEATED].concat(
				poses.flatMap(() => [POSED, POSED, POSED]),
			),
			null,
			0,
			LOOSE,
			["ErrorAbsolute"],
		);
		faces.setArray(kept);
		compactPrimitive(part);
		before += count;
		after += read("POSITION").getCount();
		if (process.env.SHOW)
			console.log(`    ${name}: ${count} -> ${read("POSITION").getCount()}`);
	}
await io.write(output, doc);
console.log(`  ${before} points thinned to ${after}`);
