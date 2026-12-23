import { isDeepStrictEqual } from "node:util";
import {
	type GLTF,
	Logger,
	NodeIO,
	type Primitive,
	Verbosity,
} from "@gltf-transform/core";
import {
	ALL_EXTENSIONS,
	EXTMeshoptCompression,
	EXTTextureWebP,
	KHRMeshQuantization,
} from "@gltf-transform/extensions";
import { listTextureSlots, quantize, reorder } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { geometryBounds, geometryData, imageData, motionData } from "./audit";
import { resolveControls } from "./controls";
import { readJson, replaceJson } from "./json";

const meshopt = "EXT_meshopt_compression";
const webp = "EXT_texture_webp";
const meshQuantization = "KHR_mesh_quantization";
const quality = 70;
const supported = new Set(
	ALL_EXTENSIONS.map((extension) => extension.EXTENSION_NAME),
);
const colorSlots = new Set([
	"baseColorTexture",
	"emissiveTexture",
	"diffuseTexture",
	"sheenColorTexture",
	"specularColorTexture",
	"diffuseTransmissionColorTexture",
]);

function equal(a: unknown, b: unknown, detail: string) {
	if (!isDeepStrictEqual(a, b))
		throw Error(`GLB の再検査で${detail}が変わりました。`);
}

function validateSource(json: GLTF.IGLTF) {
	const used = new Set([
		...(json.extensionsUsed ?? []),
		...(json.extensionsRequired ?? []),
	]);
	if (used.has(meshopt) || used.has("KHR_meshopt_compression"))
		throw Error(
			"圧縮済みです。Blender 原本か未圧縮の GLB を指定してください。",
		);
	const unknown = [...used].filter(
		(name) =>
			!supported.has(name) ||
			name === "KHR_draco_mesh_compression" ||
			name === "KHR_texture_basisu",
	);
	if (unknown.length)
		throw Error(
			`このコマンドでは次の GLB 拡張を扱えません（${unknown.join("、")}）。`,
		);
	if (
		[...(json.buffers ?? []), ...(json.images ?? [])].some(
			(x) => x.uri !== undefined && !x.uri.startsWith("data:"),
		)
	)
		throw Error("画像と形状を埋め込んだ GLB を指定してください。");
	if (
		!json.scenes?.length ||
		!json.meshes?.some((mesh) => mesh.primitives.length)
	)
		throw Error("表示できる形状を含む GLB が必要です。");
}

function snap(primitives: Primitive[]) {
	const positions = new Set<Float32Array>();
	const normals = new Set<Float32Array>();
	let extent = 0;
	for (const primitive of primitives) {
		const position = primitive.getAttribute("POSITION");
		const values = position?.getArray();
		if (!(values instanceof Float32Array))
			throw Error("POSITION は32ビット浮動小数点が必要です。");
		positions.add(values);
		for (const value of values) {
			if (!Number.isFinite(value))
				throw Error("POSITION に有限でない値があります。");
			extent = Math.max(extent, Math.abs(value));
		}
	}
	const step = extent ? 2 ** Math.ceil(Math.log2(extent * 2)) / 2 ** 18 : 0;
	for (const target of primitives.flatMap((primitive) =>
		primitive.listTargets(),
	)) {
		for (const [semantic, arrays] of [
			["POSITION", positions],
			["NORMAL", normals],
		] as const) {
			const accessor = target.getAttribute(semantic);
			if (!accessor) continue;
			const values = accessor.getArray();
			if (!(values instanceof Float32Array))
				throw Error(`モーフの ${semantic} は32ビット浮動小数点が必要です。`);
			arrays.add(values);
		}
	}

	function round(arrays: Set<Float32Array>, increment: number) {
		let error = 0;
		if (!increment) return error;
		for (const values of arrays)
			for (const [i, value] of values.entries()) {
				if (!Number.isFinite(value))
					throw Error("モーフに有限でない値があります。");
				const rounded = Math.fround(Math.round(value / increment) * increment);
				values[i] = rounded;
				error = Math.max(error, Math.abs(rounded - value));
			}
		return error;
	}
	const positionError = round(positions, step);
	for (const values of positions) normals.delete(values);
	round(normals, 2 ** -14);
	return { step, positionError };
}

// Restore exact placements such as scale 1.000001, which the writer can round away.
function restoreMetadata(source: GLTF.IGLTF, result: GLTF.IGLTF) {
	const identity = (gltf: GLTF.IGLTF) =>
		(gltf.nodes ?? []).map((node) => [
			node.name ?? "",
			node.children ?? [],
			node.mesh,
			node.skin,
		]);
	equal(identity(source), identity(result), "ノードの順番または接続");
	equal(
		(source.scenes ?? []).map((s) => s.nodes ?? []),
		(result.scenes ?? []).map((s) => s.nodes ?? []),
		"シーンの構成",
	);
	result.scene = source.scene;
	result.asset = {
		...source.asset,
		...result.asset,
		extras: source.asset.extras,
	};
	result.extras = source.extras;
	for (const [i, node] of (source.nodes ?? []).entries()) {
		const output = result.nodes?.[i];
		if (!output) throw Error("書き出した GLB のノードがありません。");
		output.matrix = node.matrix;
		output.translation = node.translation;
		output.rotation = node.rotation;
		output.scale = node.scale;
		output.extras = node.extras;
	}
}

