import {
	BoxGeometry,
	Mesh,
	MeshStandardMaterial,
	Group,
	Texture,
	TextureLoader,
} from "three";
import { Document, WebIO } from "@gltf-transform/core";
import { EXTMeshoptCompression } from "@gltf-transform/extensions";
import { MeshoptEncoder } from "meshoptimizer";
import { expect, test, vi } from "bun:test";
import { disposeObject, parseEmbeddedGlb } from "./glb-scene";

test("disposeObject releases geometries, materials and their textures", () => {
	const geometry = new BoxGeometry();
	const map = new Texture();
	const normal = new Texture();
	const material = new MeshStandardMaterial({ map, normalMap: normal });
	const other = new MeshStandardMaterial();
	const spies = [geometry, map, normal, material, other].map((o) =>
		vi.spyOn(o, "dispose"),
	);
	const root = new Group();
	root.add(new Mesh(geometry, material), new Mesh(new BoxGeometry(), [other]));
	disposeObject(root);
	for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
});

test("embedded GLB images use the img-src path and preserve URL restrictions", async () => {
	vi.stubGlobal("createImageBitmap", vi.fn());
	try {
		const doc = JSON.stringify({
			asset: { version: "2.0" },
			scene: 0,
			scenes: [{}],
		});
		const { parser } = await parseEmbeddedGlb(
			new Uint8Array(new TextEncoder().encode(doc)).buffer,
		);
		expect(parser.textureLoader).toBeInstanceOf(TextureLoader);
		const manager = parser.textureLoader.manager;
		expect(manager.resolveURL("blob:local")).toBe("blob:local");
		expect(manager.resolveURL("data:image/png;base64,AA==")).toBe(
			"data:image/png;base64,AA==",
		);
		expect(manager.resolveURL("https://example.org/map.png")).toBe("data:,");
	} finally {
		vi.unstubAllGlobals();
	}
});

test("a GLB packed with meshopt unpacks to the same vertices", async () => {
	await MeshoptEncoder.ready;
	const corners = [0, 0, 0, 1.5, 0, 0, 0, 2.25, 0, 0, 0, -3.125];
	const document = new Document();
	const buffer = document.createBuffer();
	const position = document
		.createAccessor()
		.setType("VEC3")
		.setArray(new Float32Array(corners))
		.setBuffer(buffer);
	const indices = document
		.createAccessor()
		.setType("SCALAR")
		.setArray(new Uint16Array([0, 1, 2, 0, 2, 3]))
		.setBuffer(buffer);
	const mesh = document
		.createMesh()
		.addPrimitive(
			document
				.createPrimitive()
				.setAttribute("POSITION", position)
				.setIndices(indices),
		);
	document.createScene().addChild(document.createNode().setMesh(mesh));
	document
		.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({
			method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
		});
	const packed = await new WebIO()
		.registerExtensions([EXTMeshoptCompression])
		.registerDependencies({ "meshopt.encoder": MeshoptEncoder })
		.writeBinary(document);

	const { scene } = await parseEmbeddedGlb(
		packed.buffer.slice(
			packed.byteOffset,
			packed.byteOffset + packed.byteLength,
		) as ArrayBuffer,
	);
	let found: Mesh | undefined;
	scene.traverse((node) => {
		if (node instanceof Mesh) found = node;
	});
	expect(Array.from(found!.geometry.attributes.position!.array)).toEqual(
		corners,
	);
	expect(Array.from(found!.geometry.index!.array)).toEqual([0, 1, 2, 0, 2, 3]);
});
