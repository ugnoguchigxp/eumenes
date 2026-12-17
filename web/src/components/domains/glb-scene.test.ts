import {
	BoxGeometry,
	Mesh,
	MeshStandardMaterial,
	Group,
	Texture,
	TextureLoader,
} from "three";
import { expect, test, vi } from "vitest";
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