export async function packGlb(bytes: Buffer, mapping?: unknown) {
	const source = readJson(bytes);
	validateSource(source);
	const requested =
		mapping === undefined ? source.extras?.formaControls : mapping;
	const controls =
		requested === undefined ? undefined : resolveControls(requested, source);
	if (controls) source.extras = { ...source.extras, formaControls: controls };

	await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
	const io = new NodeIO()
		.setLogger(new Logger(Verbosity.SILENT))
		.registerExtensions(ALL_EXTENSIONS)
		.registerDependencies({
			"meshopt.decoder": MeshoptDecoder,
			"meshopt.encoder": MeshoptEncoder,
		});
	const document = await io.readBinary(bytes);
	const root = document.getRoot();
	const primitives = root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
	const before = geometryBounds(primitives);
	const motion = motionData(document);
	const { step, positionError } = snap(primitives);
	const textures = { converted: 0, existingWebp: 0, data: 0 };
	for (const texture of root.listTextures()) {
		const slots = listTextureSlots(texture);
		if (!slots.length || slots.some((slot) => !colorSlots.has(slot))) {
			textures.data++;
			continue;
		}
		const image = texture.getImage();
		if (!image)
			throw Error(`画像「${texture.getName()}」が埋め込まれていません。`);
		const origin = sharp(image);
		const metadata = await origin.metadata();
		if (metadata.format === "webp") {
			textures.existingWebp++;
			continue;
		}
		const converted = await origin
			.clone()
			.webp({ quality, alphaQuality: 100, effort: 6, smartSubsample: true })
			.toBuffer();
		const expectedAlpha = metadata.hasAlpha
			? await origin.clone().ensureAlpha().extractChannel(3).raw().toBuffer()
			: null;
		const result = sharp(converted);
		const newMeta = await result.metadata();
		if (
			newMeta.format !== "webp" ||
			newMeta.width !== metadata.width ||
			newMeta.height !== metadata.height
		)
			throw Error(
				`画像「${texture.getName()}」の書き出し形式または解像度が変わりました。`,
			);
		if (expectedAlpha) {
			const newAlpha = await result
				.ensureAlpha()
				.extractChannel(3)
				.raw()
				.toBuffer();
			if (!expectedAlpha.equals(newAlpha))
				throw Error(`画像「${texture.getName()}」の透過が変わりました。`);
		}
		texture.setImage(converted).setMimeType("image/webp");
		textures.converted++;
	}
	if (
		root
			.listTextures()
			.some((texture) => texture.getMimeType() === "image/webp")
	)
		document.createExtension(EXTTextureWebP).setRequired(true);

	await document.transform(
		quantize({
			pattern: /^(NORMAL|TANGENT|COLOR_\d+|WEIGHTS_\d+|TEXCOORD_\d+)$/,
			patternTargets: /$^/,
			quantizeNormal: 16,
			quantizeColor: 16,
			quantizeWeight: 16,
			quantizeTexcoord: 16,
			cleanup: false,
		}),
		reorder({ encoder: MeshoptEncoder, target: "size" }),
	);
	const after = geometryBounds(primitives);
	for (const [i, item] of before.entries()) {
		const next = after[i];
		if (
			!next ||
			next.mode !== item.mode ||
			next.count !== item.count ||
			next.bounds.some(
				(n, j) => Math.abs(n - (item.bounds[j] ?? Infinity)) > positionError,
			)
		)
			throw Error("GLB の検査で形状の範囲または面の構成が変わりました。");
	}
	const usesIntegerNormals = primitives.some((p) =>
		["NORMAL", "TANGENT"].some((key) => {
			const attribute = p.getAttribute(key);
			return (
				attribute?.getNormalized() && attribute.getComponentType() !== 5126
			);
		}),
	);
	if (usesIntegerNormals)
		document.createExtension(KHRMeshQuantization).setRequired(true);
	const geometry = geometryData(document);
	const images = imageData(document);

	document
		.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({
			method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
		});
	const written = Buffer.from(await io.writeBinary(document));
	const json = readJson(written);
	restoreMetadata(source, json);
	const required = json.extensionsRequired ?? [];
	if (
		!required.includes(meshopt) ||
		(usesIntegerNormals && !required.includes(meshQuantization)) ||
		((textures.converted || textures.existingWebp) && !required.includes(webp))
	)
		throw Error("出力 GLB に必要な拡張が記録されていません。");
	const packed = replaceJson(written, json);
	const restored = await io.readBinary(packed);
	equal(geometry, geometryData(restored), "頂点属性・面・シェイプキー");
	equal(motion, motionData(restored), "モーションまたは骨格");
	equal(images, imageData(restored), "画像データ");
	return {
		packed,
		controls,
		step,
		positionError,
		textures,
		clips: root.listAnimations().length,
	};
}
