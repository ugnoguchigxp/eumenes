import {
	Bone,
	BoxGeometry,
	Group,
	InstancedBufferGeometry,
	Mesh,
	MeshPhysicalMaterial,
	OrthographicCamera,
	Scene,
	ShaderLib,
	Skeleton,
	SkinnedMesh,
	type WebGLRenderer,
} from "three";
import { expect, test, vi } from "bun:test";
import {
	DEFAULT_AVATAR_SHADER_ID,
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import { plushAvatarShader } from "../index";
import { PLUSH_PILE_MAX_SHELLS, plushFabric, plushPileScale } from "../pile";
import { plushHard } from "../shader";

const mockStandard: AvatarShaderPlugin = {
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

const mockOther: AvatarShaderPlugin = {
	id: "other",
	label: "別シェーダー",
	createSession({ materials }) {
		return {
			activate() {
				for (const [material, original] of materials) {
					material.defines = { ...original.defines, OTHER_SHADER: 1 };
					material.onBeforeCompile = (shader) => {
						shader.fragmentShader = shader.fragmentShader.replace(
							"#include <tonemapping_fragment>",
							"gl_FragColor = vec4(1.0);",
						);
					};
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

test("plush anchors fibres before animation, isolates iris stitches and restores other modes", () => {
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const iris = new MeshPhysicalMaterial({ name: "deep_Iris" });
	const white = new MeshPhysicalMaterial({ name: "snow_Sclera" });
	const original = skin.defines;
	const studio = skin.onBeforeCompile;
	const setShading = createAvatarShading(
		new Mesh(undefined, [skin, iris, white]),
		[mockStandard, mockOther, plushAvatarShader],
	);
	setShading("other");
	const other = compile(skin);
	const version = skin.version;
	setShading("plush");
	setShading("plush");
	expect(skin.version).toBe(version + 1);
	expect(skin.defines).toMatchObject({
		AVATAR_PART_MAID_SKIN: 1,
		AVATAR_PLUSH: 1,
	});
	expect(iris.defines).toMatchObject({
		AVATAR_PART_EYE: 1,
		PLUSH_IRIS: 1,
	});
	expect(white.defines).not.toHaveProperty("PLUSH_IRIS");
	const plush = compile(skin);
	expect(plush.vertexShader).toMatch(
		/vBindPos = position \* 1000\.0;[\s\S]*#include <skinning_vertex>/,
	);
	expect(plush.vertexShader).toContain("vNose = smoothstep");
	expect(plush.fragmentShader).toContain("plushNoise");
	expect(plush.fragmentShader).toContain("getShadowMask()");
	expect(plush.fragmentShader).not.toContain(
		"#include <lights_physical_fragment>",
	);
	expect(other.fragmentShader).not.toContain("plushNoise");
	setShading("other");
	expect(compile(skin)).toEqual(other);
	expect(iris.defines).not.toHaveProperty("PLUSH_IRIS");
	setShading("plush");
	setShading(undefined);
	expect(skin.defines).toBe(original);
	expect(skin.onBeforeCompile).toBe(studio);
});

test("only plush textiles grow a pile of shells, which follow the cloth, fit the framing and leave with it", () => {
	const root = new Group();
	const skeleton = new Skeleton([new Bone()]);
	function part(name: string) {
		const mesh = new SkinnedMesh(
			new BoxGeometry(),
			new MeshPhysicalMaterial({ name }),
		);
		mesh.bind(skeleton);
		mesh.receiveShadow = true;
		root.add(mesh);
		return mesh;
	}
	const sleeve = part("navy_GatheredSleeve");
	const cuff = part("navy_GatheredSleeve");
	cuff.material = sleeve.material;
	const wool = part("紺のウール");
	const tights = part("tights");
	const unchanged = [
		"skin",
		"deep_Iris",
		"hair_Lustre",
		"tea",
		"Brushed hair   |   00",
		"gold",
	].map(part);
	sleeve.morphTargetInfluences = [0.45];
	const setShading = createAvatarShading(root, [
		mockStandard,
		mockOther,
		plushAvatarShader,
	]);
	setShading("other");
	expect(sleeve.children).toHaveLength(0);
	setShading("plush");
	for (const mesh of unchanged) {
		expect(mesh.children).toHaveLength(0);
		expect(mesh.material.defines).not.toHaveProperty("PLUSH_FABRIC");
	}
	expect(wool.children[0]).toBeInstanceOf(SkinnedMesh);
	expect(sleeve.material.defines).toHaveProperty("PLUSH_FABRIC", 1);
	expect(sleeve.material.defines).not.toHaveProperty("PLUSH_PILE_SHELL");

	const layer = sleeve.children[0];
	if (!(
		layer instanceof SkinnedMesh &&
		layer.material instanceof MeshPhysicalMaterial &&
		layer.geometry instanceof InstancedBufferGeometry
	))
		throw new Error("Missing plush sleeve pile");
	// Shells reuse the cloth's vertices, skeleton and morph weights.
	expect(layer.geometry.attributes.position).toBe(
		sleeve.geometry.attributes.position,
	);
	expect(layer.geometry.index).toBe(sleeve.geometry.index);
	expect(layer.geometry.attributes.aPileNormal?.count).toBe(
		sleeve.geometry.attributes.position?.count,
	);
	expect(layer.geometry.attributes.aPileShell?.count).toBe(
		PLUSH_PILE_MAX_SHELLS,
	);
	expect(layer.skeleton).toBe(skeleton);
	expect(layer.morphTargetInfluences).toBe(sleeve.morphTargetInfluences);
	expect(layer.castShadow).toBe(false);
	expect(layer.receiveShadow).toBe(true);
	// The pile is the cloth's own program plus a shell offset, so it is lit and shadowed like the cloth.
	expect(layer.material).not.toBe(sleeve.material);
	expect(layer.material.name).toBe("navy_GatheredSleeve");
	// Opaque shells: a see-through pile would let the page background show through the body.
	expect(layer.material.transparent).toBe(false);
	expect(layer.material.alphaToCoverage).toBe(false);
	expect(layer.material.defines).toMatchObject({
		AVATAR_PLUSH: 1,
		PLUSH_FABRIC: 1,
		PLUSH_PILE_SHELL: 1,
		PLUSH_PILE_SCALE: 1,
	});
	expect(cuff.children[0]).toMatchObject({ material: layer.material });
	const tightsPile = tights.children[0] as SkinnedMesh;
	expect((tightsPile.material as MeshPhysicalMaterial).defines).toHaveProperty(
		"PLUSH_PILE_SCALE",
		0.5,
	);
	expect(plushPileScale("Bow • peacock silk")).toBe(0.5);
	expect(plushPileScale("cream")).toBe(1);

	const shell = compile(layer.material);
	expect(shell.vertexShader).toContain("attribute vec3 aPileNormal;");
	expect(shell.vertexShader).toMatch(
		/transformed \+= aPileNormal \* pileReach;[\s\S]*vBindPos = position \* 1000\.0;[\s\S]*#include <skinning_vertex>/,
	);
	expect(shell.fragmentShader).toContain("varying float vPileShell;");
	expect(shell.fragmentShader).toContain("if (pileCover <= dither) discard;");
	expect(shell.fragmentShader).toContain(
		"gl_FragColor = vec4(paint, diffuseColor.a);",
	);
	expect(shell.fragmentShader).toContain("getShadowMask()");
	const surface = compile(sleeve.material);
	expect(surface.vertexShader).not.toContain("aPileNormal");

	// Fewer shells are drawn as the pile gets smaller on screen.
	const renderer = {
		domElement: { height: 1200 },
		render: vi.fn(),
	} as unknown as WebGLRenderer;
	const scene = new Scene();
	const pileUniforms = shell.uniforms as Record<string, { value: number }>;
	// 0.6 m tall view: 2 px per mm, so the 4.6 mm pile spans more pixels than there are shells.
	setShading.render({
		renderer,
		scene,
		camera: new OrthographicCamera(-0.4, 0.4, 0.3, -0.3, 0.1, 10),
		time: 1,
		pulse: 0,
		warmth: 0,
		zoom: 3,
	});
	expect(renderer.render).toHaveBeenCalledTimes(1);
	expect(layer.geometry.instanceCount).toBe(PLUSH_PILE_MAX_SHELLS);
	expect(pileUniforms.uPileShells?.value).toBe(PLUSH_PILE_MAX_SHELLS);
	// 1.8 m tall view: 0.67 px per mm, so the pile spans about 3 px.
	setShading.render({
		renderer,
		scene,
		camera: new OrthographicCamera(-1.2, 1.2, 0.9, -0.9, 0.1, 10),
		time: 1,
		pulse: 0,
		warmth: 0,
		zoom: 1,
	});
	expect(layer.geometry.instanceCount).toBe(4);
	expect(pileUniforms.uPileShells?.value).toBe(4);
	expect((wool.children[0] as SkinnedMesh).geometry).toHaveProperty(
		"instanceCount",
		4,
	);

	const geometryDisposed = vi.fn();
	const materialDisposed = vi.fn();
	layer.geometry.addEventListener("dispose", geometryDisposed);
	layer.material.addEventListener("dispose", materialDisposed);
	for (const mode of ["other", "plush", "standard", "plush"] as const) {
		setShading(mode);
		expect(layer.visible).toBe(mode === "plush");
		expect(sleeve.children).toHaveLength(1);
		expect(sleeve.children[0]).toBe(layer);
	}
	sleeve.geometry.dispose();
	expect(geometryDisposed).toHaveBeenCalledTimes(1);
	expect(sleeve.children).toHaveLength(0);
	expect(wool.children).toHaveLength(1);
	sleeve.material.dispose();
	expect(materialDisposed).toHaveBeenCalledTimes(1);
	expect(() => {
		root.traverse((node) => {
			if (node instanceof Mesh) node.geometry.dispose();
		});
	}).not.toThrow();
	skeleton.dispose();
});

test("plush classifies collars, shirts and hard accessories, and adds micro-bump", () => {
	expect(plushFabric.test("milk_Cotton")).toBe(true);
	expect(plushFabric.test("marine")).toBe(true);
	expect(plushFabric.test("shade")).toBe(true);
	expect(plushFabric.test("tights")).toBe(true);
	expect(plushFabric.test("Sash • warm underside L")).toBe(true);
	expect(plushFabric.test("Ink blue  |  collar")).toBe(true);
	expect(plushFabric.test("cotton")).toBe(true);

	const gold = new MeshPhysicalMaterial({ name: "gold" });
	const gem = new MeshPhysicalMaterial({ name: "gem" });
	const horn = new MeshPhysicalMaterial({ name: "horn" });
	const collar = new MeshPhysicalMaterial({ name: "milk_Cotton" });
	const hair = new MeshPhysicalMaterial({ name: "hair_Lustre" });
	expect(plushHard.test(gold.name)).toBe(true);
	expect(plushHard.test(gem.name)).toBe(true);
	expect(plushHard.test(horn.name)).toBe(true);
	expect(plushHard.test(collar.name)).toBe(false);

	const setShading = createAvatarShading(
		new Mesh(undefined, [gold, collar, hair]),
		[mockStandard, plushAvatarShader],
	);

	setShading("plush");
	expect(gold.defines).toMatchObject({ AVATAR_PLUSH: 1, PLUSH_HARD: 1 });
	expect(collar.defines).toMatchObject({ AVATAR_PLUSH: 1, PLUSH_FABRIC: 1 });
	expect(collar.defines).not.toHaveProperty("PLUSH_HARD");
	const plushGold = compile(gold);
	expect(plushGold.fragmentShader).toContain("microBump");
	expect(plushGold.fragmentShader).toContain("PLUSH_HARD");

	setShading.setMood(0.5, 0.25);
	expect(
		(plushGold.uniforms as Record<string, { value: number }>).uAvatarPulse
			?.value,
	).toBe(0.5);
	expect(
		(plushGold.uniforms as Record<string, { value: number }>).uAvatarWarmth
			?.value,
	).toBe(0.25);
});
