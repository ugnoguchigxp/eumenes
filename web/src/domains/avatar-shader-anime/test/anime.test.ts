import {
	BackSide,
	Bone,
	BoxGeometry,
	Color,
	Float32BufferAttribute,
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	OrthographicCamera,
	Scene,
	ShaderLib,
	ShaderMaterial,
	Skeleton,
	SkinnedMesh,
	Texture,
	Vector2,
	type WebGLRenderer,
} from "three";
import { expect, test, vi } from "bun:test";
import {
	DEFAULT_AVATAR_SHADER_ID,
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import { animeAvatarShader } from "../index";

const restoreOriginal: AvatarShaderPlugin = {
	id: DEFAULT_AVATAR_SHADER_ID,
	label: "標準",
	createSession({ materials }) {
		return {
			activate() {
				for (const [material, original] of materials) {
					material.defines = original.defines;
					material.onBeforeCompile = original.onBeforeCompile;
					material.needsUpdate = true;
				}
			},
			deactivate() {},
		};
	},
};

function compile(material: MeshPhysicalMaterial) {
	const shader = {
		defines: { ...material.defines },
		vertexShader: ShaderLib.physical.vertexShader,
		fragmentShader: ShaderLib.physical.fragmentShader,
		uniforms: {},
	};
	material.onBeforeCompile(
		shader as Parameters<MeshPhysicalMaterial["onBeforeCompile"]>[0],
		{} as WebGLRenderer,
	);
	return shader;
}

test("anime shading switches each shared physical material once and restores the studio shader", () => {
	const root = new Group();
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const other = new MeshPhysicalMaterial({
		name: "27  |  Skin • painted",
	});
	const iris = new MeshPhysicalMaterial({ name: "deep_Iris" });
	const cloth = new MeshPhysicalMaterial({ name: "navy" });
	const unlit = new MeshBasicMaterial();
	skin.defines = { ...skin.defines, STUDIO_DARK_CONTRAST: 0 };
	const studio = skin.onBeforeCompile;
	const originalKey = skin.customProgramCacheKey();
	const initial = skin.version;
	const untouched = unlit.version;
	root.add(
		new Mesh(undefined, skin),
		new Mesh(undefined, [skin, other, iris, cloth, unlit]),
	);
	const setShading = createAvatarShading(root, [
		restoreOriginal,
		animeAvatarShader,
	]);
	setShading("standard");
	expect(skin.version).toBe(initial);
	setShading("anime");
	setShading("anime");
	expect(skin.version).toBe(initial + 1);
	expect(skin.customProgramCacheKey()).not.toBe(originalKey);
	expect(skin.defines).toMatchObject({
		AVATAR_ANIME: 1,
		AVATAR_PART_MAID_SKIN: 1,
		STUDIO_DARK_CONTRAST: 0,
	});
	expect(other.defines).toHaveProperty("AVATAR_PART_SKIN", 1);
	expect(other.defines).not.toHaveProperty("AVATAR_PART_MAID_SKIN");
	expect(iris.defines).toHaveProperty("AVATAR_PART_EYE", 1);
	expect(cloth.onBeforeCompile).toBe(skin.onBeforeCompile);
	expect(cloth.defines).not.toHaveProperty("AVATAR_PART_SKIN");
	expect(unlit.version).toBe(untouched);
	setShading("standard");
	expect(skin.version).toBe(initial + 2);
	expect(skin.onBeforeCompile).toBe(studio);
	expect(skin.defines).not.toHaveProperty("AVATAR_PART_MAID_SKIN");
	expect(other.defines).not.toHaveProperty("AVATAR_PART_SKIN");
	expect(iris.defines).not.toHaveProperty("AVATAR_PART_EYE");
	expect(skin.defines).toHaveProperty("STUDIO_DARK_CONTRAST", 0);
});

test("anime onBeforeCompile patches ShaderLib.physical cleanly and strips unused PBR passes", () => {
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const hair = new MeshPhysicalMaterial({ name: "hair_Lustre" });
	const setShading = createAvatarShading(new Mesh(undefined, [skin, hair]), [
		restoreOriginal,
		animeAvatarShader,
	]);
	setShading("anime");
	const shader = compile(skin);
	const hairShader = compile(hair);

	expect(shader.vertexShader).toContain("varying float vNose;");
	expect(shader.vertexShader).toContain(
		"vNose = smoothstep(0.101, 0.107, position.z);",
	);
	expect(shader.fragmentShader).toContain("varying float vNose;");
	expect(shader.fragmentShader).toContain(
		"#if defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)",
	);
	expect(shader.fragmentShader).toContain("#if NUM_DIR_LIGHTS > 0");
	expect(shader.fragmentShader).toContain("#if NUM_HEMI_LIGHTS > 0");
	expect(shader.fragmentShader).toContain("#include <roughnessmap_fragment>");
	expect(shader.fragmentShader).toContain("#include <colorspace_fragment>");
	expect(shader.fragmentShader).toContain("AVATAR_PART_SKIN_ACCENT");
	expect(shader.fragmentShader).toContain("float peak = max3(paint);");
	expect(shader.fragmentShader).not.toContain(
		"#include <lights_physical_fragment>",
	);
	expect(shader.fragmentShader).not.toContain(
		"#include <lights_fragment_begin>",
	);
	expect(shader.fragmentShader).not.toContain("sheenSpecularDirect");
	expect(shader.fragmentShader).not.toContain("clearcoatSpecularDirect");
	expect(shader.fragmentShader).toContain("sssBand");
	expect(shader.fragmentShader).toContain("animeRimColor");
	expect(shader.fragmentShader).toContain("vec3 ink =");
	// Silhouettes come from the hull layers, so the surface no longer inks them by view angle.
	expect(shader.fragmentShader).toContain("float line = 0.0;");
	expect(shader.fragmentShader).toContain("vec3 rimHue =");
	expect(hairShader.vertexShader).toContain("vBindPos = position * 1000.0;");
	expect(hairShader.fragmentShader).toContain("bandPos");
});

test("anime draws blush as fine lines across the cheeks in place of the GLB strokes", () => {
	const root = new Group();
	const skeleton = new Skeleton([new Bone()]);
	const material = new MeshPhysicalMaterial({ name: "Blush • feather" });
	const face = new MeshPhysicalMaterial({
		name: "Porcelain • blush & rose",
		vertexColors: true,
	});
	const strokes = new SkinnedMesh(new BoxGeometry(), material);
	strokes.bind(skeleton);
	const cheeks = new BoxGeometry();
	cheeks.setAttribute(
		"color",
		new Float32BufferAttribute(
			new Float32Array(cheeks.attributes.position!.count * 3).fill(1),
			3,
		),
	);
	root.add(strokes, new Mesh(cheeks, face));
	const setShading = createAvatarShading(root, [
		restoreOriginal,
		animeAvatarShader,
	]);
	setShading("anime");
	expect(strokes.children).toHaveLength(0);
	expect(material.visible).toBe(false);
	expect(material.defines).toMatchObject({ AVATAR_BLUSH_STROKE: 1 });
	expect(compile(material).fragmentShader).toMatch(
		/#elif defined\(AVATAR_BLUSH_STROKE\)\s*\/\/[^\n]*\n\s*discard;[\s\S]*#elif defined\(AVATAR_PART_HAIR\)/,
	);
	const faceShader = compile(face);
	expect(faceShader.vertexShader).toContain("vBindPos = position * 1000.0;");
	expect(faceShader.fragmentShader).toContain("float blushLines = 0.0;");
	expect(faceShader.fragmentShader).toContain("blushLines * 0.85");
	setShading(DEFAULT_AVATAR_SHADER_ID);
	expect(material.defines).not.toHaveProperty("AVATAR_BLUSH_STROKE");
	expect(material.visible).toBe(true);
	setShading.dispose();
});

test("anime footShadow uses expected tint and radii", () => {
	const shadow = animeAvatarShader.footShadow!({
		rx: 10,
		ry: 2,
		x: 50,
		feet: 90,
		bgColor: null,
		strength: 1,
	});
	expect(shadow).toContain("9.6% 1.92%");
	expect(shadow).toContain("#161228");
	expect(shadow).toContain("transparent 64%");
});

test("anime attaches colour-traced outline hulls to eligible skinned meshes, sizes them per frame and cleans up", () => {
	const root = new Group();
	const skeleton = new Skeleton([new Bone()]);
	function part(meshName: string, material: MeshPhysicalMaterial) {
		const mesh = new SkinnedMesh(new BoxGeometry(), material);
		mesh.name = meshName;
		mesh.bind(skeleton);
		root.add(mesh);
		return mesh;
	}

	const map = new Texture();
	const bodice = part(
		"Bodice",
		new MeshPhysicalMaterial({
			name: "navy_Navy",
			color: 0x336699,
			map,
			vertexColors: true,
		}),
	);
	bodice.geometry.setAttribute(
		"color",
		new Float32BufferAttribute(
			new Float32Array(bodice.geometry.attributes.position!.count * 3).fill(1),
			3,
		),
	);
	const face = part("Face", new MeshPhysicalMaterial({ name: "skin" }));
	const hair = part("Bob", new MeshPhysicalMaterial({ name: "hair_Lustre" }));
	const iris = part("IrisL", new MeshPhysicalMaterial({ name: "deep_Iris" }));
	const lashes = part("Lashes", new MeshPhysicalMaterial({ name: "navy" }));
	const seam = part("Hem", new MeshPhysicalMaterial({ name: "Seam • tea" }));
	bodice.morphTargetInfluences = [0.3];

	const setShading = createAvatarShading(root, [
		restoreOriginal,
		animeAvatarShader,
	]);
	expect(bodice.children).toHaveLength(0);
	setShading("anime");

	expect(iris.children).toHaveLength(0);
	expect(lashes.children).toHaveLength(0);
	expect(seam.children).toHaveLength(0);
	expect(face.children).toHaveLength(1);
	expect(hair.children).toHaveLength(1);
	expect(bodice.children).toHaveLength(1);

	const layer = bodice.children[0];
	if (!(layer instanceof Mesh && layer.material instanceof ShaderMaterial)) {
		throw new Error("Missing anime outline layer");
	}
	const ink = layer.material;
	expect(layer.type).toBe("Mesh");
	expect(layer.visible).toBe(true);
	expect(layer.renderOrder).toBe(1);
	expect(layer.castShadow).toBe(false);
	expect(layer.geometry.attributes.aOutlineNormal).toBeDefined();
	expect(layer.geometry.attributes.position).toBe(
		bodice.geometry.attributes.position,
	);
	expect(layer.geometry.index).toBe(bodice.geometry.index);
	expect(layer.morphTargetInfluences).toBe(bodice.morphTargetInfluences);
	expect(ink.side).toBe(BackSide);
	expect(ink.depthWrite).toBe(false);
	expect(ink.uniforms.boneTexture?.value).toBe(skeleton.boneTexture);
	// The line takes its colour from everything that colours the surface.
	expect(ink.defines).toMatchObject({ INK_MAP: 1, INK_VERTEX_COLOR: 1 });
	expect(ink.uniforms.uInkMap?.value).toBe(map);
	expect(ink.uniforms.uInkBase?.value).toEqual(new Color(0x336699));
	const faceInk = (face.children[0] as Mesh).material as ShaderMaterial;
	const hairInk = (hair.children[0] as Mesh).material as ShaderMaterial;
	expect(faceInk.defines).not.toHaveProperty("INK_MAP");
	expect(hairInk.uniforms.uOutlineWidth?.value).toBeLessThan(
		ink.uniforms.uOutlineWidth?.value as number,
	);

	const renderer = {
		getDrawingBufferSize: vi.fn((v: Vector2) => v.set(1080, 1200)),
		getPixelRatio: vi.fn(() => 1.5),
		render: vi.fn(),
	} as unknown as WebGLRenderer;
	const scene = new Scene();
	const camera = new OrthographicCamera(-0.4, 0.4, 0.3, -0.3, 0.1, 10);
	setShading.render({
		renderer,
		scene,
		camera,
		time: 1,
		pulse: 0,
		warmth: 0,
		zoom: 3,
	});
	expect(renderer.render).toHaveBeenCalledTimes(1);
	expect(renderer.render).toHaveBeenCalledWith(scene, camera);
	expect(ink.uniforms.uInkViewport?.value).toEqual(new Vector2(1080, 1200));
	expect(ink.uniforms.uInkPixelRatio?.value).toBe(1.5);
	// 0.6 m tall view on 1200 px: 2 px per millimetre.
	expect(ink.uniforms.uInkPixelsPerMm?.value).toBeCloseTo(2, 5);
	expect(faceInk.uniforms.uInkPixelsPerMm).toBe(ink.uniforms.uInkPixelsPerMm);

	// The body's own buffers are shared with the maid at the helm: they are not the line's to give back.
	const given: string[][] = [];
	const geometryDisposed = vi.fn(() => {
		given.push(Object.keys(layer.geometry.attributes));
	});
	const materialDisposed = vi.fn();
	layer.geometry.addEventListener("dispose", geometryDisposed);
	ink.addEventListener("dispose", materialDisposed);

	setShading("standard");
	expect(layer.visible).toBe(false);
	setShading("anime");
	expect(layer.visible).toBe(true);
	expect(bodice.children).toHaveLength(1);

	bodice.geometry.dispose();
	expect(geometryDisposed).toHaveBeenCalledTimes(1);
	expect(given).toEqual([["aOutlineNormal"]]);
	expect(layer.geometry.index).toBeNull();
	expect(materialDisposed).toHaveBeenCalledTimes(1);
	expect(bodice.children).toHaveLength(0);
	expect(() => {
		root.traverse((node) => {
			if (node instanceof Mesh) node.geometry.dispose();
		});
	}).not.toThrow();
	skeleton.dispose();
});
